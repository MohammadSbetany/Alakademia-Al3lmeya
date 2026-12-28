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
  'lib/db/queries/data-rules.ts', // npm run check:data: gives only counts and IDs
  'lib/db/queries/database-rules.ts', // Only the names of constraints and triggers
  'lib/db/queries/exam-pages.ts',
  'lib/db/queries/exam-points.ts',
  'lib/db/queries/exam-results.ts',
  'lib/db/queries/practice-results.ts',
  'lib/db/queries/question-bank.ts',
  'lib/db/queries/question-imports.ts',
  'lib/db/queries/question-reports.ts',
  'lib/db/queries/question-versions.ts',
  'lib/db/queries/ready-results.ts',
]

/** Asks only whether a subject has a preview, before it is deleted. Every page reaches it through lib/academics */
const ASKS_IF_EMPTY = 'lib/db/queries/academic-deletes.ts'

/** The only files outside app/admin/ and app/teacher/ that may reach them: actions and routes for admin and teachers */
const STAFF = [
  // They can move a student up, or compare a result with the grades (grades 10.4, 10.10)
  'app/actions/account-management.ts', 'app/actions/class-students.ts', 'app/actions/classes.ts', 'app/actions/grade-release.ts', 'app/actions/grades.ts',
  'app/actions/recitations.ts',
  'app/actions/exam-intro.ts', 'app/actions/exam-picks.ts', 'app/actions/exam-questions.ts', 'app/actions/exams.ts', 'app/actions/makeups.ts',
  'app/actions/question-bank.ts', 'app/actions/question-import.ts',
  'app/actions/question-reports.ts',
  'app/api/offerings/[id]/activities/route.ts',
  'app/api/ready-results/[examId]/answers/route.ts', 'app/api/ready-results/marks/route.ts',
  'app/api/subjects/[id]/question-imports/route.ts',
]

/** What student pages use: queries and operations. All other files in app/ are added below, so no page, action or route is forgotten */
const STUDENT_FILES = [
  'components/exams/ExamPreview.tsx', // The preview, and later the exam screen of spec 7
  'components/exams/MakeupRequest.tsx',
  'lib/db/queries/exam-attempts.ts', 'lib/db/queries/exam-intro.ts', 'lib/db/queries/exam-release.ts', 'lib/db/queries/exam-view.ts', 'lib/db/queries/makeups.ts',
  'lib/db/queries/own-exams.ts', 'lib/db/queries/practice-exams.ts',
  'lib/db/queries/practice-questions.ts', 'lib/exams/attempts.ts', 'lib/exams/intro-rules.ts', 'lib/exams/request-makeup.ts', 'lib/exams/rules.ts',
  'lib/db/queries/student-grades.ts', 'lib/grades/student-view.ts',
]

/** Shows a student the released results. So it reaches this one reader, and studentResult() has the check inside */
const EXAM_PAGE = 'app/exams/[id]/page.tsx'
const RESULTS = 'lib/db/queries/exam-results.ts'
/** Returns only points, the total and whether the student may see them (grades C2). exam-results.ts uses it */
const POINTS = 'lib/db/queries/exam-points.ts'
/** The only file through which something for students reaches the points: its answers come from lib/grades/student-view.ts */
const STUDENT_GRADES = 'lib/db/queries/student-grades.ts'
/** The only pages of students with grades. Before their task they reach nothing */
const GRADE_PAGES = ['app/student/grades/page.tsx', 'app/student/classes/[id]/page.tsx']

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
const reaches = (file: string, other: string) => leaks(file, [other]).length > 0

describe('the correct answers', () => {
  it('are only read in the files of the list', () => {
    expect(sourceFiles.length).toBeGreaterThan(50)
    expect(sourceFiles.filter((file) => readsAnswers(readSource(file))).sort()).toEqual([ASKS_IF_EMPTY, ...READERS])
  })

  it('are not in the question whether a subject is empty', () => {
    const source = readSource(ASKS_IF_EMPTY)
    expect(source).toContain('importPreviews: none,')
    expect(readsAnswers(source.replace('importPreviews: none,', ''))).toBe(false)
    expect([...source.matchAll(/select: \{[^}]*\}/g)].map(([text]) => text)).toEqual(Array(4).fill('select: { id: true }'))
  })

  it('are only in these columns', () => {
    const schema = readFileSync(join(import.meta.dirname, '../../prisma/schema.prisma'), 'utf8')
    const models = [...schema.matchAll(/^model (\w+) \{([^]*?)^\}/gm)]
    const found = models.filter(([, , body]) => /^\s+\w*(correct(?!ed|ion)|right|difficulty)\w*\s/im.test(body))
    expect(found.map(([, name]) => name)).toEqual(['AnswerKey'])
  })

  it.each(studentFiles)('are never reached from %s', (file) => {
    expect(sourceFiles).toContain(file)
    const allowed = file === EXAM_PAGE ? [POINTS, RESULTS] : reaches(file, STUDENT_GRADES) ? [POINTS] : []
    expect(leaks(file, READERS).sort()).toEqual(allowed)
    // These two export operations of staff (C2 in the tasks of exam-taking)
    expect(leaks(file, ['lib/exams/index.ts', 'lib/question-bank/index.ts'])).toEqual([])
  })

  it('reach the page of an exam only directly, so nothing else for students can use them', () => {
    const importers = studentFiles.filter((file) => importsOf(file, { values: true }).includes(RESULTS))
    expect(importers.filter((file) => file !== EXAM_PAGE)).toEqual([])
  })
})

describe('the grades of a student (grades 14.5)', () => {
  const importersIn = (files: string[], name: string) => files.filter((file) => importsOf(file, { values: true }).includes(name))

  it('are asked only by the two pages with grades', () => {
    expect(studentFiles.filter((file) => file !== STUDENT_GRADES && !GRADE_PAGES.includes(file) && reaches(file, STUDENT_GRADES))).toEqual([])
  })

  it.each(['lib/db/queries/grade-facts.ts', 'lib/grades/staff-view.ts', POINTS])('nothing else for students uses %s', (name) => {
    for (const page of studentFiles.filter((file) => file !== EXAM_PAGE)) {
      const found = importersIn(reachedFrom(page, { values: true }), name)
      expect(found.filter((file) => file !== STUDENT_GRADES && file !== 'lib/db/queries/grade-facts.ts')).toEqual([])
    }
  })

  // The facts and the calculated grades also hold what the student may not see yet. A type in a page is a sign of it too
  it('come to a page only as the texts of student-view.ts', () => {
    const pages = sourceFiles.filter((file) => /^app\/(?:student|exams)\//.test(file))
    expect(pages.length).toBeGreaterThan(5)
    for (const page of pages) {
      const used = importsOf(page).filter((file) => file.startsWith('lib/grades/') || file === 'lib/db/queries/grade-facts.ts')
      expect([page, used.filter((file) => file !== 'lib/grades/student-view.ts')]).toEqual([page, []])
    }
  })
})

describe('the actions and routes of staff, which may reach the correct answers', () => {
  /** The report of a question in a submitted practice exam. tests/integration/exam-taking/built-secrecy.test.ts compares its answers */
  const FOR_STUDENTS: Record<string, string[]> = { 'app/actions/question-reports.ts': ['reportQuestionAction'] }

  it.each(STAFF)('%s asks for a role in each function, and never lets a student in', (file) => {
    const functions = readSource(file).split(/^export (?=async function )/m).slice(1)
    expect(functions.length).toBeGreaterThan(0)
    const open = functions.filter((source) => {
      const roles = [...source.matchAll(/(?:authorizeChange\(|requireRole\([^[]*)\[([^\]]*)\]/g)].map(([, list]) => list)
      return roles.length === 0 || roles.some((list) => !/^'(ADMIN|TEACHER)'(, '(ADMIN|TEACHER)')*$/.test(list))
    })
    expect(open.map((source) => source.match(/function (\w+)/)![1])).toEqual(FOR_STUDENTS[file] ?? [])
  })
})

describe('the end of an attempt', () => {
  // "Ended" is only `ends_at` (exam-taking D1). A query that asks `end_kind` alone would forget the ones whose time is over
  it('is read from end_kind only where the kind of the end matters', () => {
    const files = sourceFiles.filter((file) => {
      if (file.startsWith('lib/i18n/')) return false
      const source = readSource(file)
      return /exam_?attempts?\b|LockedAttempt|AttemptEnd/i.test(source) && /\bend_?kind\b/i.test(source)
    })
    // operations.ts counts the running attempts before a new version of the site, and asks `ends_at` too
    expect(files.sort()).toEqual([
      'lib/db/queries/exam-attempts.ts', 'lib/db/queries/exam-results.ts', 'lib/db/queries/operations.ts', 'lib/db/queries/own-exams.ts',
      'lib/exams/attempts.ts',
    ])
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
    expect(leaks('app/student/lectures/page.tsx', ['lib/db/index.ts'])).toEqual(['lib/db/index.ts'])
    expect(importsOf('app/student/lectures/page.tsx')).not.toContain('lib/db/index.ts')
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
