import { describe, expect, it } from 'vitest'
import { importsIn, importsOf, reachedFrom, sourceFiles } from '../source-files'

// lib/exams uses lib/question-bank and lib/academics, never the other way round

const inside = (folder: string) => sourceFiles.filter((file) => file.startsWith(folder))
const exams = (files: string[]) => files.filter((file) => file.startsWith('lib/exams/'))

describe('the folders', () => {
  it.each(['lib/academics/', 'lib/question-bank/'])('%s never imports lib/exams, also not through another file', (folder) => {
    expect(inside(folder).length).toBeGreaterThan(3)
    for (const file of inside(folder)) expect([file, exams(reachedFrom(file))]).toEqual([file, []])
  })

  it('lib/academics never imports lib/question-bank', () => {
    const reached = inside('lib/academics/').flatMap((file) => reachedFrom(file))
    expect(reached.filter((file) => file.startsWith('lib/question-bank/'))).toEqual([])
  })
})

describe('the search', () => {
  it('finds the imports that are allowed', () => {
    const access = 'lib/exams/access.ts'
    expect(importsOf(access)).toEqual(expect.arrayContaining(['lib/academics/change.ts', 'lib/question-bank/locks.ts', 'lib/db/queries/exam-attempts.ts']))
    expect(reachedFrom(access)).toContain('lib/db/index.ts')
    expect(reachedFrom('lib/question-bank/locks.ts')).toContain('lib/academics/calendar.ts')
  })

  it.each([
    `import { examState } from '@/lib/exams'`,
    `import type { ExamState } from "../exams/rules"`,
    `import {\n  examState,\n} from '../exams'`,
    `export * from '@/lib/exams'`,
    `const { examState } = await import('@/lib/exams')`,
    `import '@/lib/exams'`,
  ])('finds %s', (source) => {
    expect(exams(importsIn(source, 'lib/question-bank/locks.ts'))).toHaveLength(1)
  })
})
