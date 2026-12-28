import { redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import { deleteAcademicYearAction } from '@/app/actions/academic-years'
import { deleteClassAction } from '@/app/actions/classes'
import { deleteSubjectAction } from '@/app/actions/subjects'
import {
  addStudents, deleteAcademicYear, deleteClass, deleteSubject, getAcademicYear, getClassSummary, getSubjectList,
  updateClass, updateSubject, type ChangeContext, type Outcome, type YearDates,
} from '@/lib/academics'
import { setNextClass } from '@/lib/academics/placing'
import { startUpload } from '@/lib/books'
import { db } from '@/lib/db'
import * as rows from '@/lib/db/queries/academic-deletes'
import { prepareImport } from '@/lib/question-import'
import { lines, makeDocx } from '../../unit/question-import/make-docx'
import { newEdition, newUpload } from '../books/world'
import { newQuestion } from '../exams/world'
import { waitingForLocks } from '../setup/locks'
import { logInAs } from '../setup/log-in'
import { ownerDb } from '../setup/owner-db'
import { itIsAnAdminAction } from './action-checks'
import { at, codes, entriesOf, failsWithItsAuditEntry, klass, member, tally, unchanged, user, year } from './world'

// Requirement 22: a class, subject or academic year that was created by mistake, only while nothing belongs to it

const STALE = 'academics.staleData'
const DAY = '2030-10-01'
const date = (day: string) => new Date(`${day}T00:00:00Z`)

let admin: string
let other: string
let yearId: string
let student: string
beforeAll(async () => {
  admin = await user('ADMIN')
  other = await user('ADMIN')
  student = await user('STUDENT')
  yearId = await year(2030)
})
const today = (who = admin): ChangeContext => at(who, DAY)

const oneQuestion = makeDocx(lines(['ما حكم النية؟', 'أ) سنة', 'ب) فرض', 'ج) مكروهة', 'د) مباحة', 'الإجابة: ب', 'الصعوبة: سهل'].join('\n')))

let count = 0
let start = 2100
type Kind = 'class' | 'subject' | 'year'
type Thing = { id: string; name: string; shown: object }

const datesOf = (first: number): YearDates => ({
  startDate: `${first}-09-01`, endDate: `${first + 1}-06-30`, semester1Start: `${first}-09-01`,
  semester1End: `${first + 1}-01-15`, semester2Start: `${first + 1}-02-01`, semester2End: `${first + 1}-06-30`,
})

const NEW: Record<Kind, () => Promise<Thing>> = {
  class: async () => {
    const { id, name } = await klass(yearId, 1, [])
    return { id, name, shown: { name, academicYearId: yearId, studyYear: 1 } }
  },
  subject: async () => {
    const name = `مادة خطأ ${(count += 1)}`
    const { id } = await db.subject.create({ data: { name } })
    return { id, name, shown: { name, stopped: false } }
  },
  year: async () => {
    start -= 1
    return { id: await year(start), name: `${start}-${start + 1}`, shown: datesOf(start) }
  },
}

type Run = (ctx: ChangeContext, thing: Pick<Thing, 'id' | 'shown'>) => Promise<Outcome<null>>
const DELETE = { class: deleteClass, subject: deleteSubject, year: deleteAcademicYear } as unknown as Record<Kind, Run>
const remove = (kind: Kind, { id, shown }: Thing, ctx = today()) => DELETE[kind](ctx, { id, shown })
/** Without the operation, as a person with the login of the owner */
const REMOVE_RAW: Record<Kind, (id: string) => Promise<unknown>> = {
  class: (id) => ownerDb.$executeRaw`DELETE FROM classes WHERE id = ${id}::uuid`,
  subject: (id) => ownerDb.$executeRaw`DELETE FROM subjects WHERE id = ${id}::uuid`,
  year: (id) => ownerDb.$executeRaw`DELETE FROM academic_years WHERE id = ${id}::uuid`,
}
const exists: Record<Kind, (id: string) => Promise<boolean>> = {
  class: async (id) => (await db.class.count({ where: { id } })) === 1,
  subject: async (id) => (await db.subject.count({ where: { id } })) === 1,
  year: async (id) => (await db.academicYear.count({ where: { id } })) === 1,
}
/** What the pages use for the button */
const showsButton: Record<Kind, (id: string) => Promise<boolean>> = {
  class: async (id) => (await getClassSummary(id))!.empty,
  subject: async (id) => (await getSubjectList()).find((subject) => subject.id === id)!.empty,
  year: async (id) => (await getAcademicYear(id))!.empty,
}
const KINDS: Kind[] = ['class', 'subject', 'year']

describe('something empty is deleted', () => {
  it.each(KINDS)('a %s, with its button and one audit entry that has its name', async (kind) => {
    const thing = await NEW[kind]()
    expect(await showsButton[kind](thing.id)).toBe(true)
    const { data, entries } = await entriesOf(() => remove(kind, thing))
    expect(codes(data)).toBe('saved')
    expect(await exists[kind](thing.id)).toBe(false)
    const details = {
      class: { classId: thing.id, old: thing.shown, academicYear: '2030-2031' },
      subject: { subjectId: thing.id, old: thing.shown },
      year: { academicYearId: thing.id, old: thing.shown },
    }
    const action = { class: 'class_deleted', subject: 'subject_deleted', year: 'academic_year_deleted' }[kind]
    expect(entries).toEqual([{ userId: admin, action, details: details[kind] }])
  })

  it('also a subject that is stopped, and a class that has a next class', async () => {
    const subject = await NEW.subject()
    await updateSubject(today(), { id: subject.id, stopped: true })
    expect(codes(await remove('subject', { ...subject, shown: { name: subject.name, stopped: true } }))).toBe('saved')
    const one = await NEW.class()
    const next = await klass(await year(2040), 2, [])
    expect(codes(await setNextClass(today(), { id: one.id, nextClassId: next.id }))).toBe('saved')
    expect(codes(await remove('class', one))).toBe('saved')
    expect(await exists.class(next.id)).toBe(true)
  })

  it('the name is free for a new one', async () => {
    const { id, name, shown } = await NEW.subject()
    await remove('subject', { id, name, shown })
    await db.subject.create({ data: { name } })
  })

  it.each(KINDS)('nothing is deleted when the audit entry of a %s fails', async (kind) => {
    const thing = await NEW[kind]()
    await failsWithItsAuditEntry(today(), (ctx) => remove(kind, thing, ctx))
  })
})

// ---- Every kind of row that can belong to one of them ----

const hizb = (classId: string, academicYearId: string) =>
  db.semesterRecitation.create({
    data: {
      studentId: student, academicYearId, classId, semester: 'FIRST', studyYear: 1, hizbNumbers: [60], result: 'PASSED',
      recitedOn: date(DAY), recordedById: admin, createdAt: new Date(), cancelledAt: new Date(),
    },
  })
const elsewhere = async () => (await klass(yearId, 2, [])).id

const ROWS: [Kind, table: string, what: string, add: (id: string) => Promise<unknown>][] = [
  ['class', 'class_memberships', 'a student who left', (id) =>
    member(student, { id, name: '', o: {}, all: [] }, [], '2030-09-01', { leftOn: '2030-09-02' })],
  ['class', 'class_memberships', 'a student who was added by mistake', async (id) => {
    const { id: membership } = await member(student, { id, name: '', o: {}, all: [] }, [], '2030-09-01', { leftOn: '2030-09-02' })
    const action = await db.studentAction.create({ data: { studentId: student, createdAt: new Date() } })
    await db.classMembership.update({ where: { id: membership }, data: { mistakeActionId: action.id } })
  }],
  ['class', 'class_subjects', 'a subject that was removed', async (classId) => {
    const from = await klass(yearId, 1, ['فقه@1'])
    const { subjectId } = await db.offering.findUniqueOrThrow({ where: { id: from.all[0] } })
    await db.classSubject.create({
      data: { classId, offeringId: from.all[0], subjectId, semester: 'FIRST', removedAt: new Date() },
    })
  }],
  ['class', 'classes', 'another class that continues in it', async (nextClassId) =>
    db.class.update({ where: { id: await elsewhere() }, data: { nextClassId } })],
  ['class', 'semester_recitations', 'a cancelled recitation', (id) => hizb(id, yearId)],
  ['subject', 'offerings', 'an offering without a class', (subjectId) =>
    db.offering.create({ data: { subjectId, academicYearId: yearId, semester: 'FIRST' } })],
  ['subject', 'questions', 'a question', (subjectId) => newQuestion({ subjectId, admin })],
  ['subject', 'question_imports', 'an import', (subjectId) =>
    db.questionImport.create({
      data: { id: randomUUID(), subjectId, fileName: 'x.docx', fileHash: 'x', count: 1, createdById: admin, createdAt: new Date() },
    })],
  ['subject', 'import_previews', 'a preview, which would go with it', (subjectId) => newPreview(subjectId)],
  ['subject', 'book_editions', 'a hidden edition of a book', (subjectId) => newEdition(subjectId, { hiddenAt: new Date() })],
  ['subject', 'book_uploads', 'an upload that is not published', (subjectId) => newUpload(subjectId)],
  ['subject', 'practice_exams', 'a practice exam', (subjectId) =>
    db.practiceExam.create({
      data: {
        id: randomUUID(), studentId: student, subjectId, day: date(DAY), dayNumber: 1, questionCount: 10, createdAt: new Date(),
      },
    })],
  ['year', 'classes', 'a class', (academicYearId) =>
    db.class.create({ data: { name: 'صف', academicYearId, studyYear: 1 } })],
  ['year', 'offerings', 'an offering without a class', async (academicYearId) =>
    db.offering.create({ data: { subjectId: (await NEW.subject()).id, academicYearId, semester: 'FIRST' } })],
  ['year', 'book_editions', 'an edition that starts in it', async (startYearId) =>
    newEdition((await NEW.subject()).id, { startYearId })],
  ['year', 'semester_recitations', 'a recitation', async (id) => hizb(await elsewhere(), id)],
]

const newPreview = (subjectId: string, tx: Prisma.TransactionClient = db) =>
  tx.importPreview.create({
    data: { subjectId, createdById: admin, fileName: 'x.docx', fileHash: 'x', items: [], createdAt: new Date() },
  })

describe('nothing is deleted while something belongs to it', () => {
  it.each(ROWS)('a %s with a row in %s: %s', async (kind, table, _what, add) => {
    const thing = await NEW[kind]()
    await add(thing.id)
    expect(await showsButton[kind](thing.id)).toBe(false)
    expect(codes(await unchanged(() => remove(kind, thing)))).toBe(STALE)
    // Whoever asks, also the owner of the tables
    await unchanged(() =>
      expect(REMOVE_RAW[kind](thing.id)).rejects.toThrow(new RegExp(`History cannot be deleted.*because ${table} has a row`))
    )
  })

  it('every foreign key to one of the three tables is tested here', async () => {
    const keys = await db.$queryRaw<{ key: string }[]>`
      SELECT format('%s %s', confrelid::regclass, conrelid::regclass) AS key FROM pg_constraint
      WHERE contype = 'f' AND confrelid IN ('classes'::regclass, 'subjects'::regclass, 'academic_years'::regclass)`
    const tables = { class: 'classes', subject: 'subjects', year: 'academic_years' }
    const tested = new Set(ROWS.map(([kind, table]) => `${tables[kind]} ${table}`))
    expect(keys.map(({ key }) => key).sort()).toEqual([...tested].sort())
  })

  it('a table of a later spec is protected without a change of the trigger, also with two columns and a cascade', async () => {
    const { id } = await NEW.subject()
    await ownerDb.$executeRaw`CREATE UNIQUE INDEX later_target ON subjects (id, name)`
    await ownerDb.$executeRaw`
      CREATE TABLE later (a uuid, b text, FOREIGN KEY (a, b) REFERENCES subjects (id, name) ON DELETE CASCADE)`
    try {
      await ownerDb.$executeRaw`INSERT INTO later SELECT id, name FROM subjects WHERE id = ${id}::uuid`
      await expect(REMOVE_RAW.subject(id)).rejects.toThrow('because later has a row')
      await ownerDb.$executeRaw`DELETE FROM later`
      await REMOVE_RAW.subject(id)
      expect(await exists.subject(id)).toBe(false)
    } finally {
      await ownerDb.$executeRaw`DROP TABLE later`
      await ownerDb.$executeRaw`DROP INDEX later_target`
    }
  })
})

describe('an old page deletes nothing', () => {
  it('after a new name of a class or subject, or other dates of a year', async () => {
    const [one, subject, academicYear] = [await NEW.class(), await NEW.subject(), await NEW.year()]
    await updateClass(today(other), { id: one.id, name: 'اسم جديد', academicYearId: yearId, studyYear: 1, confirmed: [] })
    await updateSubject(today(other), { id: subject.id, name: 'اسم جديد' })
    expect(codes(await unchanged(() => remove('class', one)))).toBe(STALE)
    expect(codes(await unchanged(() => remove('subject', subject)))).toBe(STALE)
    const shown = { ...(academicYear.shown as YearDates), semester1End: '2000-01-01' }
    expect(codes(await unchanged(() => remove('year', { ...academicYear, shown })))).toBe(STALE)
  })

  it.each(KINDS)('of a %s that is not there', async (kind) => {
    const thing = await NEW[kind]()
    expect(codes(await unchanged(() => remove(kind, { ...thing, id: randomUUID() })))).toBe(STALE)
  })
})

describe('at the same moment', () => {
  const add = (classId: string) =>
    addStudents(today(other), { classId, studentIds: [student], offeringIds: [], startedOn: DAY, confirmed: [] })

  it('a student is added and the class is deleted: one of the two is saved', async () => {
    for (let i = 0; i < 10; i++) {
      student = await user('STUDENT')
      const one = await NEW.class()
      const both = i % 2 ? [add(one.id), remove('class', one)] : [remove('class', one), add(one.id)]
      expect(tally(await Promise.all<Outcome<unknown>>(both))).toEqual({ saved: 1, [STALE]: 1 })
      expect(await db.classMembership.count({ where: { classId: one.id } })).toBe((await exists.class(one.id)) ? 1 : 0)
    }
  })

  it.each(KINDS)('two admins delete the same %s: one entry', async (kind) => {
    const thing = await NEW[kind]()
    const { data, entries } = await entriesOf(() =>
      Promise.all([admin, other].map((who) => remove(kind, thing, today(who)))))
    expect(tally(data)).toEqual({ saved: 1, [STALE]: 1 })
    expect(entries).toHaveLength(1)
  })

  it('a preview is saved without a lock: the deletion waits for it, and then deletes nothing', async () => {
    // The operation, and the trigger alone
    const alone = ({ id }: Thing) => db.$executeRaw`DELETE FROM subjects WHERE id = ${id}::uuid`.then(() => 'deleted', String)
    for (const run of [(thing: Thing) => remove('subject', thing).then(codes), alone]) {
      const thing = await NEW.subject()
      let answer: Promise<string> | undefined
      await db.$transaction(async (tx) => {
        await newPreview(thing.id, tx)
        answer = run(thing).then((text) => text)
        await waitingForLocks(1)
      })
      expect(await answer).toMatch(/^academics\.staleData$|because import_previews has a row/)
      expect(await db.importPreview.count({ where: { subjectId: thing.id } })).toBe(1)
    }
  })

  // They read the subject before the deletion ends, and save without a lock
  it.each([
    ['an upload', 'bookUpload', (subjectId: string) => startUpload(admin, { subjectId, fileName: 'book.pdf', sizeBytes: 1000 })],
    ['a preview', 'importPreview', (subjectId: string) =>
      prepareImport({ id: admin }, { subjectId, fileName: 'x.docx', file: oneQuestion }, new Date())],
  ] as const)('%s waits for the deletion, and hears that the subject does not exist', async (_name, table, start) => {
    const { id } = await NEW.subject()
    let answer: Promise<Outcome<unknown>> | undefined
    await db.$transaction(async (tx) => {
      await rows.lockSubjectToDelete(tx, id)
      await rows.deleteSubject(tx, id)
      answer = start(id)
      await waitingForLocks(1)
    })
    expect(await answer).toEqual({ success: false, error: STALE })
    const where = { subjectId: id }
    expect(await (table === 'bookUpload' ? db.bookUpload.count({ where }) : db.importPreview.count({ where }))).toBe(0)
  })
})

describe.each([
  ['class', deleteClassAction, '/admin/classes'],
  ['year', deleteAcademicYearAction, '/admin/academic-years'],
  ['subject', deleteSubjectAction, null],
] as const)('the action for a %s', (kind, action, list) => {
  let input: { id: string; shown: object }
  beforeAll(async () => {
    const { id, shown } = await NEW[kind]()
    input = { id, shown }
  })
  itIsAnAdminAction(action, () => input, [{ id: 'x' }, { shown: undefined }, { confirmed: [] }, { shown: { name: 'x' } }])

  it('deletes it, and shows the list', async () => {
    await logInAs('ADMIN')
    if (list) expect(await redirectOf(() => action(input))).toBe(list)
    else expect(codes(await action(input))).toBe('saved')
    expect(await exists[kind](input.id)).toBe(false)
  })
})
