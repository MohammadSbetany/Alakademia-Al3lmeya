import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { questionKeys } from '@/lib/question-bank'
import { ownerDb } from '../setup/owner-db'
import { content, newExam, newMakeup, newQuestion, newRequest, newVersion, published, putIn, school, T, type School } from './world'

const TABLES = [
  'answer_keys', 'exam_intro_questions', 'exam_makeups', 'exam_questions', 'exams', 'import_previews', 'makeup_requests',
  'question_imports', 'question_versions', 'questions',
]
const now = T('11-01T08:00')

let s: School
let first: string
let other: string
let row: string
let demo: string
let makeup: string
let request: string
let intro: string
let importId: string

// One row at least in each of the 10 tables
beforeAll(async () => {
  s = await school(2)
  ;[first] = await published(s, 2)
  row = (await db.examQuestion.findFirstOrThrow({ where: { questionId: first } })).id
  other = await newQuestion(s)
  demo = await newExam(s.offeringId, { name: 'تجريبي' })
  makeup = await newMakeup(s, s.students[0], T('11-20T09:00'), T('11-20T12:00'))
  request = await newRequest(s, s.students[1])
  intro = (await newIntro()).id
  const file = { subjectId: s.subjectId, fileName: 'x.docx', fileHash: 'x', createdById: s.admin, createdAt: now }
  importId = randomUUID()
  await db.questionImport.create({ data: { ...file, id: importId, count: 1 } })
  await db.importPreview.create({ data: { ...file, items: [] } })
})

const newIntro = (data: Partial<Prisma.ExamIntroQuestionUncheckedCreateInput> = {}) =>
  db.examIntroQuestion.create({
    data: {
      examId: s.midterm, seriesId: randomUUID(), position: 1, type: 'OPEN', text: 'سؤال', boxes: [], required: true,
      createdAt: now, ...data,
    },
  })
const exam = (data: Prisma.ExamUncheckedUpdateInput, id = s.midterm) => db.exam.update({ where: { id }, data })
const points = (value: string) => db.examQuestion.update({ where: { id: row }, data: { points: value } })
const decide = (data: Prisma.MakeupRequestUncheckedUpdateInput) => db.makeupRequest.update({ where: { id: request }, data })
// The reason of a request, and the import of a question, never change, so these are new rows
const ask = (reason: string) => db.makeupRequest.create({ data: { examId: s.final, studentId: s.students[1], reason, createdAt: now } })
const question = (data: { importId?: string; importNumber?: number }) =>
  db.question.create({ data: { id: randomUUID(), subjectId: s.subjectId, version: 1, addedById: s.admin, createdAt: now, ...questionKeys(content()), ...data } })
const version = (data: Partial<Prisma.QuestionVersionUncheckedCreateInput>) =>
  db.questionVersion.create({
    data: {
      questionId: other, number: 50, text: 'x', options: ['1', '2', '3', '4'], optionKeys: [1, 2, 3, 4], exactKey: 'x',
      similarKey: 'x', savedById: s.admin, createdAt: now, ...data,
    },
  })

describe('the rules in the PostgreSQL catalog', () => {
  const read = async (query: Promise<{ line: string }[]>) => (await query).map(({ line }) => line)

  it('has exactly the designed checks', async () => {
    expect(await read(db.$queryRaw`
      SELECT conname::text AS "line" FROM pg_constraint
      WHERE contype IN ('c', 'x') AND conrelid::regclass::text = ANY(${TABLES}) ORDER BY conname::text COLLATE "C"`)).toEqual([
      'answer_keys_correct', 'exam_intro_questions_boxes', 'exam_intro_questions_text', 'exam_makeups_dates',
      'exam_questions_points', 'exams_dates', 'exams_duration', 'exams_name_by_type', 'exams_percentage',
      'exams_published_complete', 'makeup_requests_decision', 'makeup_requests_reason', 'question_versions_keys',
      'question_versions_number', 'question_versions_options', 'question_versions_text', 'questions_import',
    ])
  })

  it('has the partial indexes for the release and the lists', async () => {
    expect(await read(db.$queryRaw`
      SELECT format('%s: %s', i.indexrelid::regclass, pg_get_expr(i.indpred, i.indrelid)) AS "line"
      FROM pg_index i WHERE i.indpred IS NOT NULL AND NOT i.indisunique AND i.indrelid::regclass::text = ANY(${TABLES})
      ORDER BY 1`)).toEqual(['exam_makeups_valid: (withdrawn_at IS NULL)', 'makeup_requests_undecided: (decision IS NULL)'])
  })

  it('searches bytes, and checks the current version at the end of the transaction', async () => {
    expect(await read(db.$queryRaw`
      SELECT c.collname::text AS "line" FROM pg_attribute a JOIN pg_collation c ON c.oid = a.attcollation
      WHERE a.attrelid = 'questions'::regclass AND a.attname = 'search_text'`)).toEqual(['C'])
    expect(await read(db.$queryRaw`
      SELECT conname::text AS "line" FROM pg_constraint
      WHERE conrelid = 'questions'::regclass AND condeferred`)).toEqual(['questions_id_version_fkey'])
  })

  it('protects a question before the exam only against another content', async () => {
    expect(await read(db.$queryRaw`
      SELECT tgname::text AS "line" FROM pg_trigger
      WHERE tgrelid IN ('exam_intro_questions'::regclass, 'import_previews'::regclass) AND NOT tgisinternal AND tgenabled = 'O'`)).toEqual(['refuse_new_content'])
  })
})

describe('duplicates', () => {
  it.each<[string, () => Promise<unknown>]>([
    ['a second midterm', () => newExam(s.offeringId, { type: 'MIDTERM' })],
    ['a second final', () => newExam(s.offeringId, { type: 'FINAL' })],
    ['two exams with one name', () => newExam(s.offeringId, { type: 'ADDITIONAL', percentage: 5, name: 'تجريبي' })],
    ['a question twice in an exam', () => putIn(s.midterm, first)],
    ['the same question twice in a bank', async () => {
      const { exactKey } = await db.question.findUniqueOrThrow({ where: { id: first } })
      await db.question.update({ where: { id: other }, data: { exactKey } })
    }],
    ['a second request of a student', () => newRequest(s, s.students[1])],
    ['two current rows of a question before the exam', async () => {
      const { seriesId } = await db.examIntroQuestion.findUniqueOrThrow({ where: { id: intro } })
      await newIntro({ seriesId })
    }],
  ])('refuses %s', async (_case, create) => {
    await expect(create()).rejects.toMatchObject({ code: 'P2002' })
  })

  it('accepts the name of a cancelled exam, the same name in another offering, and the same question in another bank', async () => {
    const another = await school(0)
    await newExam(another.offeringId, { name: 'تجريبي' })
    const same = content('نفس السؤال')
    await newQuestion(s, same)
    await newQuestion(another, same)
    const old = await newExam(s.offeringId, { name: 'ملغى', cancelledAt: now })
    await newExam(s.offeringId, { name: 'ملغى' })
    await expect(exam({ cancelledAt: null }, old)).rejects.toMatchObject({ code: 'P2002' })
  })
})

describe('values', () => {
  it.each<[string, string, () => Promise<unknown>]>([
    ['a version without a text', 'question_versions_text', () => version({ text: '' })],
    ['a text of 2,001 characters', 'question_versions_text', () => version({ text: 'ا'.repeat(2001) })],
    ['three options', 'question_versions_options', () => version({ options: ['1', '2', '3'] })],
    ['five options', 'question_versions_options', () => version({ options: ['1', '2', '3', '4', '5'] })],
    ['an empty option', 'question_versions_options', () => version({ options: ['1', '2', '', '4'] })],
    ['an option of 501 characters', 'question_versions_options', () => version({ options: ['1', '2', '3', 'ا'.repeat(501)] })],
    ['a key twice', 'question_versions_keys', () => version({ optionKeys: [1, 2, 3, 3] })],
    ['a key 5', 'question_versions_keys', () => version({ optionKeys: [1, 2, 3, 5] })],
    ['five keys', 'question_versions_keys', () => version({ optionKeys: [1, 2, 3, 4, 4] })],
    ['version 0', 'question_versions_number', () => version({ number: 0 })],
    ['the correct answer 0', 'answer_keys_correct', () => version({ answerKey: { create: { correctKey: 0, difficulty: 'EASY' } } } as never)],
    ['the correct answer 5', 'answer_keys_correct', () => version({ answerKey: { create: { correctKey: 5, difficulty: 'EASY' } } } as never)],
    ['an import without the place in the file', 'questions_import', () => question({ importId })],
    ['a place in the file without an import', 'questions_import', () => question({ importNumber: 1 })],
    ['a midterm with a name', 'exams_name_by_type', () => exam({ name: 'x' })],
    ['a demo exam without a name', 'exams_name_by_type', () => exam({ name: null }, demo)],
    ['an empty name', 'exams_name_by_type', () => exam({ name: '' }, demo)],
    ['a name with a space at the end', 'exams_name_by_type', () => exam({ name: 'x ' }, demo)],
    ['a demo exam with a percentage', 'exams_percentage', () => exam({ percentage: 1 }, demo)],
    ['a percentage above 100', 'exams_percentage', () => exam({ percentage: '100.01' })],
    ['a percentage below 0', 'exams_percentage', () => exam({ percentage: -1 })],
    ['an end at the start', 'exams_dates', () => exam({ startsAt: now, endsAt: now }, demo)],
    ['0 minutes', 'exams_duration', () => exam({ durationMinutes: 0 })],
    ['601 minutes', 'exams_duration', () => exam({ durationMinutes: 601, endsAt: T('11-20T12:00') })],
    ['a duration longer than the exam', 'exams_duration', () => exam({ durationMinutes: 181 })],
    ['a published exam without a start', 'exams_published_complete', () => exam({ startsAt: null })],
    ['a published exam without an end', 'exams_published_complete', () => exam({ endsAt: null })],
    ['a published exam without a duration', 'exams_published_complete', () => exam({ durationMinutes: null })],
    ['0 points', 'exam_questions_points', () => points('0')],
    ['points above 100', 'exam_questions_points', () => points('100.01')],
    ['a makeup exam that ends at its start', 'exam_makeups_dates', () => newMakeup(s, s.students[1], now, now)],
    ['a request without a reason', 'makeup_requests_reason', () => ask('')],
    ['a reason of 501 characters', 'makeup_requests_reason', () => ask('ا'.repeat(501))],
    ['a note of 501 characters', 'makeup_requests_reason', () => decide({ note: 'ا'.repeat(501), decision: 'REJECTED', decidedAt: now, decidedById: s.admin })],
    ['a decision without a person', 'makeup_requests_decision', () => decide({ decision: 'REJECTED', decidedAt: now })],
    ['a person without a decision', 'makeup_requests_decision', () => decide({ decidedById: s.admin })],
    ['an accepted request without a makeup exam', 'makeup_requests_decision', () => decide({ decision: 'ACCEPTED', decidedAt: now, decidedById: s.admin })],
    ['a rejected request with a makeup exam', 'makeup_requests_decision', () => decide({ decision: 'REJECTED', decidedAt: now, decidedById: s.admin, makeupId: makeup })],
    ['a note without a rejection', 'makeup_requests_decision', () => decide({ note: 'x' })],
    ['a question before the exam without a text', 'exam_intro_questions_text', () => newIntro({ text: '' })],
    ['one of 2,001 characters', 'exam_intro_questions_text', () => newIntro({ text: 'ا'.repeat(2001) })],
    ['an open question with a box', 'exam_intro_questions_boxes', () => newIntro({ boxes: ['x'] })],
    ['boxes without a box', 'exam_intro_questions_boxes', () => newIntro({ type: 'CHECKBOXES' })],
    ['an empty box', 'exam_intro_questions_boxes', () => newIntro({ type: 'CHECKBOXES', boxes: ['x', ''] })],
    ['11 boxes', 'exam_intro_questions_boxes', () => newIntro({ type: 'CHECKBOXES', boxes: Array(11).fill('x') })],
  ])('refuses %s', async (_case, constraint, run) => {
    await expect(run()).rejects.toThrow(constraint)
  })

  it('accepts the largest values', async () => {
    const id = await newQuestion(s, content('ا'.repeat(2000), { options: ['1', '2', '3', '4'].map((c) => c.repeat(500)) }))
    await putIn(s.midterm, id, { points: '100' })
    await putIn(demo, id, { points: '0.01' })
    await exam({ startsAt: T('11-10T00:00'), endsAt: T('11-10T10:00'), durationMinutes: 600 }, demo)
    await newIntro({ type: 'CHECKBOXES', boxes: Array(10).fill('x') })
  })

  it('refuses NULL in place of a list, which a check would accept', async () => {
    await expect(db.$executeRaw`
      INSERT INTO exam_intro_questions (id, series_id, exam_id, position, type, text, boxes, required, created_at)
      VALUES (gen_random_uuid(), gen_random_uuid(), ${s.midterm}::uuid, 1, 'CHECKBOXES', 'x', NULL, true, now())`).rejects.toThrow('not-null')
    for (const list of ['options', 'option_keys']) {
      const [options, keys] = [list === 'options' ? null : ['1', '2', '3', '4'], list === 'option_keys' ? null : [1, 2, 3, 4]]
      await expect(db.$executeRaw`
        INSERT INTO question_versions (question_id, number, text, options, option_keys, exact_key, similar_key, saved_by_id, created_at)
        VALUES (${other}::uuid, 60, 'x', ${options}::text[], ${keys}::smallint[], 'x', 'x', ${s.admin}::uuid, now())`).rejects.toThrow('not-null')
    }
  })

  it('refuses a version that does not exist, in the bank and in an exam', async () => {
    await expect(db.question.update({ where: { id: other }, data: { version: 77 } })).rejects.toThrow('questions_id_version_fkey')
    await expect(db.examQuestion.update({ where: { id: row }, data: { version: 77 } })).rejects.toMatchObject({ code: 'P2003' })
    // The version of another question
    const second = await newVersion(s, other, content())
    await expect(db.examQuestion.update({ where: { id: row }, data: { version: second } })).rejects.toMatchObject({ code: 'P2003' })
  })
})

describe('history', () => {
  const REFUSED = 'History cannot be deleted or rewritten'

  // Written out, because raw SQL may never contain a variable name
  it.each<[string, () => Promise<number>, () => Promise<unknown>, () => Promise<unknown>]>([
    ['questions', () => db.question.count(), () => ownerDb.question.deleteMany(), () => ownerDb.$executeRaw`TRUNCATE questions CASCADE`],
    ['question_versions', () => db.questionVersion.count(), () => ownerDb.questionVersion.deleteMany(), () => ownerDb.$executeRaw`TRUNCATE question_versions CASCADE`],
    ['answer_keys', () => db.answerKey.count(), () => ownerDb.answerKey.deleteMany(), () => ownerDb.$executeRaw`TRUNCATE answer_keys CASCADE`],
    ['question_imports', () => db.questionImport.count(), () => ownerDb.questionImport.deleteMany(), () => ownerDb.$executeRaw`TRUNCATE question_imports CASCADE`],
    ['exams', () => db.exam.count(), () => ownerDb.exam.deleteMany(), () => ownerDb.$executeRaw`TRUNCATE exams CASCADE`],
    ['exam_questions', () => db.examQuestion.count(), () => ownerDb.examQuestion.deleteMany(), () => ownerDb.$executeRaw`TRUNCATE exam_questions CASCADE`],
    ['exam_makeups', () => db.examMakeup.count(), () => ownerDb.examMakeup.deleteMany(), () => ownerDb.$executeRaw`TRUNCATE exam_makeups CASCADE`],
    ['makeup_requests', () => db.makeupRequest.count(), () => ownerDb.makeupRequest.deleteMany(), () => ownerDb.$executeRaw`TRUNCATE makeup_requests CASCADE`],
  ])('refuses DELETE and TRUNCATE on %s', async (_table, count, remove, truncate) => {
    const before = await count()
    expect(before).toBeGreaterThan(0)
    await expect(remove()).rejects.toThrow(`${REFUSED}: DELETE on`)
    await expect(truncate()).rejects.toThrow(`${REFUSED}: TRUNCATE on`)
    expect(await count()).toBe(before)
  })

  it.each<[string, () => Promise<unknown>]>([
    ['question_versions', () => ownerDb.questionVersion.updateMany({ data: { text: 'x' } })],
    ['answer_keys', () => ownerDb.answerKey.updateMany({ data: { correctKey: 1 } })],
    ['question_imports', () => ownerDb.questionImport.updateMany({ data: { count: 2 } })],
  ])('refuses UPDATE on %s', async (table, update) => {
    await expect(update()).rejects.toThrow(`${REFUSED}: UPDATE on ${table}`)
  })

  it('refuses another content of a question before the exam, and allows a new place, its end and deleting it', async () => {
    const id = (await newIntro()).id
    const change = (data: Prisma.ExamIntroQuestionUncheckedUpdateInput) => db.examIntroQuestion.update({ where: { id }, data })
    const contents: Prisma.ExamIntroQuestionUncheckedUpdateInput[] = [
      { text: 'x' }, { type: 'CHECKBOXES' }, { boxes: ['x'] }, { required: false }, { seriesId: randomUUID() }, { examId: s.final },
    ]
    for (const data of contents) await expect(change(data)).rejects.toThrow(`${REFUSED}: UPDATE on exam_intro_questions`)
    await change({ position: 7, retiredAt: now })
    await db.examIntroQuestion.delete({ where: { id } })
  })

  it('allows deleting a preview of an import', async () => {
    expect((await db.importPreview.deleteMany()).count).toBe(1)
  })
})
