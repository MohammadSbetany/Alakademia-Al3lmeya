import { redirectOf } from '../setup/next-mocks'
import { refresh } from 'next/cache'
import { beforeAll, describe, expect, it } from 'vitest'
import { createClassAction, setNextClassAction } from '@/app/actions/classes'
import { createClass, createSubject, updateSubject, type NewClassSubject, type StudyYear } from '@/lib/academics'
import { setNextClass } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { loadClasses } from '@/lib/db/queries/academic-state'
import { logInAs } from '../setup/log-in'
import { itIsAnAdminAction } from './action-checks'
import {
  at, codes, confirm, entriesOf, examEntriesOf, failsWithItsAuditEntry, klass, subject, unchanged, user, year,
} from './world'

const NOBODY = '00000000-0000-4000-8000-000000000000'

let admin: string
let thisYear: string
let nextYear: string
beforeAll(async () => {
  admin = await user('ADMIN')
  thisYear = await year(2030)
  nextYear = await year(2031)
})
/** In the first semester */
const today = () => at(admin, '2030-10-01')

/** 'فقه@1' is the subject in semester 1 with a new offering */
async function pick(key: string, offeringId: string | null = null): Promise<NewClassSubject> {
  const [name, number] = key.split('@')
  return { semester: number === '1' ? 'FIRST' : 'SECOND', subjectId: await subject(name), offeringId }
}
const pickAll = (...keys: string[]) => Promise.all(keys.map((key) => pick(key)))

type Input = Parameters<typeof createClass>[1]
const inputOf = (name: string, other: Partial<Input> = {}): Input => ({
  name, academicYearId: thisYear, studyYear: 1, subjects: [], confirmed: [], ...other,
})
const create = (name: string, other: Partial<Input> = {}) => createClass(today(), inputOf(name, other))
const idOf = (outcome: Awaited<ReturnType<typeof create>>) => {
  if (!outcome.success) throw new Error(codes(outcome))
  return outcome.data.id
}
const stateOf = async (id: string) => (await loadClasses(db, [id])).get(id)!

const isExam = (entry: unknown) => (entry as { action: string }).action === 'exam_created'

describe('createClass', () => {
  it('saves the class with all its subjects and one audit entry', async () => {
    const shared = await klass(thisYear, 2, ['تفسير@1'])
    const subjects = [await pick('فقه@1'), await pick('تفسير@1', shared.o['تفسير@1']), await pick('نحو@2')]
    const { data, entries } = await entriesOf(() => create('  رجال   أول ', { subjects }))
    const id = idOf(data)

    const state = await stateOf(id)
    expect(state).toMatchObject({ name: 'رجال أول', studyYear: 1, year: { id: thisYear } })
    const links = await db.classSubject.findMany({ where: { classId: id } })
    // The time of the change, not of the database: it is compared with year results (10.9)
    expect(new Set(links.map(({ createdAt }) => createdAt.toISOString().slice(0, 10)))).toEqual(new Set(['2030-10-01']))
    expect(new Set(links.map(({ createdAt }) => createdAt.getTime())).size).toBe(1)

    const offeringOf = (i: number) => links.find((link) => link.subjectId === subjects[i].subjectId)!.offeringId
    expect(offeringOf(1)).toBe(shared.o['تفسير@1'])
    expect(await db.offering.findUnique({ where: { id: offeringOf(2) } })).toMatchObject({
      subjectId: subjects[2].subjectId, academicYearId: thisYear, semester: 'SECOND',
    })
    // Only the two new offerings get exams
    const exams = [...await examEntriesOf(offeringOf(0), admin), ...await examEntriesOf(offeringOf(2), admin)]
    expect(exams).toHaveLength(4)
    expect(entries).toHaveLength(5)
    expect(entries).toEqual(expect.arrayContaining(exams))
    expect(entries.filter((entry) => !isExam(entry))).toEqual([
      {
        userId: admin,
        action: 'class_created',
        details: {
          classId: id,
          new: {
            name: 'رجال أول',
            academicYearId: thisYear,
            studyYear: 1,
            subjects: subjects.map(({ subjectId, semester }, i) => ({ subjectId, semester, offeringId: offeringOf(i) })),
          },
          warnings: [],
        },
      },
    ])
  })

  it('allows several classes of one study year, without subjects, and in the middle of the year', async () => {
    const middle = at(admin, '2031-02-20')
    for (const name of ['رجال', 'نساء صباحي', 'نساء مسائي']) {
      expect(codes(await createClass(middle, inputOf(name)))).toBe('saved')
    }
    // Study year 1 in every academic year, and the same name in another study year or academic year
    expect(codes(await create('رجال', { academicYearId: nextYear }))).toBe('saved')
    expect(codes(await create('رجال', { studyYear: 2 }))).toBe('saved')
  })

  it('allows a class for a past year', async () => {
    const past = await year(2020)
    expect(codes(await create('قديم', { academicYearId: past }))).toBe('saved')
  })

  it('refuses an empty or taken name and an unknown year', async () => {
    expect(await unchanged(() => create('  '))).toEqual({
      success: false, error: 'academics.classNameRequired', field: 'name',
    })
    await create('صف النور')
    expect(await unchanged(() => create(' صف  النور'))).toEqual({
      success: false, error: 'academics.classNameTaken', field: 'name',
    })
    expect(codes(await unchanged(() => create('آخر', { academicYearId: NOBODY })))).toBe('academics.staleData')
  })

  it('saves one of two equal requests at the same time', async () => {
    const subjects = await pickAll('فقه@1')
    const run = () => create('مرتان', { subjects })
    const before = await db.offering.count()
    expect((await Promise.all([run(), run()])).map(codes).sort()).toEqual(['academics.classNameTaken', 'saved'])
    expect(await db.offering.count()).toBe(before + 1)
  })

  it('refuses an offering of another academic year, semester or subject', async () => {
    const [here, there] = [await klass(thisYear, 1, ['فقه@1', 'فقه@2']), await klass(nextYear, 1, ['فقه@1'])]
    const wrong = [
      await pick('فقه@1', there.o['فقه@1']),
      await pick('فقه@1', here.o['فقه@2']),
      await pick('نحو@1', here.o['فقه@1']),
    ]
    for (const last of wrong) {
      const outcome = await unchanged(async () => create('لا يناسب', { subjects: [await pick('تفسير@1'), last] }))
      expect(outcome).toEqual({ success: false, error: 'academics.offeringDoesNotFit', field: 'subjects.1' })
    }
  })

  it('refuses the same subject twice in one semester', async () => {
    const other = await klass(thisYear, 1, ['فقه@1'])
    const subjects = [await pick('فقه@1'), await pick('فقه@1', other.o['فقه@1'])]
    expect(await unchanged(() => create('مكرر', { subjects }))).toEqual({
      success: false, error: 'academics.subjectAlreadyInClass', field: 'subjects.1',
    })
  })

  it('refuses a stopped or unknown subject and an unknown offering', async () => {
    const created = await createSubject(today(), { name: 'مادة موقوفة' })
    const subjectId = (created as { data: { id: string } }).data.id
    const old = await db.offering.create({ data: { subjectId, academicYearId: thisYear, semester: 'FIRST' } })
    await updateSubject(today(), { id: subjectId, stopped: true })
    const wrong: NewClassSubject[] = [
      { semester: 'FIRST', subjectId, offeringId: null },
      { semester: 'FIRST', subjectId, offeringId: old.id },
      { semester: 'FIRST', subjectId: NOBODY, offeringId: null },
      await pick('فقه@1', NOBODY),
    ]
    for (const last of wrong) {
      expect(codes(await unchanged(() => create('موقوف', { subjects: [last] })))).toBe('academics.staleData')
    }
    await updateSubject(today(), { id: subjectId, stopped: false })
    expect(codes(await create('موقوف', { subjects: [wrong[1]] }))).toBe('saved')
  })

  it('shows W2, W3 and W4 together, and saves with their confirmation', async () => {
    const subjects = await pickAll('فقه@1', 'تفسير@1', 'نحو@1', 'صرف@1', 'فقه@2')
    const february = at(admin, '2031-02-01') // Semester 1 has ended
    const { data, entries } = await entriesOf(() =>
      confirm('W2 W3 W4 W4 W4 W4', (confirmed) => createClass(february, inputOf('كثير', { subjects, confirmed })))
    )
    expect((await stateOf(data.id)).links).toHaveLength(5)
    const w4 = ['فقه', 'تفسير', 'نحو', 'صرف'].map((name) => ({ code: 'W4', params: { subject: name } }))
    const warnings = [{ code: 'W2', params: { count: 4, semester: 'FIRST' } }, { code: 'W3', params: { subject: 'فقه' } }, ...w4]
    expect(entries.filter(isExam)).toHaveLength(10)
    expect(entries.filter((entry) => !isExam(entry))).toMatchObject([{ action: 'class_created', details: { warnings } }])
  })

  it('warns about the end of a semester only from the next day', async () => {
    const subjects = await pickAll('فقه@1')
    const on = (day: string, name: string) => createClass(at(admin, day), inputOf(name, { subjects }))
    expect(codes(await on('2031-01-15', 'آخر يوم'))).toBe('saved')
    expect(codes(await unchanged(() => on('2031-01-16', 'بعده')))).toBe('W4')
  })

  it('does not accept a confirmation for other numbers', async () => {
    const [four, five] = [['أ@1', 'ب@1', 'ت@1', 'ث@1'], ['أ@1', 'ب@1', 'ت@1', 'ث@1', 'ج@1']]
    const seen = await create('عدد', { subjects: await pickAll(...four) })
    if (seen.success || !('warnings' in seen)) throw new Error('no warning')
    const confirmed = seen.warnings.map((group) => group.fingerprint)
    const subjects = await pickAll(...five)
    expect(codes(await unchanged(() => create('عدد', { subjects, confirmed })))).toBe('W2')
  })

  it('accepts exactly 3 subjects in each semester without a warning', async () => {
    const subjects = await pickAll('أ@1', 'ب@1', 'ت@1', 'ث@2', 'ج@2', 'ح@2')
    expect(codes(await create('كامل', { subjects }))).toBe('saved')
  })

  it('saves nothing without its audit entry', async () => {
    const subjects = await pickAll('فقه@1')
    await failsWithItsAuditEntry(today(), (ctx) => createClass(ctx, inputOf('بلا سجل', { subjects })))
  })
})

describe('setNextClass', () => {
  const set = (id: string, nextClassId: string | null) => setNextClass(today(), { id, nextClassId })

  it('sets it, changes it and takes it away, with an audit entry each time', async () => {
    const [first, a, b] = [await klass(thisYear, 1, []), await klass(nextYear, 2, []), await klass(nextYear, 2, [])]
    const steps: [string | null, string | null][] = [[null, a.id], [a.id, b.id], [b.id, null]]
    for (const [old, next] of steps) {
      const { data, entries } = await entriesOf(() => set(first.id, next))
      expect(codes(data)).toBe('saved')
      expect(await db.class.findUnique({ where: { id: first.id } })).toMatchObject({ nextClassId: next })
      const details = { classId: first.id, old: { nextClassId: old }, new: { nextClassId: next } }
      expect(entries).toEqual([{ userId: admin, action: 'class_updated', details }])
      expect(codes(await unchanged(() => set(first.id, next)))).toBe('saved') // The same request twice
    }
  })

  it('does not bring an old value back from an old page (20.13)', async () => {
    const [first, a, b] = [await klass(thisYear, 1, []), await klass(nextYear, 2, []), await klass(nextYear, 2, [])]
    const save = (nextClassId: string | null, shown: string | null) =>
      setNextClass(today(), { id: first.id, nextClassId, shown })
    expect(codes(await save(a.id, null))).toBe('saved')
    // This page was opened before
    for (const old of [b.id, null]) expect(codes(await unchanged(() => save(b.id, old)))).toBe('academics.staleData')
    expect(codes(await unchanged(() => save(a.id, null)))).toBe('saved') // The same request twice
    expect(codes(await unchanged(() => save(null, null)))).toBe('academics.staleData')
    // The page shows a next class that does not fit any more as none
    await db.class.update({ where: { id: a.id }, data: { studyYear: 3 } })
    expect(codes(await unchanged(() => save(b.id, a.id)))).toBe('academics.staleData')
    expect(codes(await save(b.id, null))).toBe('saved')
  })

  it('refuses a class that does not fit', async () => {
    const first = await klass(thisYear, 1, [])
    const wrong: [string, string, StudyYear][] = [
      ['the same study year', nextYear, 1],
      ['two study years later', nextYear, 3],
      ['the same academic year', thisYear, 2],
      ['an earlier academic year', await year(2028), 2],
    ]
    for (const [name, academicYearId, studyYear] of wrong) {
      const next = await klass(academicYearId, studyYear, [])
      expect([name, codes(await unchanged(() => set(first.id, next.id)))]).toEqual([name, 'academics.staleData'])
    }
    const last = await klass(thisYear, 4, [])
    for (const [id, next] of [[first.id, NOBODY], [NOBODY, first.id], [NOBODY, null], [first.id, first.id], [last.id, first.id]]) {
      expect(codes(await unchanged(() => set(id!, next)))).toBe('academics.staleData')
    }
  })

  it('accepts a class that starts two years later', async () => {
    const [first, later] = [await klass(thisYear, 1, []), await klass(await year(2033), 2, [])]
    expect(codes(await set(first.id, later.id))).toBe('saved')
  })

  it('saves nothing without its audit entry', async () => {
    const [first, next] = [await klass(thisYear, 1, []), await klass(nextYear, 2, [])]
    await failsWithItsAuditEntry(today(), (ctx) => setNextClass(ctx, { id: first.id, nextClassId: next.id }))
  })
})

describe('Server Actions', () => {
  describe('createClassAction', () => {
    const valid = () => ({ name: 'صف', academicYearId: thisYear, studyYear: 1, subjects: [], confirmed: [] })
    const item = { semester: 'FIRST', subjectId: NOBODY, offeringId: null }
    itIsAnAdminAction(createClassAction, valid, [
      { studyYear: 0 }, { studyYear: 5 }, { studyYear: '1' }, { studyYear: 1.5 }, { academicYearId: 'x' },
      { name: undefined }, { name: 'x'.repeat(101) }, { subjects: [{ ...item, semester: 'THIRD' }] },
      { subjects: [{ ...item, offeringId: '' }] }, { subjects: [{ ...item, extra: 1 }] },
      { subjects: Array(41).fill(item) }, { confirmed: ['x'] },
    ])

    it('goes to the page of the new class, and stays on the form with an error', async () => {
      await logInAs('ADMIN')
      const path = await redirectOf(() => createClassAction({ ...valid(), name: 'من الموقع' }))
      const { id } = await db.class.findFirstOrThrow({ where: { name: 'من الموقع' } })
      expect(path).toBe(`/admin/classes/${id}`)
      const again = await createClassAction({ ...valid(), name: 'من الموقع' })
      expect(again).toEqual({ success: false, error: 'academics.classNameTaken', field: 'name' })
    })
  })

  describe('setNextClassAction', () => {
    const wrong = [{ id: 'x' }, { nextClassId: '' }, { nextClassId: undefined }, { shown: undefined }, { shown: 'x' }]
    itIsAnAdminAction(setNextClassAction, () => ({ id: NOBODY, nextClassId: null, shown: null }), wrong)

    it('saves and refreshes the page', async () => {
      const [first, next] = [await klass(thisYear, 1, []), await klass(nextYear, 2, [])]
      await logInAs('ADMIN')
      expect(codes(await setNextClassAction({ id: first.id, nextClassId: next.id, shown: null }))).toBe('saved')
      expect(refresh).toHaveBeenCalledTimes(1)
    })
  })
})
