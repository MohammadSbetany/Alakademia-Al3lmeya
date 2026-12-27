import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Changes of the academic structure go through runChange(), which has the lock and the audit entries.
// So only these two folders may write to its tables.
const ALLOWED = ['lib/academics/', 'lib/db/queries/']

const MODELS = {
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
}
// Attendance has its own history table, so its writes are only in the query files
const LECTURE_MODELS = { Attendance: 'attendance', AttendanceValue: 'attendance_values', Lecture: 'lectures' }

const root = join(import.meta.dirname, '../../..')

/** Finds writes to the tables of these models */
function search(models: Record<string, string>): (source: string) => boolean {
  const names = Object.keys(models).map((name) => name[0].toLowerCase() + name.slice(1)).join('|')
  const tables = Object.values(models).join('|')
  const prisma = new RegExp(`\\.\\s*(${names})\\s*\\.\\s*(create|update|upsert|delete)`)
  const sql = new RegExp(`\\b(INSERT\\s+INTO|UPDATE|DELETE\\s+FROM|TRUNCATE(\\s+TABLE)?|MERGE\\s+INTO)\\s+"?(${tables})\\b`, 'i')
  return (source) => prisma.test(source) || sql.test(source)
}
const writes = search(MODELS)
const writesLectures = search(LECTURE_MODELS)

const files = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && !file.startsWith('generated/'))
const read = (file: string) => readFileSync(join(root, 'src', file), 'utf8')

describe('writes to the academic tables', () => {
  it('are only in the operations and the query files', () => {
    expect(files).toContain('lib/academics/change.ts')
    const found = files.filter((file) => !ALLOWED.some((folder) => file.startsWith(folder)) && writes(read(file)))
    expect(found).toEqual([])
  })

  it('are only in the query files, for lectures and attendance', () => {
    const found = files.filter((file) => !file.startsWith('lib/db/queries/') && writesLectures(read(file)))
    expect(found).toEqual([])
  })

  it('are searched under the names of the schema', () => {
    const schema = readFileSync(join(root, 'prisma/schema.prisma'), 'utf8')
    for (const [name, table] of Object.entries({ ...MODELS, ...LECTURE_MODELS })) {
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
    expect(writesLectures(source)).toBe(true)
  })

  it.each([
    'await db.class.findMany()',
    'db.offering.count()',
    'db.session.deleteMany()',
    'tx.$queryRaw`SELECT 1 FROM classes`',
    'tx.lecture.findMany()',
    'tx.$queryRaw`SELECT 1 FROM attendance`',
  ])('are not found in: %s', (source) => {
    expect(writes(source) || writesLectures(source)).toBe(false)
  })
})

it('raw SQL has parameters only: the "Unsafe" functions and Prisma.raw() are nowhere in src/', () => {
  expect(files.filter((file) => /RawUnsafe|Prisma\.raw\(/.test(read(file)))).toEqual([])
})
