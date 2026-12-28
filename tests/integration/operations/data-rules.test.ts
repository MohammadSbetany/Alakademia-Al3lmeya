import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { seedAll } from '../../../scripts/dev-seed/index'
import { waitingForLocks } from '../setup/locks'

// Migrations account_rules, rows_keep_their_place and rows_belong_together: what a faulty piece of code writes, with the rights of
// the site, on the data of the development seed. Everything that is refused leaves no trace, so the order of the tests does not matter

const { raw, sql } = Prisma
const HISTORY = 'History cannot be deleted or rewritten'
const WRONG_PLACE = 'This row does not belong here'

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.useFakeTimers({ now: new Date('2026-12-20T09:00:00Z'), toFake: ['Date'] })
  await seedAll(new Date())
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Does it, and takes it back */
async function tryIt(...changes: Prisma.Sql[]): Promise<number> {
  const back = new Error('take it back')
  let rows = 0
  await db.$transaction(async (tx) => {
    for (const change of changes) rows = await tx.$executeRaw(change)
    throw back
  }).catch((error) => {
    if (error !== back) throw error
  })
  return rows
}

describe('accounts', () => {
  it.each([
    ['without a name', 'users_name', sql`full_name = ''`],
    ['with a space before the name', 'users_name', sql`full_name = ' ' || full_name`],
    ['with a phone number of another country', 'users_phone', sql`phone_number = '+970599000000'`],
    ['with Arabic digits in the phone number', 'users_phone', sql`phone_number = '٠٥٩٩٠٠٠٠٠٠'`],
    ['with a whole ID number instead of its last digits', 'users_last4', sql`id_number_last4 = '123456789'`],
    ['with another role than before', HISTORY, sql`role = 'ADMIN'`],
  ])('refuses one %s', async (_name, message, change) => {
    await expect(tryIt(sql`UPDATE users SET ${change} WHERE role = 'STUDENT'`)).rejects.toThrow(message)
  })

  it('lets a form save the same role again', async () => {
    expect(await tryIt(sql`UPDATE users SET role = role, full_name = 'اسم جديد'`)).toBeGreaterThan(0)
  })
})

const ID = 'gen_random_uuid()'
const OTHER_SEMESTER = `CASE semester WHEN 'FIRST' THEN 'SECOND' ELSE 'FIRST' END::"Semester"`
/** Every column that says whose row it is, with another value for it */
const PLACES: Record<string, Record<string, string>> = {
  offerings: { id: ID, subject_id: ID, semester: OTHER_SEMESTER },
  class_subjects: { id: ID, class_id: ID, offering_id: ID, subject_id: ID, semester: OTHER_SEMESTER },
  teacher_assignments: { id: ID, offering_id: ID, teacher_id: ID, started_by_id: ID },
  class_memberships: { id: ID, student_id: ID, class_id: ID },
  enrollments: { id: ID, student_id: ID, offering_id: ID, transferred_from_id: ID },
  year3_recitations: { id: ID, student_id: ID, recorded_by_id: ID, created_at: 'now()' },
  questions: { id: ID, subject_id: ID, import_id: ID, import_number: '99' },
  exams: { id: ID, offering_id: ID },
  exam_questions: { id: ID, exam_id: ID, question_id: ID },
  exam_makeups: { id: ID, exam_id: ID, student_id: ID, created_by_id: ID },
  makeup_requests: { id: ID, exam_id: ID, student_id: ID, reason: `'سبب آخر'` },
  book_editions: { id: ID, subject_id: ID },
  lectures: { id: ID, offering_id: ID },
  attendance: { lecture_id: ID, student_id: ID },
}

describe('whose row it is', () => {
  const columns = Object.entries(PLACES).flatMap(([table, values]) => Object.entries(values).map(([column, value]) => [table, column, value]))

  it.each(columns)('never changes: %s.%s', async (table, column, value) => {
    const one = sql`WHERE ctid = (SELECT ctid FROM ${raw(table)} LIMIT 1)`
    await expect(tryIt(sql`UPDATE ${raw(table)} SET ${raw(column)} = ${raw(value)} ${one}`)).rejects.toThrow(HISTORY)
    expect(await tryIt(sql`UPDATE ${raw(table)} SET ${raw(column)} = ${raw(column)} ${one}`)).toBe(1)
  })

  it('has all columns of the triggers above', async () => {
    const rows = await db.$queryRaw<{ line: string }[]>`
      SELECT tgrelid::regclass || '.' || attname AS line FROM pg_trigger
      JOIN pg_attribute ON attrelid = tgrelid AND attnum = ANY(tgattr) WHERE tgname = 'refuse_new_place'`
    expect(rows.map(({ line }) => line).sort()).toEqual(columns.map(([table, column]) => `${table}.${column}`).sort())
  })
})

describe('what was taken back', () => {
  it.each([
    ['a year 3 recitation', sql`UPDATE year3_recitations SET cancelled_at = now()`, sql`UPDATE year3_recitations SET cancelled_at = NULL`],
    ['its result', sql`UPDATE year3_recitations SET cancelled_at = now()`, sql`UPDATE year3_recitations SET result = 'PASSED'`],
    ['a makeup exam', sql`UPDATE exam_makeups SET withdrawn_at = now()`, sql`UPDATE exam_makeups SET withdrawn_at = NULL`],
    ['its dates', sql`UPDATE exam_makeups SET withdrawn_at = now()`, sql`UPDATE exam_makeups SET ends_at = ends_at + interval '1 day'`],
  ])('stays so: %s', async (_name, first, second) => {
    expect(await tryIt(first)).toBe(1)
    await expect(tryIt(first, second)).rejects.toThrow(HISTORY)
  })
})

/** Copies one row with other values. `values`: pairs of a column and its value, that can use the row `t` */
const copy = (table: string, values: Prisma.Sql, where = sql`true`) => sql`
  INSERT INTO ${raw(table)} SELECT (jsonb_populate_record(t, jsonb_build_object(${values}))).* FROM ${raw(table)} t WHERE ${where} LIMIT 1`

const NEW = randomUUID()
const NEW_ID = sql`'id', ${NEW}::uuid`
const teacher = sql`(SELECT id FROM users WHERE role = 'TEACHER' LIMIT 1)`
const foreignEnrollment = sql`(SELECT id FROM enrollments e WHERE e.student_id <> t.student_id LIMIT 1)`
// So that it is not a second open one in the same subject
const ENDED = sql`'ended_on', t.started_on, 'end_kind', 'LEFT', 'end_action_id', t.start_action_id`

/** A student who takes the subject of the questions before an exam, and has no attempt yet */
const free = (column: string) => sql`(
  SELECT ${raw(column)} FROM enrollments e JOIN exams x ON x.offering_id = e.offering_id
  WHERE x.id = t.exam_id AND NOT EXISTS (SELECT 1 FROM exam_attempts a WHERE a.exam_id = x.id AND a.student_id = e.student_id)
  ORDER BY e.id LIMIT 1)`
const newAttempt = copy('exam_attempts', sql`${NEW_ID}, 'student_id', ${free('e.student_id')}, 'enrollment_id', ${free('e.id')}, 'makeup_id', NULL`,
  sql`t.exam_id = (SELECT exam_id FROM exam_intro_questions LIMIT 1)`)
const introAnswer = (values: Prisma.Sql, where: Prisma.Sql) => copy('exam_intro_answers', sql`'attempt_id', ${NEW}::uuid, ${values}`, where)

const freeQuestion = (isSame: string) => sql`(
  SELECT q.id FROM questions q JOIN practice_exams p ON p.id = t.practice_exam_id WHERE q.subject_id ${raw(isSame)} p.subject_id
    AND NOT EXISTS (SELECT 1 FROM practice_questions x WHERE x.practice_exam_id = p.id AND x.question_id = q.id) LIMIT 1)`

describe('two rows that a third one connects', () => {
  it('may be connected when they belong together', async () => {
    expect(await tryIt(newAttempt)).toBe(1)
    expect(await tryIt(newAttempt, introAnswer(sql`'text', 'نص'`, sql`t.text IS NOT NULL`))).toBe(1)
    expect(await tryIt(newAttempt, introAnswer(sql`'boxes', ARRAY[0]`, sql`t.text IS NULL`))).toBe(1)
    expect(await tryIt(copy('practice_questions', sql`'place', 30, 'version', 1, 'option_key', NULL, 'question_id', ${freeQuestion('=')}`,
      sql`EXISTS (SELECT 1 FROM practice_exams p WHERE p.id = t.practice_exam_id AND p.submitted_at IS NULL)`))).toBe(1)
  })

  it.each<[string, Prisma.Sql[]]>([
    ['a teacher in a class', [copy('class_memberships', sql`${NEW_ID}, 'student_id', ${teacher}`)]],
    ['a student who teaches', [copy('teacher_assignments', sql`${NEW_ID}, 'teacher_id', (SELECT id FROM users WHERE role = 'STUDENT' LIMIT 1)`)]],
    ['a transfer from the subject of another student', [
      copy('enrollments', sql`${NEW_ID}, ${ENDED}, 'transferred_from_id', ${foreignEnrollment}`)]],
    ['a transfer from another subject', [copy('enrollments', sql`${NEW_ID}, ${ENDED}, 'transferred_from_id', (
      SELECT e.id FROM enrollments e JOIN offerings a ON a.id = e.offering_id JOIN offerings b ON b.id = t.offering_id
      WHERE e.student_id = t.student_id AND a.subject_id <> b.subject_id LIMIT 1)`,
      sql`(SELECT count(*) FROM enrollments e WHERE e.student_id = t.student_id) > 2`)]],
    ['attendance in a lecture of another subject', [copy('attendance', sql`'lecture_id', (
      SELECT l.id FROM lectures l JOIN enrollments e ON e.id = t.enrollment_id WHERE l.offering_id <> e.offering_id
        AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.lecture_id = l.id AND a.student_id = t.student_id) LIMIT 1)`)]],
    ['attendance that moves to the subject of another student', [sql`UPDATE attendance t SET enrollment_id = ${foreignEnrollment}`]],
    ['a question of another subject in an exam', [copy('exam_questions', sql`${NEW_ID}, 'version', 1, 'question_id', (
      SELECT q.id FROM questions q JOIN questions mine ON mine.id = t.question_id WHERE q.subject_id <> mine.subject_id LIMIT 1)`)]],
    ['an attempt with the enrollment of another student', [
      copy('exam_attempts', sql`${NEW_ID}, 'makeup_id', NULL, 'student_id', ${free('e.student_id')}`,
        sql`t.exam_id = (SELECT exam_id FROM exam_intro_questions LIMIT 1)`)]],
    ['an attempt in an exam of another subject', [copy('exam_attempts', sql`${NEW_ID}, 'makeup_id', NULL, 'exam_id', (
      SELECT x.id FROM exams x JOIN enrollments e ON e.id = t.enrollment_id WHERE x.offering_id <> e.offering_id
        AND NOT EXISTS (SELECT 1 FROM exam_attempts a WHERE a.exam_id = x.id AND a.student_id = t.student_id) LIMIT 1)`)]],
    ['a request that takes the makeup exam of another student', [
      copy('exam_makeups', NEW_ID),
      sql`UPDATE makeup_requests t SET decision = 'ACCEPTED', decided_at = now(), decided_by_id = ${teacher}, note = NULL, makeup_id = ${NEW}::uuid
        WHERE makeup_id IS NULL AND NOT EXISTS (SELECT 1 FROM exam_makeups m WHERE m.exam_id = t.exam_id AND m.student_id = t.student_id)`]],
    ['an answer to a question before another exam', [copy('exam_intro_answers', sql`'attempt_id', (
      SELECT a.id FROM exam_attempts a JOIN exam_intro_questions q ON q.id = t.intro_question_id WHERE a.exam_id <> q.exam_id LIMIT 1)`)]],
    ['a text for boxes', [newAttempt, introAnswer(sql`'text', 'نص', 'boxes', ARRAY[]::int[]`, sql`t.text IS NULL`)]],
    ['boxes for an open question', [newAttempt, introAnswer(sql`'text', NULL, 'boxes', ARRAY[0]`, sql`t.text IS NOT NULL`)]],
    ['a box that the question does not have', [newAttempt, introAnswer(sql`'boxes', ARRAY[9]`, sql`t.text IS NULL`)]],
    ['a question of another subject in a practice exam', [
      copy('practice_questions', sql`'place', 30, 'version', 1, 'question_id', ${freeQuestion('<>')}`)]],
    ['one more question after the submission', [copy('practice_questions', sql`'place', 30, 'version', 1, 'question_id', ${freeQuestion('=')}`,
      sql`EXISTS (SELECT 1 FROM practice_exams p WHERE p.id = t.practice_exam_id AND p.submitted_at IS NOT NULL)`)]],
  ])('refuses %s', async (_name, changes) => {
    await expect(tryIt(...changes)).rejects.toThrow(WRONG_PLACE)
  })

  // The only one that reads something that can change
  it('refuses one more question also when the submission is not saved yet', async () => {
    const exam = await db.practiceExam.findFirstOrThrow({ where: { submittedAt: null, replacedAt: null } })
    const more = () => tryIt(copy('practice_questions', sql`'place', 30, 'version', 1, 'question_id', ${freeQuestion('=')}`,
      sql`t.practice_exam_id = ${exam.id}::uuid`)).catch(String)
    expect(await more()).toBe(1)
    let answer: Promise<unknown> | undefined
    await db.$transaction(async (tx) => {
      await tx.practiceExam.update({ where: { id: exam.id }, data: { submittedAt: new Date(exam.createdAt.getTime() + 60_000), score: 0 } })
      answer = more()
      await waitingForLocks(1)
    })
    expect(await answer).toContain(WRONG_PLACE)
  })
})
