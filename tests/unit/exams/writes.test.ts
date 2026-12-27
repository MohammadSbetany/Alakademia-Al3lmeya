import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The operations have the locks, the checks and the audit entries. Their writes are only in the query files

const MODELS = {
  AnswerKey: 'answer_keys',
  Exam: 'exams',
  ExamAnswer: 'exam_answers',
  ExamAttempt: 'exam_attempts',
  ExamIntroAnswer: 'exam_intro_answers',
  ExamIntroQuestion: 'exam_intro_questions',
  ExamMakeup: 'exam_makeups',
  ExamQuestion: 'exam_questions',
  ImportPreview: 'import_previews',
  MakeupRequest: 'makeup_requests',
  Question: 'questions',
  QuestionImport: 'question_imports',
  QuestionVersion: 'question_versions',
}
const root = join(import.meta.dirname, '../../..')
const names = Object.keys(MODELS).map((name) => name[0].toLowerCase() + name.slice(1)).join('|')
const tables = Object.values(MODELS).join('|')
const PRISMA = new RegExp(`\\.\\s*(${names})\\s*\\.\\s*(create|update|upsert|delete)`)
const SQL = new RegExp(`\\b(INSERT\\s+INTO|UPDATE|DELETE\\s+FROM|TRUNCATE(\\s+TABLE)?|MERGE\\s+INTO)\\s+"?(${tables})\\b`, 'i')
const writes = (source: string) => PRISMA.test(source) || SQL.test(source)

const files = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && !file.startsWith('generated/'))
const read = (file: string) => readFileSync(join(root, 'src', file), 'utf8')

describe('writes to the tables of questions and exams', () => {
  it('are only in the query files', () => {
    expect(files.length).toBeGreaterThan(50)
    expect(files.filter((file) => !file.startsWith('lib/db/queries/') && writes(read(file)))).toEqual([])
  })

  it('are searched under the names of the schema', () => {
    const schema = readFileSync(join(root, 'prisma/schema.prisma'), 'utf8')
    for (const [name, table] of Object.entries(MODELS)) {
      const model = schema.match(new RegExp(`^model ${name} \\{[^]*?^\\}`, 'm'))?.[0]
      expect(model).toContain(`@@map("${table}")`)
    }
  })

  it.each([
    'c.tx.exam.update({ where: { id }, data })',
    'tx.answerKey.createMany({ data })',
    'db\n  .importPreview\n  .deleteMany()',
    'tx.$executeRaw`UPDATE exams e SET released_at = now()`',
    'tx.$executeRaw`insert into "question_versions" (number) VALUES (1)`',
    'tx.$executeRaw`DELETE FROM exam_intro_questions`',
  ])('are found: %s', (source) => {
    expect(writes(source)).toBe(true)
  })

  it.each(['tx.exam.findMany()', 'tx.question.count()', 'tx.$queryRaw`SELECT 1 FROM exams FOR NO KEY UPDATE`'])(
    'are not found in: %s',
    (source) => {
      expect(writes(source)).toBe(false)
    }
  )
})

describe('new offerings', () => {
  // Another place would create an offering without its midterm and final (7.1)
  const INSERT = /\.\s*offering\s*\.\s*(create|upsert)|INSERT\s+INTO\s+"?offerings\b/i

  it('are inserted by one query, which only one function calls', () => {
    expect(files.filter((file) => INSERT.test(read(file)))).toEqual(['lib/db/queries/academic-changes.ts'])
    const calls = files.flatMap((file) => [...read(file).matchAll(/\brows\.insertOfferings\(|import [^;]*?\binsertOfferings\b/g)].map(() => file))
    expect(calls).toEqual(['lib/academics/structure.ts'])
    const helper = read('lib/academics/structure.ts').match(/^async function insertOfferings\([^]*?^\}/m)?.[0]
    expect(helper).toContain('rows.insertOfferings(')
    expect(helper).toContain('createOfficialExams(')
  })

  it.each(['tx.offering.create({ data })', 'db.offering\n  .createMany({ data })', 'tx.$executeRaw`INSERT INTO offerings (id) VALUES (1)`'])(
    'are found: %s',
    (source) => {
      expect(INSERT.test(source)).toBe(true)
    }
  )
})
