import '../setup/next-mocks'
import { refresh } from 'next/cache'
import { beforeAll, describe, expect, it } from 'vitest'
import { createLecturesAction } from '@/app/actions/lectures'
import type { Outcome, Warning } from '@/lib/academics'
import { db } from '@/lib/db'
import { createLectures } from '@/lib/lectures'
import { itIsAnAdminAction } from '../academics/action-checks'
import {
  at, codes, confirm, entriesOf, failsWithItsAuditEntry, klass, member, unchanged, user, year,
} from '../academics/world'
import { expectNoSecrets } from '../setup/no-secrets'
import { logInAs } from '../setup/log-in'
import { lecture, slot, teach } from './world'

const NOBODY = '00000000-0000-4000-8000-000000000000'
const START = '2030-09-01'

let admin: string
let y: string
beforeAll(async () => {
  admin = await user('ADMIN')
  y = await year(2030)
})

const create = (offeringId: string, slots: string[], confirmed: string[] = [], today = START) =>
  createLectures(at(admin, today), { offeringId, lectures: slots.map(slot), confirmed })
const warnings = (outcome: Outcome<unknown>): Warning[] =>
  !outcome.success && 'warnings' in outcome ? outcome.warnings.flatMap((g) => g.warnings) : []
const stored = (offeringId: string) => db.$queryRaw<unknown[]>`
  SELECT day::text || ' ' || to_char(start_time, 'HH24:MI') || '-' || to_char(end_time, 'HH24:MI') AS slot, status::text
  FROM lectures WHERE offering_id = ${offeringId}::uuid ORDER BY day, start_time`
const newOffering = async (key = 'فقه@1') => (await klass(y, 1, [key])).all[0]

describe('adding lectures', () => {
  it('saves the entered times with one audit entry for each lecture', async () => {
    const offeringId = await newOffering()
    const { data, entries } = await entriesOf(() => create(offeringId, ['2030-10-05 10:00-11:30', '2030-12-07 08:00-23:59']))
    if (!data.success) throw new Error(codes(data))
    const { ids } = data.data
    expect(await stored(offeringId)).toEqual([
      { slot: '2030-10-05 10:00-11:30', status: 'SCHEDULED' }, { slot: '2030-12-07 08:00-23:59', status: 'SCHEDULED' },
    ])
    // 10.6 compares it with the end of an enrollment
    const { createdAt } = await db.lecture.findUniqueOrThrow({ where: { id: ids[0] } })
    expect(createdAt.toISOString().slice(0, 16)).toBe('2030-09-01T09:00')
    expect(entries).toHaveLength(2)
    for (const [i, text] of ['2030-10-05 10:00-11:30', '2030-12-07 08:00-23:59'].entries()) {
      const details = { lectureId: ids[i], offeringId, old: null, new: slot(text), warnings: [] }
      expect(entries).toContainEqual({ userId: admin, action: 'lecture_created', details })
    }
  })

  it('works without a teacher, class or student, and for an old and a future semester', async () => {
    const subjectId = (await db.subject.create({ data: { name: 'بلا صف' } })).id
    for (const [academicYearId, day] of [[await year(2025), '2025-10-05'], [await year(2035), '2035-10-06']]) {
      const { id } = await db.offering.create({ data: { subjectId, academicYearId, semester: 'FIRST' } })
      const text = `${day} 10:00-11:00`
      if (day < START) await confirm('W20', (confirmed) => create(id, [text], confirmed))
      else expect(codes(await create(id, [text]))).toBe('saved')
      expect(await stored(id)).toHaveLength(1)
    }
  })

  it.each([
    ['no date', { day: '' }, 'lectures.timesRequired', 'day'],
    ['no start', { start: '' }, 'lectures.timesRequired', 'start'],
    ['no end', { end: '' }, 'lectures.timesRequired', 'end'],
    ['an end at the start', { end: '10:00' }, 'lectures.endBeforeStart', 'end'],
    ['an end before the start', { end: '09:59' }, 'lectures.endBeforeStart', 'end'],
  ])('refuses %s', async (_case, change, error, field) => {
    const offeringId = await newOffering()
    const lectures = [slot('2030-10-05 08:00-09:00'), { ...slot('2030-10-05 10:00-11:00'), ...change }]
    const outcome = await unchanged(() => createLectures(at(admin, START), { offeringId, lectures, confirmed: [] }))
    expect(outcome).toEqual({ success: false, error, field })
  })

  it('refuses an equal start, with a saved lecture and inside the request, but not with a cancelled one', async () => {
    const offeringId = await newOffering()
    await lecture(offeringId, '2030-10-05 10:00-11:00')
    await lecture(offeringId, '2030-10-05 12:00-13:00', { status: 'CANCELLED' })
    await lecture(offeringId, '2030-10-05 14:00-15:00', { status: 'MISTAKE' })
    const taken = { success: false, error: 'lectures.alreadyExists', field: 'start' }
    expect(await unchanged(() => create(offeringId, ['2030-10-04 10:00-11:00', '2030-10-05 10:00-12:00']))).toEqual(taken)
    expect(await unchanged(() => create(offeringId, ['2030-10-06 10:00-11:00', '2030-10-06 10:00-12:00']))).toEqual(taken)
    expect(codes(await create(offeringId, ['2030-10-05 12:00-13:00', '2030-10-05 14:00-15:00']))).toBe('saved')
    expect(codes(await create(await newOffering(), ['2030-10-05 10:00-11:00']))).toBe('saved')
  })

  it('accepts 200 lectures, and refuses 201, none, and an offering that does not exist', async () => {
    const offeringId = await newOffering()
    const days = Array.from({ length: 201 }, (_, i) => new Date(Date.UTC(2030, 8, 2 + i)).toISOString().slice(0, 10))
    const slots = days.map((day) => `${day} 10:00-11:00`)
    expect(codes(await unchanged(() => create(offeringId, slots)))).toBe('lectures.tooMany')
    expect(codes(await unchanged(() => create(offeringId, [])))).toBe('lectures.nothingNew')
    expect(codes(await unchanged(() => create(NOBODY, slots.slice(0, 1))))).toBe('academics.staleData')
    await confirm('W19', (confirmed) => create(offeringId, slots.slice(0, 200), confirmed))
    expect(await stored(offeringId)).toHaveLength(200)
  })

  it('saves one of several equal requests at the same time', async () => {
    const offeringId = await newOffering()
    for (let day = 10; day < 20; day++) {
      const outcomes = await Promise.all([1, 2, 3].map(() => create(offeringId, [`2030-10-${day} 10:00-11:00`])))
      expect(outcomes.map(codes).sort()).toEqual(['lectures.alreadyExists', 'lectures.alreadyExists', 'saved'])
    }
    expect(await stored(offeringId)).toHaveLength(10)
  })

  it('saves no lecture when the audit entries fail', async () => {
    const offeringId = await newOffering()
    const lectures = [slot('2030-10-05 10:00-11:00'), slot('2030-10-06 10:00-11:00')]
    await failsWithItsAuditEntry(at(admin, START), (ctx) => createLectures(ctx, { offeringId, lectures, confirmed: [] }))
  })
})

describe('the warnings', () => {
  it('W19: a day outside the semester', async () => {
    const offeringId = await newOffering()
    const run = (confirmed: string[]) => create(offeringId, ['2031-01-15 10:00-11:00', '2031-01-16 10:00-11:00'], confirmed)
    const expected = [{ code: 'W19', params: { days: ['2031-01-16'] } }]
    expect(warnings(await run([]))).toEqual(expected)
    const { entries } = await entriesOf(() => confirm('W19', run))
    // Each entry has the warnings of the whole action
    expect(entries).toMatchObject([{ details: { warnings: expected } }, { details: { warnings: expected } }])
  })

  it('W20: a start that has passed, also in this minute', async () => {
    const offeringId = await newOffering()
    const today = '2030-10-07' // at() works at 12:00 in Hebron
    await confirm('W20', (confirmed) => create(offeringId, ['2030-10-07 12:00-13:00'], confirmed, today))
    expect(codes(await create(offeringId, ['2030-10-07 13:01-14:00'], [], today))).toBe('saved')
  })

  it('W21: another lecture of the same offering, also inside the request, but not one that only touches it', async () => {
    const offeringId = await newOffering()
    await lecture(offeringId, '2030-10-05 10:00-11:00')
    await lecture(offeringId, '2030-10-05 13:00-14:00', { status: 'CANCELLED' })
    expect(codes(await create(offeringId, ['2030-10-05 11:00-12:00', '2030-10-05 09:00-10:00', '2030-10-05 13:30-14:00']))).toBe('saved')
    const run = (confirmed: string[]) =>
      create(offeringId, ['2030-10-05 10:59-11:01', '2030-10-06 10:00-11:00', '2030-10-06 10:30-11:30'], confirmed)
    expect(warnings(await run([]))).toEqual([{
      code: 'W21',
      params: {
        slots: ['2030-10-05 10:00-11:00', '2030-10-05 11:00-12:00', '2030-10-06 10:00-11:00', '2030-10-06 10:30-11:30'].map(slot),
      },
    }])
    await confirm('W21', run)
  })

  it('W22: only a teacher with an open assignment to both offerings', async () => {
    const [mine, other, foreign] = [await newOffering(), await newOffering('نحو@1'), await newOffering('صرف@1')]
    const [both, ended, onlyHere] = [await user('TEACHER', 'معلم'), await user('TEACHER'), await user('TEACHER')]
    for (const offeringId of [mine, other]) await teach(offeringId, both)
    await teach(mine, onlyHere)
    await teach(mine, ended)
    const { id } = await teach(other, ended)
    await db.teacherAssignment.update({ where: { id }, data: { endedOn: new Date('2030-09-20'), endedById: admin } })
    for (const text of ['2030-10-05 10:00-11:00', '2030-10-12 10:00-11:00']) await lecture(other, text)
    await lecture(foreign, '2030-10-05 10:00-11:00')

    const run = (confirmed: string[]) => create(mine, ['2030-10-05 09:00-10:30', '2030-10-12 10:30-12:00'], confirmed)
    const { fullName: teacher } = await db.user.findUniqueOrThrow({ where: { id: both } })
    const slots = [slot('2030-10-05 10:00-11:00'), slot('2030-10-12 10:00-11:00')]
    expect(warnings(await run([]))).toEqual([{ code: 'W22', params: { teacher, subject: 'نحو', slots } }])
    await confirm('W22', run)
  })

  it('W23: only students on both lists on that day, each one counted once', async () => {
    const c = await klass(y, 1, ['فقه@1', 'نحو@1'])
    const [both, left, late, onlyHere] = [await user('STUDENT'), await user('STUDENT'), await user('STUDENT'), await user('STUDENT')]
    await member(both, c, c.all, START)
    await member(left, c, c.all, START, { leftOn: '2030-10-06' })
    await member(late, c, c.all, '2030-10-12')
    await member(onlyHere, c, [c.o['فقه@1']], START)
    for (const day of ['2030-10-05', '2030-10-07', '2030-10-14']) await lecture(c.o['نحو@1'], `${day} 10:00-11:00`)

    const count = async (...days: string[]) =>
      warnings(await create(c.o['فقه@1'], days.map((day) => `${day} 10:30-11:30`))).map((w) => [w.code, w.params])
    const params = (n: number, ...days: string[]) =>
      ['W23', { subject: 'نحو', count: n, slots: days.map((day) => slot(`${day} 10:00-11:00`)) }]
    expect(await count('2030-10-05')).toEqual([params(2, '2030-10-05')])
    expect(await count('2030-10-07')).toEqual([params(1, '2030-10-07')])
    expect(await count('2030-10-14', '2030-10-05')).toEqual([params(3, '2030-10-05', '2030-10-14')])
    // Nobody is in both offerings
    const other = await klass(y, 1, ['صرف@1'])
    await member(await user('STUDENT'), other, other.all, START)
    expect(codes(await create(other.all[0], ['2030-10-05 10:30-11:30']))).toBe('saved')
  })

  it('come together, and an old confirmation is not enough when a new one appears', async () => {
    const c = await klass(y, 1, ['فقه@1', 'نحو@1'])
    const teacher = await user('TEACHER')
    await member(await user('STUDENT'), c, c.all, '2030-08-01')
    for (const offeringId of c.all) await teach(offeringId, teacher)
    const day = '2030-08-20'
    const run = (confirmed: string[]) => create(c.o['فقه@1'], [`${day} 10:00-11:00`], confirmed, '2030-08-21')

    const first = await unchanged(() => run([]))
    if (first.success || !('warnings' in first)) throw new Error('no warning')
    expect(codes(first)).toBe('W19 W20')
    await lecture(c.o['فقه@1'], `${day} 10:30-11:30`)
    await lecture(c.o['نحو@1'], `${day} 10:30-11:30`)
    const old = first.warnings.map((g) => g.fingerprint)
    expect(codes(await unchanged(() => run(old)))).toBe('W19 W20 W21 W22 W23')
    const { entries } = await entriesOf(() => confirm('W19 W20 W21 W22 W23', run))
    expect(entries).toHaveLength(1)
    // Every person of this file has this phone number
    expect(JSON.stringify(await db.auditLog.findMany())).not.toContain('0599000000')
    await expectNoSecrets([], {})
  })
})

describe('createLecturesAction', () => {
  const lectures = [slot('2030-10-05 10:00-11:00')]
  const valid = () => ({ offeringId: NOBODY, lectures, confirmed: [] })
  itIsAnAdminAction(createLecturesAction, valid, [
    { offeringId: 'x' }, { lectures: null }, { confirmed: undefined }, { ids: [] },
    { lectures: Array.from({ length: 201 }, () => lectures[0]) },
    ...[{ day: '2030-02-30' }, { day: '0202-10-05' }, { start: '24:00' }, { end: '9:00' }, { end: '10:00:00' }, { status: 'CANCELLED' }]
      .map((change) => ({ lectures: [{ ...lectures[0], ...change }] })),
  ])

  it('answers an empty field with its own text', async () => {
    await logInAs('ADMIN')
    const input = { offeringId: await newOffering(), lectures: [{ ...lectures[0], start: '' }], confirmed: [] }
    expect(await createLecturesAction(input)).toEqual({ success: false, error: 'lectures.timesRequired', field: 'start' })
  })

  it('saves and refreshes the page', async () => {
    await logInAs('ADMIN')
    const offeringId = await newOffering()
    expect(codes(await createLecturesAction({ offeringId, lectures, confirmed: [] }))).toBe('saved')
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(await stored(offeringId)).toHaveLength(1)
  })
})
