import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { importsOf, reachedFrom, readSource, sourceFiles } from '../source-files'

// Practice exams are only for their student: no grade, list or export of another spec may ever use them (4.8, 4.9)

const MODELS = { PracticeExam: 'practice_exams', PracticeQuestion: 'practice_questions', QuestionReport: 'question_reports' }
/** The files of §1 of the design */
const QUERIES = ['lib/db/queries/practice-exams.ts', 'lib/db/queries/practice-results.ts', 'lib/db/queries/question-reports.ts', 'lib/db/queries/report-question.ts']

/** npm run check:data. It gives only counts and IDs, and no page reaches it */
const CHECK = ['lib/db/queries/data-rules.ts', 'lib/db/queries/database-rules.ts']

const names = Object.keys(MODELS).map((name) => name[0].toLowerCase() + name.slice(1)).join('|')
/** The table, or the field of the Prisma client. Not the ID in the input of an action */
const usesTables = (source: string) => new RegExp(`\\.\\s*(${names})\\s*\\.|\\b(${Object.values(MODELS).join('|')})\\b`).test(source)
/** Relations from users, subjects and questions would be another way to them */
const RELATIONS = /\b(practiceExams|practiceQuestions|questionReports|closedReports)\s*:|\breports\s*:\s*(true|\{)/

describe('the tables of practice exams and reports', () => {
  it('are used only in their query files', () => {
    expect(sourceFiles.filter((file) => usesTables(readSource(file))).sort()).toEqual([...CHECK, ...QUERIES])
    expect(sourceFiles.filter((file) => file.startsWith('app/') && reachedFrom(file).some((found) => CHECK.includes(found)))).toEqual([])
    const allowed = [...QUERIES, 'lib/i18n/messages/ar.ts']
    // A subject with a practice exam is not deleted. This is the only question about it
    const source = (file: string) =>
      file === 'lib/db/queries/academic-deletes.ts' ? readSource(file).replace('practiceExams: none,', '') : readSource(file)
    expect(sourceFiles.filter((file) => RELATIONS.test(source(file)) && !allowed.includes(file))).toEqual([])
  })

  it('are searched under the names of the schema', () => {
    const schema = readFileSync(join(import.meta.dirname, '../../../prisma/schema.prisma'), 'utf8')
    for (const [name, table] of Object.entries(MODELS)) {
      expect(schema.match(new RegExp(`^model ${name} \\{[^]*?^\\}`, 'm'))?.[0]).toContain(`@@map("${table}")`)
    }
  })

  it.each(['tx.practiceExam.count()', 'db\n  .questionReport\n  .findMany()', 'tx.$queryRaw`SELECT score FROM practice_exams`'])('are found: %s', (source) => {
    expect(usesTables(source)).toBe(true)
  })

  it.each(['tx.user.findMany({ include: { practiceExams: true } })', 'select: { reports: { where: {} } }'])('are found through a relation: %s', (source) => {
    expect(RELATIONS.test(source)).toBe(true)
  })
})

describe('the files of practice exams', () => {
  const own = (file: string) => file.startsWith('lib/practice/') || QUERIES.includes(file)
  const isPage = (file: string) => /^(app|components)\/(.*\/)?(practice|question-reports|practice-exams|report-question)[/.]/.test(file)
  /** The dashboards may show a link, and the number of open reports */
  const DASHBOARDS = ['app/admin/dashboard/page.tsx', 'app/student/dashboard/page.tsx']
  /** The result of an exam has the same report, and asks which questions the student has reported (5.8) */
  const EXAM_PAGE = 'app/exams/[id]/page.tsx'

  it('are imported only by the pages, actions and the route of practice exams, the dashboards and the page of an exam', () => {
    const users = sourceFiles.filter((file) => !own(file) && importsOf(file).some(own))
    expect(users.length).toBeGreaterThan(2)
    expect(users.filter((file) => !isPage(file) && !DASHBOARDS.includes(file) && file !== EXAM_PAGE)).toEqual([])
    const used = importsOf(EXAM_PAGE).filter(own)
    expect(used).toEqual(['lib/db/queries/report-question.ts'])
  })

  it('are never reached from grades, exams, the bank and the academic structure', () => {
    const others = sourceFiles.filter((file) => /^lib\/(academics|exams|grades|lectures|question-bank)\//.test(file))
    expect(others.length).toBeGreaterThan(10)
    for (const file of others) expect([file, reachedFrom(file).filter(own)]).toEqual([file, []])
  })
})
