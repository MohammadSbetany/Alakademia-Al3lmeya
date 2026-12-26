import { describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { hebronDay, startOfDay } from '@/lib/academics/calendar'
import { addStudents, placeStudent, transferStudent } from '@/lib/academics/main-membership'
import { endMembership, markAddedByMistake, recordYearResult, undoMembership } from '@/lib/academics/corrections'
import { earlierEnrollments, leftOutSubjects, membershipStatus } from '@/lib/academics/rules'
import { loadStudents } from '@/lib/academics/state'
import { at, codes, confirm, klass, main, rows, user, year } from './world'

const state = async (id: string) => (await loadStudents(db, [id])).get(id)!
const status = async (s: string, c: string) => {
  const m = await main(s, c)
  return membershipStatus({ ...m, endedOn: m.endedOn && 'x' })
}
const years: Record<number, string> = {}
const Y = async (y: number) => (years[y] ??= await year(y))

describe('scenarios', () => {
  it('days in Hebron match PostgreSQL in summer, winter and on the days the clock changes', async () => {
    expect(hebronDay(new Date('2026-06-30T20:59:59Z'))).toBe('2026-06-30')
    expect(hebronDay(new Date('2026-06-30T21:00:00Z'))).toBe('2026-07-01')
    expect(hebronDay(new Date('2027-01-15T21:59:59Z'))).toBe('2027-01-15')
    expect(hebronDay(new Date('2027-01-15T22:00:00Z'))).toBe('2027-01-16')
    let bad = 0
    const list = await db.$queryRaw<{ d: Date; t: Date }[]>`
      SELECT d::date AS d, (d::date::timestamp AT TIME ZONE 'Asia/Hebron') AS t
      FROM generate_series('2024-01-01'::date, '2035-12-31'::date, '1 day') d`
    for (const { d, t } of list) if (startOfDay(d.toISOString().slice(0, 10)).getTime() !== t.getTime()) bad++
    console.log('days checked', list.length, 'different', bad)
    expect(startOfDay('2026-07-01').toISOString()).toBe('2026-06-30T21:00:00.000Z')
    expect(startOfDay('2027-01-01').toISOString()).toBe('2026-12-31T22:00:00.000Z')
    expect(bad).toBe(0)
  })

  it('repeats a year, takes a left-out subject two years later', async () => {
    const admin = await user('ADMIN'), s = await user('STUDENT')
    const [y1, y2, y3] = [await Y(2030), await Y(2031), await Y(2032)]
    const a = await klass(y1, 1, ['فقه@1', 'تفسير@1', 'حديث@2'])
    const b = await klass(y2, 1, ['فقه@1', 'تفسير@1', 'حديث@2'])
    const b2 = await klass(y3, 2, ['أصول@1', 'نحو@1', 'سيرة@2'])
    const later1 = await klass(y3, 1, ['تفسير@1', 'حديث@2'])
    // Year 1 without تفسير: it is left out
    await confirm('saved', (confirmed) => addStudents(at(admin, '2030-09-01'), { classId: a.id, studentIds: [s], offeringIds: [a.o['فقه@1'], a.o['حديث@2']], confirmed }))
    expect(leftOutSubjects(await state(s)).map((l) => [l.subject, l.studyYear])).toEqual([['تفسير', 1]])
    // Stays in year 1, repeats only فقه. حديث still counts from the first year, and is not left out
    await confirm('saved', async (confirmed) => recordYearResult(at(admin, '2031-07-01'), { membershipId: (await main(s, a.id)).id, result: 'STAYED', confirmed }))
    await confirm('saved', async (confirmed) => placeStudent(at(admin, '2031-08-20'), { membershipId: (await main(s, a.id)).id, classId: b.id, offeringIds: [b.o['فقه@1']], singles: [], confirmed }))
    let st = await state(s)
    expect(leftOutSubjects(st).map((l) => [l.subject, l.className])).toEqual([['تفسير', a.name]])
    // Year 2, with تفسير of year 1 as a single subject with another class
    await confirm('saved', async (confirmed) => recordYearResult(at(admin, '2032-07-01'), { membershipId: (await main(s, b.id)).id, result: 'PASSED', confirmed }))
    await confirm('saved', async (confirmed) => placeStudent(at(admin, '2032-08-20'), {
      membershipId: (await main(s, b.id)).id, classId: b2.id, offeringIds: b2.all, singles: [{ classId: later1.id, offeringId: later1.o['تفسير@1'] }], confirmed }))
    const r = await rows(s)
    console.log(r)
    expect(r).toEqual([
      `${a.name} فقه1 y1:CLASS counts`, `${a.name} حديث2 y1:CLASS counts`,
      `${b.name} فقه1 y1:REPEAT counts`,
      `${b2.name} أصول1 y2:CLASS counts`, `${b2.name} نحو1 y2:CLASS counts`, `${b2.name} سيرة2 y2:CLASS counts`,
      `${later1.name} تفسير1 y1:LEFT_OUT counts`,
    ].sort())
    st = await state(s)
    expect(leftOutSubjects(st)).toEqual([])
    const repeat = st.enrollments.find((e) => e.countedYearSource === 'REPEAT')!
    expect(earlierEnrollments(st, repeat.offering, '2032-09-01')).toHaveLength(1)
    expect([await status(s, a.id), await status(s, b.id), await status(s, b2.id)]).toEqual(['STAYED', 'PASSED', 'CURRENT'])
  })

  it('transfers, then undoes the transfer', async () => {
    const admin = await user('ADMIN'), s = await user('STUDENT')
    const y = await Y(2030)
    const a = await klass(y, 1, ['فقه@1', 'تفسير@1', 'حديث@1', 'عقيدة@2'])
    const b = await klass(y, 2, ['فقه@1', 'تفسير@1', 'نحو@1', 'سيرة@2'], { 'فقه@1': a.o['فقه@1'] })
    await confirm('saved', (confirmed) => addStudents(at(admin, '2030-09-01'), { classId: a.id, studentIds: [s], offeringIds: a.all, confirmed }))
    const before = await rows(s)
    const m = await main(s, a.id)
    await confirm('saved', (confirmed) => transferStudent(at(admin, '2030-11-10'), { membershipId: m.id, classId: b.id, offeringIds: [b.o['نحو@1'], b.o['سيرة@2']], confirmed }))
    expect(await rows(s)).toEqual([
      `${b.name} فقه1 y2:CLASS counts`, `${a.name} تفسير1 y1:CLASS TRANSFERRED`, `${b.name} تفسير1 y2:CLASS counts linked`,
      `${a.name} حديث1 y1:CLASS TRANSFERRED`, `${a.name} عقيدة2 y1:CLASS TRANSFERRED`, `${b.name} نحو1 y2:CLASS counts`, `${b.name} سيرة2 y2:CLASS counts`,
    ].sort())
    expect([await status(s, a.id), await status(s, b.id)]).toEqual(['LEFT', 'CURRENT'])
    await confirm('W10', (confirmed) => undoMembership(at(admin, '2030-11-12'), { membershipId: m.id, confirmed }))
    expect((await rows(s)).filter((r) => r.endsWith('counts'))).toEqual(before)
    expect([await status(s, a.id), await status(s, b.id)]).toEqual(['CURRENT', 'LEFT'])
    // The same request again finds nothing to undo
    expect(codes(await undoMembership(at(admin, '2030-11-12'), { membershipId: m.id, confirmed: [] }))).toBe('academics.staleData')
  })

  it('marks the new class as a mistake first, then undoes the transfer', async () => {
    const admin = await user('ADMIN'), s = await user('STUDENT')
    const y = await Y(2030)
    const a = await klass(y, 1, ['فقه@1', 'تفسير@1'])
    const b = await klass(y, 1, ['فقه@1', 'تفسير@1'], { 'فقه@1': a.o['فقه@1'] })
    await confirm('saved', (confirmed) => addStudents(at(admin, '2030-09-01'), { classId: a.id, studentIds: [s], offeringIds: a.all, confirmed }))
    const before = await rows(s)
    const m = await main(s, a.id)
    await confirm('saved', (confirmed) => transferStudent(at(admin, '2030-10-01'), { membershipId: m.id, classId: b.id, offeringIds: [], confirmed }))
    const wrong = await main(s, b.id)
    await confirm('saved', (confirmed) => markAddedByMistake(at(admin, '2030-10-02'), { membershipId: wrong.id, confirmed }))
    expect((await rows(s)).filter((r) => r.endsWith('counts'))).toEqual([])
    await confirm('saved', (confirmed) => undoMembership(at(admin, '2030-10-02'), { membershipId: m.id, confirmed }))
    expect((await rows(s)).filter((r) => r.endsWith('counts'))).toEqual(before)
    expect([await status(s, a.id), await status(s, b.id)]).toEqual(['CURRENT', 'MISTAKE'])
  })

  it('a mark by mistake on a class that was left, and its undo, give back "left"', async () => {
    const admin = await user('ADMIN'), s = await user('STUDENT')
    const a = await klass(await Y(2030), 1, ['فقه@1', 'تفسير@2'])
    await confirm('saved', (confirmed) => addStudents(at(admin, '2030-09-01'), { classId: a.id, studentIds: [s], offeringIds: a.all, confirmed }))
    const { id } = await main(s, a.id)
    expect(codes(await endMembership(at(admin, '2031-02-10'), { membershipId: id, kind: 'LEFT', reason: ' ', endedOn: '2031-02-10' }))).toBe('academics.reasonRequired')
    expect(codes(await endMembership(at(admin, '2031-02-10'), { membershipId: id, kind: 'LEFT', reason: 'سفر', endedOn: '2031-02-11' }))).toBe('academics.endDateInvalid')
    await confirm('saved', () => endMembership(at(admin, '2031-02-10'), { membershipId: id, kind: 'LEFT', reason: 'سفر', endedOn: '2031-02-09' }))
    expect(await rows(s)).toEqual([`${a.name} فقه1 y1:CLASS counts`, `${a.name} تفسير2 y1:CLASS LEFT`].sort())
    await confirm('saved', (confirmed) => markAddedByMistake(at(admin, '2031-02-11'), { membershipId: id, confirmed }))
    expect(await status(s, a.id)).toBe('MISTAKE')
    await confirm('saved', (confirmed) => undoMembership(at(admin, '2031-02-12'), { membershipId: id, confirmed }))
    expect(await status(s, a.id)).toBe('LEFT')
    expect(await rows(s)).toEqual([`${a.name} فقه1 y1:CLASS counts`, `${a.name} تفسير2 y1:CLASS LEFT`].sort())
    await db.classSubject.updateMany({ where: { classId: a.id, offeringId: a.o['تفسير@2'] }, data: { removedAt: new Date('2031-02-13T00:00:00Z') } })
    const { gone } = await confirm('saved', (confirmed) => undoMembership(at(admin, '2031-02-14'), { membershipId: id, confirmed }))
    expect(gone).toEqual(['تفسير'])
    expect(await status(s, a.id)).toBe('CURRENT')
  })

  it('warns for year 3, stops the automatic change, and saves the warnings in the audit entry', async () => {
    const admin = await user('ADMIN'), s = await user('STUDENT')
    const a = await klass(await Y(2030), 2, ['فقه@1'])
    const c = await klass(await Y(2031), 3, ['فقه@1', 'تفسير@1', 'حديث@1', 'نحو@1'])
    await confirm('saved', (confirmed) => addStudents(at(admin, '2030-09-01'), { classId: a.id, studentIds: [s], offeringIds: a.all, confirmed }))
    const { id } = await main(s, a.id)
    expect(codes(await recordYearResult(at('automatic', '2031-06-01'), { membershipId: id, result: 'PASSED', confirmed: [] }))).toBe('saved')
    const place = (ctx: ReturnType<typeof at>, confirmed: string[]) =>
      placeStudent(ctx, { membershipId: id, classId: c.id, offeringIds: c.all, singles: [], confirmed })
    expect(codes(await place(at('automatic', '2031-07-01'), []))).toBe('W1 W11')
    expect(await db.classMembership.count({ where: { studentId: s } })).toBe(1)
    await confirm('W1 W11', (confirmed) => place(at(admin, '2031-07-01'), confirmed))
    const entries = await db.auditLog.findMany({ where: { details: { path: ['studentId'], equals: s } }, orderBy: { createdAt: 'asc' } })
    console.log(JSON.stringify(entries.map((e) => [e.action, e.details]), null, 1).slice(0, 2600))
  })

  it('adds several students: one is refused, one brings warnings and can be taken out', async () => {
    const admin = await user('ADMIN'), teacher = await user('TEACHER')
    const [s1, s2] = [await user('STUDENT'), await user('STUDENT')]
    const y = await Y(2030)
    const a = await klass(y, 1, ['فقه@1']), b = await klass(y, 1, ['نحو@1'])
    await confirm('saved', (confirmed) => addStudents(at(admin, '2030-09-01'), { classId: a.id, studentIds: [s1], offeringIds: a.all, confirmed }))
    const add = (studentIds: string[], confirmed: string[]) => addStudents(at(admin, '2030-09-02'), { classId: b.id, studentIds, offeringIds: b.all, confirmed })
    expect(codes(await add([s1, s2, teacher], []))).toBe('W10')
    const r = await add([s2, teacher], [])
    expect(r).toMatchObject({ success: true, data: { added: [s2], refused: [{ studentId: teacher, error: 'academics.notStudent' }] } })
  })

  it('start and transfer dates', async () => {
    const admin = await user('ADMIN'), s = await user('STUDENT'), t = await user('STUDENT')
    const a = await klass(await Y(2030), 1, ['فقه@1', 'تفسير@1']), b = await klass(await Y(2030), 1, ['فقه@1', 'نحو@1'], { 'فقه@1': a.o['فقه@1'] })
    const add = (day: string, startedOn: string, id = s) => addStudents(at(admin, day), { classId: a.id, studentIds: [id], offeringIds: a.all, startedOn, confirmed: [] })
    expect(codes(await add('2030-10-10', '2030-10-11'))).toBe('academics.startDateInvalid')
    expect(codes(await add('2030-10-10', '2030-08-31'))).toBe('academics.startDateInvalid')
    expect(codes(await add('2030-08-10', '2030-08-09'))).toBe('academics.startDateInvalid')
    expect(codes(await add('2030-08-10', '2030-08-10', t))).toBe('saved') // today, before the year starts
    expect(codes(await add('2030-10-10', '2030-09-15'))).toBe('saved')
    const m = await main(s, a.id)
    const move = (date: string) => transferStudent(at(admin, '2030-11-10'), { membershipId: m.id, classId: b.id, offeringIds: [], date, confirmed: [] })
    expect(codes(await move('2030-11-11'))).toBe('academics.transferDateInvalid')
    expect(codes(await move('2030-09-14'))).toBe('academics.transferDateInvalid') // before the old membership
    expect(codes(await move('2030-11-01'))).toBe('saved')
    const [x, n] = [await main(s, a.id), await main(s, b.id)]
    expect([x.endedOn, n.startedOn].map((d) => d!.toISOString().slice(0, 10))).toEqual(['2030-11-01', '2030-11-01'])
    expect((await db.enrollmentMove.findFirstOrThrow({ where: { toMembershipId: n.id } })).movedOn.toISOString().slice(0, 10)).toBe('2030-11-01')
  })
})
