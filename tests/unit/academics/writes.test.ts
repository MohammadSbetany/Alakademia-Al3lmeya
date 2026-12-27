import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

type Group = { allowed: string[]; models: Record<string, string> }

// Only these folders may write to the tables of a group
const GROUPS: Record<string, Group> = {
  // Changes go through runChange(), which has the lock and the audit entries
  academic: {
    allowed: ['lib/academics/', 'lib/db/queries/'],
    models: {
      AcademicYear: 'academic_years',
      Class: 'classes',
      ClassMembership: 'class_memberships',
      ClassSubject: 'class_subjects',
      Enrollment: 'enrollments',
      EnrollmentMove: 'enrollment_moves',
      Offering: 'offerings',
      StudentAction: 'student_actions',
      Subject: 'subjects',
      TeacherAssignment: 'teacher_assignments',
      Year3Recitation: 'year3_recitations',
      Year3RecitationChange: 'year3_recitation_changes',
    },
  },
  // Published books use runChange() too
  book: {
    allowed: ['lib/books/', 'lib/db/queries/'],
    models: {
      BookEdition: 'book_editions',
      BookFile: 'book_files',
      BookUpload: 'book_uploads',
      BookUploadPart: 'book_upload_parts',
      ReadingPosition: 'reading_positions',
    },
  },
  // Attendance has its own history table, so its writes are only in the query files
  lecture: {
    allowed: ['lib/db/queries/'],
    models: { Attendance: 'attendance', AttendanceValue: 'attendance_values', Lecture: 'lectures' },
  },
  // Grades keep every old value
  grade: {
    allowed: ['lib/db/queries/'],
    models: {
      EnteredGrade: 'entered_grades',
      ExamResultDecision: 'exam_result_decisions',
      GradeRelease: 'grade_releases',
      RequiredHizb: 'required_hizb',
      SemesterRecitation: 'semester_recitations',
      SemesterRecitationChange: 'semester_recitation_changes',
    },
  },
}

const root = join(import.meta.dirname, '../../..')

function writesTo({ models }: Group) {
  const names = Object.keys(models).map((name) => name[0].toLowerCase() + name.slice(1))
  const tables = Object.values(models).join('|')
  const prisma = new RegExp(`\\.\\s*(${names.join('|')})\\s*\\.\\s*(create|update|upsert|delete)`)
  const sql = new RegExp(`\\b(INSERT\\s+INTO|UPDATE|DELETE\\s+FROM|TRUNCATE(\\s+TABLE)?|MERGE\\s+INTO)\\s+"?(${tables})\\b`, 'i')
  return (source: string) => prisma.test(source) || sql.test(source)
}
const writes = (source: string) => Object.values(GROUPS).some((group) => writesTo(group)(source))

const files = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && !file.startsWith('generated/'))
const read = (file: string) => readFileSync(join(root, 'src', file), 'utf8')

describe('writes to protected tables', () => {
  it.each(Object.entries(GROUPS))('of the %s group are only in the operations and the query files', (_name, group) => {
    expect(files).toContain('lib/academics/change.ts')
    const found = files.filter(
      (file) => !group.allowed.some((folder) => file.startsWith(folder)) && writesTo(group)(read(file))
    )
    expect(found).toEqual([])
  })

  it.each(Object.values(GROUPS))('are searched under the names of the schema (%#)', ({ models }) => {
    const schema = readFileSync(join(root, 'prisma/schema.prisma'), 'utf8')
    for (const [name, table] of Object.entries(models)) {
      const model = schema.match(new RegExp(`^model ${name} \\{[^]*?^\\}`, 'm'))?.[0]
      expect(model).toContain(`@@map("${table}")`)
    }
  })

  it.each([
    'await db.class.update({ where: { id }, data })',
    'tx.classMembership.createMany({ data })',
    'tx\n    .enrollment\n    .deleteMany()',
    'db.subject.upsert(input)',
    'tx.$executeRaw`UPDATE enrollments SET counted_study_year = 1`',
    'tx.$executeRaw`insert into "classes" (id) VALUES (1)`',
    'tx.$executeRaw`DELETE FROM year3_recitations`',
    'tx.$executeRaw`TRUNCATE TABLE offerings`',
    'db.bookFile.create({ data })',
    'tx.bookUploadPart.upsert(input)',
    'tx.$executeRaw`UPDATE book_uploads SET pages_ready = 1`',
  ])('are found: %s', (source) => {
    expect(writes(source)).toBe(true)
  })

  it.each([
    'tx.lecture.updateMany({ data })',
    'await db.attendance.upsert(input)',
    'tx.attendanceValue.createMany({ data })',
    'tx.$executeRaw`INSERT INTO attendance (lecture_id) VALUES (1)`',
    'tx.$executeRaw`UPDATE lectures SET status = 1`',
    'tx.$executeRaw`DELETE FROM attendance_values`',
  ])('are found for lectures and attendance: %s', (source) => {
    expect(writesTo(GROUPS.lecture)(source)).toBe(true)
  })

  it.each([
    'await db.class.findMany()',
    'db.offering.count()',
    'db.session.deleteMany()',
    'tx.$queryRaw`SELECT 1 FROM classes`',
    'db.bookEdition.findMany()',
    'tx.lecture.findMany()',
    'tx.$queryRaw`SELECT 1 FROM attendance`',
  ])('are not found in: %s', (source) => {
    expect(writes(source)).toBe(false)
  })
})

// Only the context of authorizeChange() says that the change needs a session (20.12). To read ctx.actor is fine
const OWN_CONTEXT = /(?<!\w\.)\bactor\s*[:,]|(?<!\w\.)\bclock\s*[:,(]|\brunChange\b|['"]automatic['"]/

it('nothing in src/app/ makes its own context for a change', () => {
  expect(files.filter((file) => file.startsWith('app/') && OWN_CONTEXT.test(read(file)))).toEqual([])
  expect(OWN_CONTEXT.test('save({ ...ctx, actor: { id, role } }, input)')).toBe(true)
  expect(OWN_CONTEXT.test("save({ actor, ipAddress: null, clock: () => new Date() }, input)")).toBe(true)
  expect(OWN_CONTEXT.test('save({ ...actor, clock() { return now } }, input)')).toBe(true)
  expect(OWN_CONTEXT.test('prepareImport(ctx.actor, input, ctx.clock())')).toBe(false)
})

it('raw SQL has parameters only: the "Unsafe" functions and Prisma.raw() are nowhere in src/', () => {
  expect(files.filter((file) => /RawUnsafe|Prisma\.raw\(/.test(read(file)))).toEqual([])
})
