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
const root = join(import.meta.dirname, '../../..')
const names = Object.keys(MODELS).map((name) => name[0].toLowerCase() + name.slice(1))
const tables = Object.values(MODELS).join('|')

const PRISMA = new RegExp(`\\.\\s*(${names.join('|')})\\s*\\.\\s*(create|update|upsert|delete)`)
const SQL = new RegExp(`\\b(INSERT\\s+INTO|UPDATE|DELETE\\s+FROM|TRUNCATE(\\s+TABLE)?|MERGE\\s+INTO)\\s+"?(${tables})\\b`, 'i')
const writes = (source: string) => PRISMA.test(source) || SQL.test(source)

const files = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && !file.startsWith('generated/'))
const read = (file: string) => readFileSync(join(root, 'src', file), 'utf8')

describe('writes to the academic tables', () => {
  it('are only in the operations and the query files', () => {
    expect(files).toContain('lib/academics/change.ts')
    const found = files.filter((file) => !ALLOWED.some((folder) => file.startsWith(folder)) && writes(read(file)))
    expect(found).toEqual([])
  })

  it('are searched under the names of the schema', () => {
    const schema = readFileSync(join(root, 'prisma/schema.prisma'), 'utf8')
    for (const [name, table] of Object.entries(MODELS)) {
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
    'await db.class.findMany()',
    'db.offering.count()',
    'db.session.deleteMany()',
    'tx.$queryRaw`SELECT 1 FROM classes`',
  ])('are not found in: %s', (source) => {
    expect(writes(source)).toBe(false)
  })
})

// Only the context of authorizeChange() says that the change needs a session (20.12)
const OWN_CONTEXT = /\bactor\s*[:,]|\bclock\s*[:,(]|\brunChange\b|['"]automatic['"]/

it('nothing in src/app/ makes its own context for a change', () => {
  expect(files.filter((file) => file.startsWith('app/') && OWN_CONTEXT.test(read(file)))).toEqual([])
  expect(OWN_CONTEXT.test('save({ ...ctx, actor: { id, role } }, input)')).toBe(true)
  expect(OWN_CONTEXT.test("save({ actor, ipAddress: null, clock: () => new Date() }, input)")).toBe(true)
})

it('raw SQL has parameters only: the "Unsafe" functions and Prisma.raw() are nowhere in src/', () => {
  expect(files.filter((file) => /RawUnsafe|Prisma\.raw\(/.test(read(file)))).toEqual([])
})
