import { beforeAll, describe, expect, it } from 'vitest'
import { addClassSubject, createClass, type NewClassSubject } from '@/lib/academics'
import { db } from '@/lib/db'
import { at, codes, examEntriesOf, entriesOf, failsWithItsAuditEntry, klass, saved, subject, unchanged, user, year } from '../academics/world'
import { ownerDb } from '../setup/owner-db'

let admin: string
let yearId: string
let count = 0
const ctx = () => at(admin, '2030-09-10')

beforeAll(async () => {
  admin = await user('ADMIN')
  yearId = await year(2030)
})

const pick = async (name: string, offeringId: string | null = null): Promise<NewClassSubject> => ({
  subjectId: await subject(name), semester: 'FIRST', offeringId,
})
const input = (subjects: NewClassSubject[]) => ({
  name: `صف جديد ${(count += 1)}`, academicYearId: yearId, studyYear: 1 as const, subjects, confirmed: [],
})
const offeringsOf = async (classId: string) =>
  (await db.classSubject.findMany({ where: { classId }, select: { offeringId: true } })).map((row) => row.offeringId)
const examsOf = (offeringId: string) => db.exam.findMany({ where: { offeringId }, orderBy: { type: 'asc' } })

async function expectTwoDrafts(offeringId: string) {
  const draft = {
    offeringId, name: null, startsAt: null, endsAt: null, durationMinutes: null, shuffleQuestions: false, shuffleOptions: false,
    publishedAt: null, cancelledAt: null, releasedAt: null, correctedAt: null, createdById: null,
  }
  const exams = await examsOf(offeringId)
  expect(exams).toMatchObject([{ ...draft, type: 'MIDTERM' }, { ...draft, type: 'FINAL' }])
  expect(exams.map((exam) => [exam.percentage.toString(), exam.createdAt.toISOString().slice(0, 10)])).toEqual(
    Array(2).fill(['40', '2030-09-10'])
  )
}

describe('a new offering gets its midterm and final (7.1)', () => {
  it('with a new class', async () => {
    const subjects = [await pick('فقه'), await pick('تفسير')]
    const { data, entries } = await entriesOf(() => saved(createClass(ctx(), input(subjects))))
    const offerings = await offeringsOf(data.id)
    expect(offerings).toHaveLength(2)
    for (const id of offerings) {
      await expectTwoDrafts(id)
      expect(entries).toEqual(expect.arrayContaining(await examEntriesOf(id, admin)))
    }
    expect(entries).toHaveLength(1 + 2 * 2)
  })

  it('with a subject that is added to a class', async () => {
    const c = await klass(yearId, 1, [])
    const added = { classId: c.id, studentIds: [], confirmed: [], ...await pick('نحو') }
    const { entries } = await entriesOf(() => saved(addClassSubject(ctx(), added)))
    const [offeringId] = await offeringsOf(c.id)
    await expectTwoDrafts(offeringId)
    expect(entries).toEqual(expect.arrayContaining(await examEntriesOf(offeringId, admin)))
    expect(entries).toHaveLength(1 + 2)
  })
})

describe('no second pair', () => {
  it('when another class uses the same offering, in both operations', async () => {
    const first = await saved(createClass(ctx(), input([await pick('صرف')])))
    const [offeringId] = await offeringsOf(first.id)
    const before = await db.exam.findMany({ orderBy: { id: 'asc' } })
    await saved(createClass(ctx(), input([await pick('صرف', offeringId)])))
    const c = await klass(yearId, 1, [])
    await saved(addClassSubject(ctx(), { classId: c.id, studentIds: [], confirmed: [], ...await pick('صرف', offeringId) }))
    expect(await db.exam.findMany({ orderBy: { id: 'asc' } })).toEqual(before)
  })

  it('when the same request comes twice at the same time', async () => {
    const c = await klass(yearId, 1, [])
    const added = { classId: c.id, studentIds: [], confirmed: [], ...await pick('بلاغة') }
    const before = await db.exam.count()
    const outcomes = await Promise.all([addClassSubject(ctx(), added), addClassSubject(ctx(), added)])
    expect(outcomes.map(codes).sort()).toEqual(['academics.subjectAlreadyInClass', 'saved'])
    expect(await db.exam.count()).toBe(before + 2)
  })
})

describe('nothing is saved', () => {
  it('when the audit entries cannot be saved', async () => {
    const c = await klass(yearId, 1, [])
    const [subjects, other] = [[await pick('فقه')], await pick('عقيدة')]
    await failsWithItsAuditEntry(ctx(), (change) => createClass(change, input(subjects)))
    await failsWithItsAuditEntry(ctx(), (change) => addClassSubject(change, { classId: c.id, studentIds: [], confirmed: [], ...other }))
  })

  it('when the exams cannot be saved: no class and no offering without them', async () => {
    const subjects = [await pick('فقه')]
    await ownerDb.$executeRaw`ALTER TABLE exams ADD CONSTRAINT exams_stop CHECK (type <> 'FINAL') NOT VALID`
    await unchanged(() => expect(createClass(ctx(), input(subjects))).rejects.toThrow())
    await ownerDb.$executeRaw`ALTER TABLE exams DROP CONSTRAINT exams_stop`
    await saved(createClass(ctx(), input(subjects)))
  })
})
