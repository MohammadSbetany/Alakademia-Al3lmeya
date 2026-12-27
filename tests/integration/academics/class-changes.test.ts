import '../setup/next-mocks'
import { refresh } from 'next/cache'
import { beforeAll, describe, expect, it } from 'vitest'
import { updateClassAction } from '@/app/actions/classes'
import { addClassSubject, createClass, removeClassSubject, updateClass, type StudyYear } from '@/lib/academics'
import { enrollmentStatus } from '@/lib/academics/rules'
import { db } from '@/lib/db'
import { loadStudents } from '@/lib/db/queries/academic-state'
import { logInAs } from '../setup/log-in'
import { itIsAnAdminAction } from './action-checks'
import {
  at, codes, confirm, entriesOf, failsWithItsAuditEntry, klass, member, subject, unchanged, user, year,
  type TestClass,
} from './world'

const NOBODY = '00000000-0000-4000-8000-000000000000'
const TODAY = '2030-10-01'

let admin: string
let thisYear: string
let nextYear: string
beforeAll(async () => {
  admin = await user('ADMIN')
  thisYear = await year(2030)
  nextYear = await year(2031)
})

type Change = { name?: string; academicYearId?: string; studyYear?: StudyYear; confirmed?: string[] }
/** Sends the whole form: what is not in `change` stays as it is */
async function update(c: TestClass, change: Change) {
  const row = await db.class.findUniqueOrThrow({ where: { id: c.id } })
  const { name, academicYearId, studyYear } = row
  const form = { id: c.id, name, academicYearId, studyYear: studyYear as StudyYear, confirmed: [], ...change }
  return updateClass(at(admin, TODAY), form)
}
const classOf = (c: TestClass) => db.class.findUniqueOrThrow({ where: { id: c.id } })
const yearsOf = async (offeringIds: string[]) => {
  const rows = await db.offering.findMany({ where: { id: { in: offeringIds } } })
  return offeringIds.map((id) => rows.find((row) => row.id === id)!.academicYearId)
}
const removeSubject = async (c: TestClass, offeringId: string) => {
  const link = await db.classSubject.findFirstOrThrow({ where: { classId: c.id, offeringId, removedAt: null } })
  const run = (confirmed: string[]) =>
    removeClassSubject(at(admin, TODAY), { classSubjectId: link.id, confirmed })
  const seen = await run([])
  if (!seen.success && 'warnings' in seen) await run(seen.warnings.map((g) => g.fingerprint))
}

describe('a new name', () => {
  it('needs no warning, also with subjects and students', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    await member(await user('STUDENT'), c, c.all, '2030-09-01')
    const { data, entries } = await entriesOf(() => update(c, { name: '  نساء   مسائي ' }))
    expect(codes(data)).toBe('saved')
    expect(await classOf(c)).toMatchObject({ name: 'نساء مسائي', studyYear: 1, academicYearId: thisYear })
    const details = { classId: c.id, old: { name: c.name }, new: { name: 'نساء مسائي' }, warnings: [] }
    expect(entries).toEqual([{ userId: admin, action: 'class_updated', details }])
  })

  it('is refused when it is empty or taken, also by the new study year or academic year', async () => {
    const [c, same] = [await klass(thisYear, 1, []), await klass(thisYear, 1, [])]
    expect(await unchanged(() => update(c, { name: ' ' }))).toEqual({
      success: false, error: 'academics.classNameRequired', field: 'name',
    })
    const taken = { success: false, error: 'academics.classNameTaken', field: 'name' }
    expect(await unchanged(() => update(c, { name: ` ${same.name}` }))).toEqual(taken)
    for (const [academicYearId, studyYear] of [[thisYear, 2], [nextYear, 1]] as const) {
      await db.class.create({ data: { name: c.name, academicYearId, studyYear } })
      expect(await unchanged(() => update(c, { academicYearId, studyYear }))).toEqual(taken)
    }
  })

  it('goes to one of two classes that ask for it at the same time', async () => {
    const both = [await klass(thisYear, 1, []), await klass(thisYear, 1, [])]
    const outcomes = await Promise.all(both.map((c) => update(c, { name: 'اسم واحد' })))
    expect(outcomes.map(codes).sort()).toEqual(['academics.classNameTaken', 'saved'])
  })
})

it('saves nothing when nothing changes, and for IDs that do not exist', async () => {
  const c = await klass(thisYear, 1, ['فقه@1'])
  expect(codes(await unchanged(() => update(c, {})))).toBe('saved')
  expect(codes(await unchanged(() => update(c, { academicYearId: NOBODY })))).toBe('academics.staleData')
  const form = { id: NOBODY, name: 'x', academicYearId: thisYear, studyYear: 1 as const, confirmed: [] }
  expect(codes(await unchanged(() => updateClass(at(admin, TODAY), form)))).toBe('academics.staleData')
})

describe('W6', () => {
  it('is shown for a class that has or had a subject or a student', async () => {
    const [withSubject, removed, withStudent, left] = [
      await klass(thisYear, 1, ['فقه@1']), await klass(thisYear, 1, ['فقه@1']),
      await klass(thisYear, 1, []), await klass(thisYear, 1, []),
    ]
    await removeSubject(removed, removed.o['فقه@1'])
    await member(await user('STUDENT'), withStudent, [], '2030-09-01')
    await member(await user('STUDENT'), left, [], '2030-09-01', { leftOn: '2030-09-20' })
    for (const c of [withSubject, removed, withStudent, left]) {
      expect(codes(await unchanged(() => update(c, { studyYear: 2 })))).toBe('W6')
      await confirm('W6', (confirmed) => update(c, { academicYearId: nextYear, confirmed }))
    }
  })

  it('is not needed for an empty class', async () => {
    const c = await klass(thisYear, 1, [])
    const { data, entries } = await entriesOf(() => update(c, { studyYear: 3, academicYearId: nextYear }))
    expect(codes(data)).toBe('saved')
    expect(await classOf(c)).toMatchObject({ studyYear: 3, academicYearId: nextYear })
    const details = {
      classId: c.id, old: { academicYearId: thisYear, studyYear: 1 }, new: { academicYearId: nextYear, studyYear: 3 },
      warnings: [], offeringIds: [], students: [],
    }
    expect(entries).toEqual([{ userId: admin, action: 'class_updated', details }])
  })
})

describe('a new study year', () => {
  it('changes only the counted years that came from this class, with one audit entry for each student', async () => {
    const c = await klass(thisYear, 1, ['أ@1', 'ب@1', 'ت@1', 'ث@2'])
    const other = await klass(thisYear, 1, ['أ@1'], { 'أ@1': c.o['أ@1'] })
    const [a, b, neighbour] = [await user('STUDENT'), await user('STUDENT'), await user('STUDENT')]
    const mine = await member(a, c, [c.o['أ@1'], c.o['ب@1']], '2030-09-01')
    const [first] = Object.values((await member(b, c, [c.o['أ@1']], '2030-09-01', { leftOn: '2030-09-20' })).enrollments)
    // From the other rules, these stay
    const main = await db.classMembership.findUniqueOrThrow({ where: { id: mine.id } })
    for (const [key, countedYearSource] of [['ت@1', 'REPEAT'], ['ث@2', 'ADMIN']] as const) {
      await db.enrollment.create({
        data: {
          studentId: a, membershipId: mine.id, offeringId: c.o[key], countedStudyYear: 1, countedYearSource,
          startedOn: main.startedOn, startActionId: main.startActionId,
        },
      })
    }
    await member(neighbour, other, other.all, '2030-09-01')

    const { entries } = await entriesOf(() => confirm('W6', (confirmed) => update(c, { studyYear: 2, confirmed })))
    const counted = async (studentId: string) => {
      const rows = await db.enrollment.findMany({ where: { studentId }, orderBy: { offeringId: 'asc' } })
      return Object.fromEntries(rows.map((row) => [row.offeringId, row.countedStudyYear]))
    }
    expect(await counted(a)).toEqual({ [c.o['أ@1']]: 2, [c.o['ب@1']]: 2, [c.o['ت@1']]: 1, [c.o['ث@2']]: 1 })
    expect(await counted(b)).toEqual({ [c.o['أ@1']]: 2 })
    expect(await counted(neighbour)).toEqual({ [c.o['أ@1']]: 1 })

    expect(entries).toHaveLength(3)
    expect(entries).toContainEqual({
      userId: admin, action: 'class_updated',
      details: { classId: c.id, old: { studyYear: 1 }, new: { studyYear: 2 }, warnings: [{ code: 'W6', params: {} }] },
    })
    for (const [studentId, enrollmentIds] of [[a, Object.values(mine.enrollments).sort()], [b, [first]]] as const) {
      expect(entries).toContainEqual({
        userId: admin, action: 'enrollment_study_year_changed',
        details: {
          studentId, classId: c.id, enrollmentIds, old: { countedStudyYear: 1 }, new: { countedStudyYear: 2 },
        },
      })
    }
  })

  it('is possible for a class with a shared offering', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    await klass(thisYear, 1, ['فقه@1'], { 'فقه@1': c.o['فقه@1'] })
    await confirm('W6', (confirmed) => update(c, { studyYear: 2, confirmed }))
  })
})

describe('a new academic year', () => {
  it('takes the offerings with their enrollments and assignments', async () => {
    const c = await klass(thisYear, 1, ['فقه@1', 'نحو@2'])
    const [student, teacher] = [await user('STUDENT'), await user('TEACHER')]
    await member(student, c, c.all, '2030-09-01')
    await db.teacherAssignment.create({
      data: { offeringId: c.all[0], teacherId: teacher, startedById: admin, startedOn: new Date('2030-09-01') },
    })
    const rows = async () => [
      await db.enrollment.findMany({ where: { studentId: student }, orderBy: { id: 'asc' } }),
      await db.teacherAssignment.findMany({ where: { teacherId: teacher } }),
      await db.classMembership.findMany({ where: { studentId: student } }),
      await db.classSubject.findMany({ where: { classId: c.id }, orderBy: { id: 'asc' } }),
    ]
    const before = await rows()
    const { entries } = await entriesOf(() =>
      confirm('W6', (confirmed) => update(c, { academicYearId: nextYear, confirmed })))
    expect(await yearsOf(c.all)).toEqual([nextYear, nextYear])
    expect(await db.offering.findMany({ where: { id: { in: c.all } }, orderBy: { semester: 'asc' } }))
      .toMatchObject([{ semester: 'FIRST' }, { semester: 'SECOND' }])
    expect(await rows()).toEqual(before)
    expect(entries).toEqual([
      {
        userId: admin, action: 'class_updated',
        details: {
          classId: c.id, old: { academicYearId: thisYear }, new: { academicYearId: nextYear },
          warnings: [{ code: 'W6', params: {} }], offeringIds: expect.arrayContaining(c.all), students: [],
        },
      },
    ])
  })

  it('shows W1 and W8 under the name of each student, and accepts only the same ones', async () => {
    const c = await klass(thisYear, 1, ['أ@1', 'ب@1'])
    const there = await klass(nextYear, 1, ['أ@1', 'ج@1'])
    const [both, quiet] = [await user('STUDENT'), await user('STUDENT')]
    await member(both, c, c.all, '2030-09-01')
    await member(both, there, there.all, '2030-09-01', { kind: 'SUBJECT_ONLY', studyYear: 1 })
    await member(quiet, c, c.all, '2030-09-01')

    const run = (confirmed: string[]) => update(c, { academicYearId: nextYear, confirmed })
    const own = [
      { code: 'W1', params: { count: 4, semester: 'FIRST', subjects: ['أ', 'أ', 'ب', 'ج'].sort() } },
      { code: 'W8', params: { subject: 'أ' } },
    ]
    const seen = await unchanged(() => run([]))
    if (seen.success || !('warnings' in seen)) throw new Error('no warning')
    expect(seen.warnings.map((g) => [g.student?.id ?? null, g.warnings])).toEqual([
      [null, [{ code: 'W6', params: {} }]], [both, own],
    ])
    expect(codes(await unchanged(() => run([seen.warnings[0].fingerprint])))).toBe('W1 W6 W8')

    // Meanwhile the student gets one more subject there
    const more = await klass(nextYear, 1, ['د@1'])
    await member(both, more, more.all, '2030-09-01', { kind: 'SUBJECT_ONLY', studyYear: 1 })
    const old = seen.warnings.map((g) => g.fingerprint)
    const again = await unchanged(() => run(old))
    expect(again).toMatchObject({ warnings: [{}, { warnings: [{ code: 'W1', params: { count: 5 } }, {}] }] })

    const { entries } = await entriesOf(() => confirm('W1 W6 W8', run))
    expect(entries).toMatchObject([
      {
        action: 'class_updated',
        details: {
          warnings: [{ code: 'W6' }],
          students: [{ studentId: both, warnings: [{ code: 'W1', params: { count: 5 } }, { code: 'W8' }] }],
        },
      },
    ])
  })

  it('is refused when an offering serves another class', async () => {
    const c = await klass(thisYear, 1, ['فقه@1', 'نحو@1'])
    const other = await klass(thisYear, 2, ['فقه@1'], { 'فقه@1': c.o['فقه@1'] })
    const refused = { success: false, error: 'academics.sharedOfferings', field: 'academicYearId' }
    expect(await unchanged(() => update(c, { academicYearId: nextYear }))).toEqual(refused)

    // The other class gives the subject up. A student there has ended with it, so nothing counts any more
    await member(await user('STUDENT'), other, other.all, '2030-09-01')
    await removeSubject(other, c.o['فقه@1'])
    await confirm('W6', (confirmed) => update(c, { academicYearId: nextYear, confirmed }))
    expect(await yearsOf(c.all)).toEqual([nextYear, nextYear])
  })

  it('is refused when an offering has a completed enrollment through another class', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const other = await klass(thisYear, 2, ['فقه@1'], { 'فقه@1': c.o['فقه@1'] })
    await member(await user('STUDENT'), other, other.all, '2030-09-01')
    await db.classSubject.updateMany({ where: { classId: other.id }, data: { removedAt: new Date() } })
    expect(codes(await unchanged(() => update(c, { academicYearId: nextYear })))).toBe('academics.sharedOfferings')
  })

  it('takes an offering that was removed from the class earlier, but not when another class uses it', async () => {
    const c = await klass(thisYear, 1, ['أ@1', 'ب@1', 'ت@1'])
    await klass(thisYear, 1, ['ب@1'], { 'ب@1': c.o['ب@1'] })
    await removeSubject(c, c.o['أ@1'])
    await removeSubject(c, c.o['ب@1'])
    await confirm('W6', (confirmed) => update(c, { academicYearId: nextYear, confirmed }))
    expect(await yearsOf(c.all)).toEqual([nextYear, thisYear, nextYear])
  })

  it('keeps completed enrollments of students who left completed', async () => {
    const c = await klass(thisYear, 1, ['فقه@1', 'نحو@2'])
    const student = await user('STUDENT')
    const { id } = await member(student, c, [c.o['فقه@1']], '2030-09-01')
    const { id: endActionId } = await db.studentAction.create({ data: { studentId: student, createdAt: new Date() } })
    // Left after semester 1
    await db.classMembership.update({
      where: { id }, data: { endedOn: new Date('2031-02-20'), endKind: 'LEFT', endActionId },
    })
    const status = async () => {
      const state = (await loadStudents(db, [student])).get(student)!
      return state.enrollments.map((e) => enrollmentStatus(state, e, '2031-03-01'))
    }
    expect(await status()).toEqual(['COMPLETED'])
    await confirm('W6', (confirmed) => update(c, { academicYearId: nextYear, confirmed }))
    expect(await status()).toEqual(['COMPLETED']) // Though the semester is in the future now
  })

  it('and a new study year are saved together', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const student = await user('STUDENT')
    await member(student, c, c.all, '2030-09-01')
    const { entries } = await entriesOf(() =>
      confirm('W6', (confirmed) => update(c, { name: 'منقول', academicYearId: nextYear, studyYear: 2, confirmed })))
    expect(await yearsOf(c.all)).toEqual([nextYear])
    expect(await db.enrollment.findFirst({ where: { studentId: student } })).toMatchObject({ countedStudyYear: 2 })
    expect(entries).toHaveLength(2)
  })

  it('never separates a class from an offering that another class gets at the same time', async () => {
    const seen = new Set<string>()
    for (let i = 0; i < 12; i++) {
      const [c, other] = [await klass(thisYear, 1, ['فقه@1']), await klass(thisYear, 1, [])]
      const warned = await update(c, { academicYearId: nextYear })
      if (warned.success || !('warnings' in warned)) throw new Error('no warning')
      const confirmed = warned.warnings.map((g) => g.fingerprint)
      const share = async () => addClassSubject(at(admin, TODAY), {
        classId: other.id, subjectId: await subject('فقه'), semester: 'FIRST', offeringId: c.all[0],
        studentIds: [], confirmed: [],
      })
      const move = () => update(c, { academicYearId: nextYear, confirmed })
      const outcomes = i % 2 ? await Promise.all([move(), share()]) : (await Promise.all([share(), move()])).reverse()
      seen.add(outcomes.map(codes).join(' '))
      // Every open subject is in the academic year of its class
      const links = await db.classSubject.findMany({
        where: { classId: { in: [c.id, other.id] }, removedAt: null }, include: { class: true, offering: true },
      })
      expect(links.every((l) => l.class.academicYearId === l.offering.academicYearId)).toBe(true)
    }
    const allowed = ['saved academics.offeringDoesNotFit', 'academics.sharedOfferings saved']
    expect([...seen].every((result) => allowed.includes(result))).toBe(true)
  })
})

it('saves nothing without its audit entries', async () => {
  const c = await klass(thisYear, 1, ['فقه@1'])
  await member(await user('STUDENT'), c, c.all, '2030-09-01')
  const form = { id: c.id, name: c.name, academicYearId: nextYear, studyYear: 2 as const }
  const seen = await updateClass(at(admin, TODAY), { ...form, confirmed: [] })
  if (seen.success || !('warnings' in seen)) throw new Error('no warning')
  const confirmed = seen.warnings.map((g) => g.fingerprint)
  await failsWithItsAuditEntry(at(admin, TODAY), (ctx) => updateClass(ctx, { ...form, confirmed }))
})

it('a class needs a name that can be read', async () => {
  const c = await klass(thisYear, 1, [])
  const required = { success: false, error: 'academics.classNameRequired', field: 'name' }
  expect(await unchanged(() => update(c, { name: '\u200c' }))).toEqual(required)
  const form = { name: '\u200c', academicYearId: thisYear, studyYear: 1 as const, subjects: [], confirmed: [] }
  expect(await unchanged(() => createClass(at(admin, TODAY), form))).toEqual(required)
})

// Two admins have the same page open (20.13)
it('saves nothing when another admin has changed the class since the page was opened', async () => {
  const c = await klass(thisYear, 1, [])
  const shown = { name: c.name, academicYearId: thisYear, studyYear: 1 as const }
  const save = (change: Change) =>
    updateClass(at(admin, TODAY), { id: c.id, ...shown, ...change, shown, confirmed: [] })
  expect(codes(await save({ studyYear: 2 }))).toBe('saved')
  // The old page would bring the first study year back
  expect(codes(await unchanged(() => save({ name: 'اسم من صفحة قديمة' })))).toBe('academics.staleData')
  expect(codes(await unchanged(() => save({})))).toBe('academics.staleData')
  // The same request twice is no mistake
  expect(codes(await unchanged(() => save({ studyYear: 2 })))).toBe('saved')
})

describe('updateClassAction', () => {
  const valid = () => {
    const values = { name: 'صف', academicYearId: thisYear, studyYear: 1 }
    return { id: NOBODY, ...values, shown: values, confirmed: [] }
  }
  itIsAnAdminAction(updateClassAction, valid, [
    { id: 'x' }, { name: null }, { academicYearId: undefined }, { studyYear: 5 }, { confirmed: [5] },
    { nextClassId: null }, { shown: undefined }, { shown: { name: 'صف' } },
  ])

  it('saves and refreshes the page', async () => {
    const c = await klass(thisYear, 1, [])
    await logInAs('ADMIN')
    expect(codes(await updateClassAction({ ...valid(), id: c.id, name: 'من الموقع', shown: { ...valid().shown, name: c.name } }))).toBe('saved')
    expect(refresh).toHaveBeenCalledTimes(1)
  })
})
