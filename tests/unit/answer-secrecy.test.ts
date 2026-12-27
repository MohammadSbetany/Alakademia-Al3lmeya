import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { importsIn, importsOf, reachedFrom, readSource, sourceFiles } from './source-files'

// The correct answers and difficulties are only in answer_keys, and in the items of an import preview.

/**
 * The only files that read them: queries and operations for admin and teachers, and later for released results.
 * A task that adds such a file adds it here. A student page, action or query must never import one of them.
 */
const READERS: string[] = [
  'lib/db/queries/exam-pages.ts',
  'lib/db/queries/practice-results.ts',
  'lib/db/queries/question-bank.ts',
  'lib/db/queries/question-imports.ts',
  'lib/db/queries/question-reports.ts',
  'lib/db/queries/question-versions.ts',
]

/** The only files outside app/admin/ and app/teacher/ that may reach them: actions and routes for admin and teachers */
const STAFF = [
  'app/actions/exams.ts', 'app/actions/question-bank.ts', 'app/actions/question-import.ts',
  'app/actions/question-reports.ts',
  'app/api/subjects/[id]/question-imports/route.ts',
]

/** What student pages use: queries and operations. All other files in app/ are added below, so no page, action or route is forgotten */
const STUDENT_FILES = [
  'lib/db/queries/exam-intro.ts', 'lib/db/queries/exam-release.ts', 'lib/db/queries/exam-view.ts', 'lib/db/queries/makeups.ts',
  'lib/db/queries/own-exams.ts', 'lib/db/queries/practice-exams.ts', 'lib/db/queries/practice-questions.ts',
  'lib/exams/intro-rules.ts', 'lib/exams/request-makeup.ts', 'lib/exams/rules.ts',
]

/**
 * Practice exams (spec 10, 4.1): the page that shows the correct answers after the submission, and the route that only
 * counts the right ones for the score. Its answer has no score: tests/integration/practice/route.test.ts
 */
const PRACTICE_RESULT = ['app/student/practice/[id]/result/page.tsx', 'app/api/practice-exams/[id]/answers/route.ts']

const readsAnswers = (source: string) => /answer_?keys?\b|import_?previews?\b/i.test(source)
const isForStudents = (file: string) => /^app\/(?!admin\/|teacher\/)/.test(file) && !STAFF.includes(file) && !PRACTICE_RESULT.includes(file)
const studentFiles = [
  ...sourceFiles.filter((file) => isForStudents(file) || file.startsWith('components/exam-taking/')), ...STUDENT_FILES,
]

/** The files of `readers` that `file` reaches at runtime */
const leaks = (file: string, readers: string[]) => reachedFrom(file, { values: true }).filter((found) => readers.includes(found))

describe('the correct answers', () => {
  it('are only read in the files of the list', () => {
    expect(sourceFiles.length).toBeGreaterThan(50)
    expect(sourceFiles.filter((file) => readsAnswers(readSource(file))).sort()).toEqual(READERS)
  })

  it('are only in these columns', () => {
    const schema = readFileSync(join(import.meta.dirname, '../../prisma/schema.prisma'), 'utf8')
    const models = [...schema.matchAll(/^model (\w+) \{([^]*?)^\}/gm)]
    const found = models.filter(([, , body]) => /^\s+\w*(correct(?!ed|ion)|right|difficulty)\w*\s/im.test(body))
    expect(found.map(([, name]) => name)).toEqual(['AnswerKey'])
  })

  it.each(studentFiles)('are never reached from %s', (file) => {
    expect(sourceFiles).toContain(file)
    expect(leaks(file, READERS)).toEqual([])
  })
})

describe('the search', () => {
  it.each([
    'app/student/dashboard/page.tsx', 'app/exams/[id]/page.tsx', 'app/exams/[id]/attempt/page.tsx', 'app/actions/attempts.ts',
    'app/api/attempts/[id]/route.ts', 'app/layout.tsx',
  ])('counts %s as a file for students', (file) => {
    expect(isForStudents(file)).toBe(true)
  })

  it.each([
    'tx.answerKey.findMany()',
    'include: { versions: { include: { answerKey: true } } }',
    'tx.$queryRaw`SELECT k.correct_key FROM answer_keys k`',
    'tx.importPreview.findUnique({ where: { id } })',
    'tx.$queryRaw`SELECT items FROM import_previews`',
    `import type { AnswerKey } from '@/generated/prisma/client'`,
  ])('finds %s', (source) => {
    expect(readsAnswers(source)).toBe(true)
  })

  it('follows the imports through other files', () => {
    expect(leaks('app/student/dashboard/page.tsx', ['lib/db/index.ts'])).toEqual(['lib/db/index.ts'])
    expect(importsOf('app/student/dashboard/page.tsx')).not.toContain('lib/db/index.ts')
    expect(leaks('lib/exams/access.ts', ['lib/db/queries/rate-limits.ts'])).toHaveLength(1)
  })

  it('leaves out only the imports that are types', () => {
    const locks = 'lib/question-bank/locks.ts'
    expect(importsOf('lib/question-bank/outcome.ts', { values: true })).toEqual([])
    expect(importsOf('lib/question-bank/outcome.ts')).toContain('lib/question-bank/content.ts')
    expect(importsOf(locks, { values: true })).toEqual(importsOf(locks)) // `{ readClock, type Change }` stays
    expect(importsIn(`export type A = 'x'\nimport { db } from '@/lib/db'`, locks)).toEqual(['lib/db/index.ts'])
  })
})
