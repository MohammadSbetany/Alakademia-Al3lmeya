import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Prisma } from '@/generated/prisma/client'
import { deleteAcademicYear, deleteClass, deleteSubject } from '@/lib/academics'
import { createAccount } from '@/lib/accounts'
import { db } from '@/lib/db'
import { DATA_RULES, findBroken, findMissingRules, type BrokenRows } from '@/lib/db/queries/data-rules'
import { DATABASE_RULES } from '@/lib/db/queries/database-rules'
import { checkData } from '@/lib/operations/check-data'
import { seedAll } from '../../../scripts/dev-seed/index'
import { at } from '../academics/world'
import { ownerDb } from '../setup/owner-db'
import { runScript } from '../setup/run-script'

type Tx = Prisma.TransactionClient
const sql = Prisma.sql

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.useFakeTimers({ now: new Date('2026-12-20T09:00:00Z'), toFake: ['Date'] })
  await seedAll(new Date())
  vi.useRealTimers()
  vi.restoreAllMocks()
})
afterAll(() => vi.useRealTimers())

/** One change by hand that breaks the rule with this name. It is about the data of the development seed */
const BREAKS: Record<string, Prisma.Sql> = {
  // ---- Accounts ----
  'At least one active admin exists': sql`UPDATE users SET deactivated_at = now() WHERE role = 'ADMIN'`,
  'Every account has a readable value of its ID number': sql`UPDATE users SET id_number_hmac = 'x' WHERE role = 'ADMIN'`,
  'Every account was made by the site and has the role that it got then': sql`UPDATE users SET role = 'ADMIN' WHERE role = 'TEACHER'`,
  'No deactivated account is logged in': sql`
    WITH u AS (UPDATE users SET deactivated_at = now() WHERE role = 'ADMIN' RETURNING id)
    INSERT INTO sessions (id, user_id, token_hash, expires_at) SELECT gen_random_uuid(), id, 'x', now() FROM u`,
  'Only students are in classes, take exams and recite': sql`UPDATE users SET role = 'TEACHER' WHERE role = 'STUDENT'`,
  'Only teachers teach': sql`UPDATE users SET role = 'STUDENT' WHERE role = 'TEACHER'`,
  'Only admins changed classes and released grades': sql`
    UPDATE grade_releases SET released_by_id = (SELECT id FROM users WHERE role = 'TEACHER' LIMIT 1)`,
  'No student saved questions, exams, grades, attendance or recitations': sql`
    UPDATE entered_grades SET saved_by_id = (SELECT id FROM users WHERE role = 'STUDENT' LIMIT 1)`,

  // ---- Classes and students ----
  'A class and its subjects are in the same academic year': sql`
    UPDATE classes c SET name = c.id::text, academic_year_id = (SELECT id FROM academic_years y WHERE y.id <> c.academic_year_id LIMIT 1)
    WHERE id IN (SELECT class_id FROM class_subjects WHERE removed_at IS NULL)`,
  'Every subject of a semester has a class, a midterm and a final': sql`UPDATE exams SET type = 'ADDITIONAL', name = 'x' WHERE type = 'FINAL'`,
  'A student is only in subjects of the own class': sql`DELETE FROM class_subjects`,
  'Nobody is in a subject of a class that was added by mistake': sql`UPDATE class_memberships SET mistake_action_id = start_action_id`,
  'Nobody is in a class for single subjects without a subject': sql`
    UPDATE enrollments SET ended_on = started_on, end_kind = 'LEFT', end_action_id = start_action_id
    WHERE membership_id IN (SELECT id FROM class_memberships WHERE kind = 'SUBJECT_ONLY')`,
  'The class of every subject is the one of its last move': sql`
    UPDATE enrollments e SET membership_id = v.from_membership_id FROM enrollment_moves v WHERE v.enrollment_id = e.id`,
  'A move is between two classes of the same student': sql`
    UPDATE enrollment_moves v SET from_membership_id = (
      SELECT m.id FROM class_memberships m JOIN enrollments e ON e.id = v.enrollment_id WHERE m.student_id <> e.student_id LIMIT 1)`,
  'A transfer continues the same subject in the same semester': sql`
    UPDATE enrollments e SET transferred_from_id = (SELECT x.id FROM enrollments x WHERE x.student_id <> e.student_id LIMIT 1)`,
  'A subject counts for the study year of its class, unless something else was saved': sql`
    UPDATE enrollments SET counted_study_year = 5 - counted_study_year WHERE counted_year_source = 'CLASS'`,
  'Every step of a student is a step of this student': sql`
    UPDATE enrollments e SET start_action_id = (SELECT a.id FROM student_actions a WHERE a.student_id <> e.student_id LIMIT 1)`,
  'A recitation is cancelled exactly when its history says so': sql`UPDATE year3_recitations SET cancelled_at = now()`,

  // ---- Attendance ----
  'Attendance is of a student of the lecture, with the class of that day': sql`
    UPDATE attendance a SET enrollment_id = (SELECT e.id FROM enrollments e WHERE e.student_id <> a.student_id LIMIT 1)`,
  'Attendance is what its history says': sql`UPDATE attendance SET status = NULL`,
  'Every saved attendance is in the audit log': sql`
    INSERT INTO attendance_values (id, lecture_id, student_id, status, saved_by_id, saved_at)
    SELECT gen_random_uuid(), lecture_id, student_id, status, saved_by_id, now() FROM attendance_values`,

  // ---- Questions and exams ----
  'Every version of a question has its right answer': sql`DELETE FROM answer_keys`,
  'The question bank shows a version of its own, never one that is only for an exam': sql`UPDATE questions SET exact_key = id::text`,
  'A version for one exam is in no other exam and in no practice exam': sql`
    UPDATE question_versions v SET only_for_exam_id = (
      SELECT e.id FROM exams e WHERE NOT EXISTS (SELECT 1 FROM exam_questions x WHERE x.exam_id = e.id) LIMIT 1)`,
  'Every import has all its questions, in its subject': sql`UPDATE question_imports SET count = count + 1`,
  'The questions of an exam are of its subject': sql`
    UPDATE questions q SET exact_key = id::text, subject_id = (SELECT s.id FROM subjects s WHERE s.id <> q.subject_id LIMIT 1)`,
  'A published exam has questions, and a draft has no students and no results': sql`UPDATE exams SET published_at = NULL`,

  // ---- Taking exams ----
  'An attempt is of a student who takes the subject of the exam': sql`
    UPDATE exam_attempts a SET enrollment_id = (SELECT e.id FROM enrollments e WHERE e.student_id <> a.student_id LIMIT 1)`,
  'No student has two attempts in one exam at the same time': sql`
    WITH a AS (SELECT * FROM exam_attempts WHERE makeup_id IS NULL AND ends_at > started_at LIMIT 1), m AS (
      INSERT INTO exam_makeups (id, exam_id, student_id, starts_at, ends_at, created_by_id, created_at, updated_at)
      SELECT gen_random_uuid(), exam_id, student_id, started_at, ends_at, student_id, started_at, started_at FROM a RETURNING id
    )
    INSERT INTO exam_attempts (id, exam_id, student_id, makeup_id, enrollment_id, started_at, ends_at, ends_set_at, question_order)
    SELECT gen_random_uuid(), a.exam_id, a.student_id, m.id, a.enrollment_id, a.started_at, a.ends_at, a.ends_set_at, a.question_order FROM a, m`,
  'Every attempt is in the audit log': sql`DELETE FROM audit_logs WHERE action = 'exam_attempt_started'`,
  'The questions of an attempt are of its exam': sql`UPDATE exam_attempts SET question_order = question_order || gen_random_uuid()`,
  'No answer was saved outside of the time of the attempt': sql`UPDATE exam_answers SET saved_at = saved_at + interval '1 day'`,
  'No answer is to a question that left the exam before its start': sql`UPDATE exam_questions SET state = 'DROPPED'`,
  'An answer before the exam is to a question of this exam, and fits it': sql`
    UPDATE exam_intro_questions q SET exam_id = (SELECT e.id FROM exams e WHERE e.id <> q.exam_id LIMIT 1)`,
  'An accepted request has a makeup exam of the same student and exam': sql`
    UPDATE makeup_requests r SET student_id = (SELECT u.id FROM users u WHERE u.id <> r.student_id LIMIT 1) WHERE makeup_id IS NOT NULL`,
  'Nobody goes on in a makeup exam that was withdrawn': sql`UPDATE exam_makeups SET withdrawn_at = created_at`,

  // ---- Practice exams ----
  'A practice exam has all its questions, from its subject': sql`DELETE FROM practice_questions WHERE place = 1`,
  'The score of a practice exam is the number of right answers': sql`
    UPDATE practice_exams SET score = CASE score WHEN 0 THEN 1 ELSE 0 END WHERE submitted_at IS NOT NULL`,
  'A report from an exam is about a question of this exam, by a student who took it': sql`
    INSERT INTO question_reports (id, student_id, question_id, version, exam_id, day, text, created_at)
    SELECT gen_random_uuid(), u.id, q.question_id, q.version, q.exam_id, current_date, 'x', now() FROM exam_questions q
    JOIN users u ON u.role = 'STUDENT' AND NOT EXISTS (SELECT 1 FROM exam_attempts a WHERE a.exam_id = q.exam_id AND a.student_id = u.id) LIMIT 1`,

  // ---- Grades ----
  'The history of every grade has no gap': sql`UPDATE entered_grades SET number = number + 1`,
  'A practice exam of a teacher (0%) has no grades': sql`UPDATE exams SET type = 'DEMO', percentage = 0, name = id::text`,
  'A grade is of the same student as its exam or its old class': sql`
    INSERT INTO exam_result_decisions (id, enrollment_id, offering_id, exam_id, number, kind, attempt_id, points, total, decided_by_id, decided_at)
    SELECT gen_random_uuid(), e.id, e.offering_id, a.exam_id, 1, 'USED', a.id, 0, 1, a.student_id, now()
    FROM exam_attempts a JOIN enrollments own ON own.id = a.enrollment_id
    JOIN enrollments e ON e.offering_id = own.offering_id AND e.student_id <> a.student_id LIMIT 1`,
  'A final grade has all its parts': sql`DELETE FROM entered_grades WHERE exam_id IS NULL`,
  'Every release of a grade, and its end, is in the audit log': sql`
    UPDATE grade_releases SET ended_at = released_at, ended_by_id = released_by_id`,
  'Every grade that somebody entered is in the audit log': sql`
    INSERT INTO entered_grades (id, enrollment_id, offering_id, exam_id, number, value, out_of, saved_by_id, saved_at)
    SELECT gen_random_uuid(), enrollment_id, offering_id, exam_id, number + 1, value, out_of, saved_by_id, now() FROM entered_grades`,

  // ---- Books ----
  'A file of a book is not also an unfinished upload': sql`
    INSERT INTO book_uploads (id, subject_id, uploaded_by_id, original_name, size_bytes, last_activity_at, created_at)
    SELECT f.id, e.subject_id, f.uploaded_by_id, f.original_name, f.size_bytes, now(), now()
    FROM book_files f JOIN book_editions e ON e.id = f.edition_id`,
}

/** Does this as the owner of the tables, with all triggers off, and takes everything back */
async function broken<T>(change: (tx: Tx) => Promise<unknown>, look: (tx: Tx) => Promise<T>): Promise<T> {
  let found: { value: T } | undefined
  const end = new Error('take everything back')
  await ownerDb.$transaction(async (tx) => {
    await tx.$executeRaw`
      DO $$
      DECLARE t regclass;
      BEGIN
        FOR t IN SELECT oid FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' LOOP
          EXECUTE format('ALTER TABLE %s DISABLE TRIGGER USER', t);
        END LOOP;
      END;
      $$`
    await change(tx)
    found = { value: await look(tx) }
    throw end
  }).catch((error) => {
    if (error !== end) throw error
  })
  return found!.value
}

/** The app role, that the command has too */
const missing = (change: Prisma.Sql) => broken((tx) => tx.$executeRaw(change), findMissingRules)
const wrong = (lines: (BrokenRows & { name: string })[]) => lines.filter(({ count }) => count > 0)

describe('the rules of the data', () => {
  it('are all true for what the site makes itself', async () => {
    const lines: (BrokenRows & { name: string })[] = []
    await checkData((line) => lines.push(line))
    expect(wrong(lines)).toEqual([])
    expect(lines).toHaveLength(DATA_RULES.length + 1)
  })

  // Both change what earlier rules were written for: foundation-auth 23 and academic-structure 22
  it('stay true with numbers of another form, and after something empty was deleted', async () => {
    const { id } = await db.user.findFirstOrThrow({ where: { role: 'ADMIN', deactivatedAt: null } })
    const admin = { id, ipAddress: null }
    const person = { fullName: 'سامر من الأردن', phoneNumber: '+962 79 123 4567', idNumber: 'KB123456', role: 'STUDENT' as const }
    const asked = await createAccount(admin, person, [])
    if (asked.success || !('warnings' in asked)) throw new Error('No warnings')
    expect(await createAccount(admin, person, asked.warnings.map(({ fingerprint }) => fingerprint))).toMatchObject({ success: true })

    const ctx = at(id, '2026-12-20')
    const day = (text: string) => new Date(`${text}T00:00:00Z`)
    const dates = {
      startDate: '2090-09-01', endDate: '2091-06-30', semester1Start: '2090-09-01', semester1End: '2091-01-15',
      semester2Start: '2091-02-01', semester2End: '2091-06-30',
    }
    const year = await db.academicYear.create({
      data: {
        startDate: day(dates.startDate), endDate: day(dates.endDate), semester1Start: day(dates.semester1Start),
        semester1End: day(dates.semester1End), semester2Start: day(dates.semester2Start), semester2End: day(dates.semester2End),
      },
    })
    const inYear = { name: 'صف بالخطأ', academicYearId: year.id, studyYear: 1 as const }
    const klass = await db.class.create({ data: inYear })
    const subject = await db.subject.create({ data: { name: 'مادة بالخطأ' } })
    expect(await deleteClass(ctx, { id: klass.id, shown: inYear })).toMatchObject({ success: true })
    expect(await deleteSubject(ctx, { id: subject.id, shown: { name: subject.name, stopped: false } })).toMatchObject({ success: true })
    expect(await deleteAcademicYear(ctx, { id: year.id, shown: dates })).toMatchObject({ success: true })

    const lines: (BrokenRows & { name: string })[] = []
    await checkData((line) => lines.push(line))
    expect(wrong(lines)).toEqual([])
  })

  it('all have a test below', () => {
    expect(Object.keys(BREAKS)).toEqual(DATA_RULES.map(({ name }) => name))
  })

  it.each(DATA_RULES.map((rule) => [rule.name, rule] as const))('%s', async (name, rule) => {
    const { count, ids } = await broken((tx) => tx.$executeRaw(BREAKS[name]), (tx) => findBroken(tx, rule))
    expect(count).toBeGreaterThan(0)
    expect(ids).toHaveLength(Math.min(count, 5))
    // Only words of the site and IDs
    for (const id of ids) expect(id.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, 'ID')).toMatch(/^[a-z0-9_ ]*(ID)?[a-z0-9 ]*(ID)?$/)
  })

  it('also wants the exams of a final grade, not only its activities', async () => {
    const rule = DATA_RULES.find(({ name }) => name === 'A final grade has all its parts')!
    const { count } = await broken((tx) => tx.$executeRaw`DELETE FROM entered_grades WHERE exam_id IS NOT NULL`, (tx) => findBroken(tx, rule))
    expect(count).toBeGreaterThan(0)
  })
})

describe('the rules of the database', () => {
  // A new constraint, unique index or trigger goes into database-rules.ts
  it('are exactly those of the list', async () => {
    const rows = await db.$queryRaw<{ name: string }[]>`
      SELECT tgrelid::regclass || '.' || tgname AS name FROM pg_trigger WHERE NOT tgisinternal
      UNION SELECT conrelid::regclass || '.' || conname FROM pg_constraint
        WHERE connamespace = 'public'::regnamespace AND contype NOT IN ('n', 'p')
      UNION SELECT indrelid::regclass || '.' || indexrelid::regclass FROM pg_index JOIN pg_class c ON c.oid = indrelid
        WHERE indisunique AND NOT indisprimary AND relnamespace = 'public'::regnamespace`
    // `npm run test:audit-probe` puts its own trigger on the tables, in the test database only
    const isOfSite = (name: string) => !(process.env.TEST_AUDIT_PROBE && name.endsWith('.probe_note'))
    expect(rows.map(({ name }) => name).filter(isOfSite).sort()).toEqual([...DATABASE_RULES].sort())
  })

  it('are missed when they are switched off or gone', async () => {
    const off = await missing(sql`SELECT 1`) // broken() switches all triggers off
    expect(off.count).toBeGreaterThan(100)
    expect(off.ids).toHaveLength(5)

    const names = async (change: Prisma.Sql) => (await broken(async (tx) => {
      await tx.$executeRaw`
        DO $$
        DECLARE t regclass;
        BEGIN
          FOR t IN SELECT oid FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' LOOP
            EXECUTE format('ALTER TABLE %s ENABLE TRIGGER USER', t);
          END LOOP;
        END;
        $$`
      await tx.$executeRaw(change)
    }, findMissingRules)).ids
    expect(await names(sql`SELECT 1`)).toEqual([])
    expect(await names(sql`ALTER TABLE audit_logs DISABLE TRIGGER prevent_audit_delete`)).toEqual(['audit_logs.prevent_audit_delete'])
    expect(await names(sql`DROP INDEX exam_attempts_one_in_exam`)).toEqual(['exam_attempts.exam_attempts_one_in_exam'])
    expect(await names(sql`ALTER TABLE exams DROP CONSTRAINT exams_dates`)).toEqual(['exams.exams_dates'])
    expect(await names(sql`ALTER TABLE enrollments DROP CONSTRAINT enrollments_offering_id_fkey`)).toEqual(['enrollments.enrollments_offering_id_fkey'])
  })
})

describe('npm run check:data', () => {
  it('says that everything is right', async () => {
    const { status, stdout, stderr } = await runScript('check:data')
    expect({ status, stderr }).toEqual({ status: 0, stderr: '' })
    const lines = stdout.trim().split('\n')
    expect(lines).toHaveLength(DATA_RULES.length + 2)
    expect(lines.slice(0, -1).every((line) => line.startsWith('ok    '))).toBe(true)
    expect(lines.at(-1)).toBe('Everything is right.')
  })

  it('wants nothing behind it, and says when it cannot read', async () => {
    expect(await runScript('check:data', { args: ['now'] })).toMatchObject({ status: 1, stderr: expect.stringContaining('Usage: npm run check:data') })
    const away = await runScript('check:data', { env: { DATABASE_URL: 'postgresql://x:secret@localhost:1/x' } })
    expect(away).toMatchObject({ status: 1, stderr: expect.stringContaining('Check that the database is running and migrated.') })
    expect(away.stdout + away.stderr).not.toContain('secret')
  })

  // The last one, because the change stays
  it('names what is wrong, without personal data, and changes nothing', async () => {
    const [student, other] = await db.user.findMany({ where: { role: 'STUDENT' }, orderBy: { id: 'asc' }, take: 2 })
    await ownerDb.user.update({ where: { id: student.id }, data: { idNumberHmac: 'damaged-value' } })
    const before = await db.auditLog.count()
    const { status, stdout, stderr } = await runScript('check:data')
    expect(status).toBe(1)
    expect(stdout).toContain(`WRONG Every account has a readable value of its ID number (1 row: ${student.id})`)
    expect(stdout.split('\n').filter((line) => line.startsWith('WRONG'))).toHaveLength(1)
    expect(stderr).toContain(`1 of ${DATA_RULES.length + 1} rules are broken.`)
    for (const text of ['damaged-value', student.fullName, student.phoneNumber, other.idNumberHmac]) expect(stdout + stderr).not.toContain(text)
    expect(await db.auditLog.count()).toBe(before)
  })
})
