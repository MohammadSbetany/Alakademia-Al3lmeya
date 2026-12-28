import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { importsOf, reachedFrom, readSource, sourceFiles } from '../source-files'

// Who may use lectures and attendance at all (design §4.2 and §12). Writes: tests/unit/academics/writes.test.ts

const LIST = 'lib/db/queries/attendance-list.ts'

/**
 * Every file that reads one of the three tables, with the name of the table, model or relation. A task that adds such a
 * file adds it here, and says for whom it is.
 */
const READERS = [
  LIST,
  'lib/db/queries/academic-records.ts', // W16: only whether there is a recorded status
  'lib/db/queries/attendance.ts',
  'lib/db/queries/data-rules.ts', // npm run check:data: only counts and IDs, for the person at the server
  'lib/db/queries/lecture-pages.ts',
  'lib/db/queries/lectures.ts',
  'lib/db/queries/offering-sheet.ts', // The sheets to print: for a teacher every query asks for an open assignment
]
const SQL = /\b(?:FROM|JOIN|INTO|UPDATE)\s+"?(?:lectures|attendance|attendance_values)\b/i
const MODEL = /\.\s*(?:lecture|attendance|attendanceValue)\s*\.\s*\w+\s*\(/
/** In an `include`, `select` or `where` of another model */
const RELATION = /\b(?:lectures?|attendance|savedAttendance)\s*:\s*(?:true\b|\{\s*(?:select|where|include|some|none|every|orderBy|take)\b)/
const reads = (source: string) => SQL.test(source) || MODEL.test(source) || RELATION.test(source)

describe('lectures and attendance', () => {
  it('are read only by the known query files', () => {
    expect(sourceFiles.filter((file) => reads(readSource(file))).sort()).toEqual([...READERS].sort())
  })

  it.each([
    'SELECT 1 FROM attendance a', 'JOIN "lectures" l', 'tx.lecture.findMany({})', 'db.attendanceValue\n  .count()',
    'select: { attendance: { select: { status: true } } }', 'include: { lectures: true }', 'where: { attendance: { some: {} } }',
  ])('are found in: %s', (source) => expect(reads(source)).toBe(true))

  it('are searched under the names of the schema', () => {
    const schema = readFileSync(join(import.meta.dirname, '../../../prisma/schema.prisma'), 'utf8')
    const relations = [...schema.matchAll(/^\s+(\w+)\s+(?:Lecture|Attendance|AttendanceValue)(?:\[\]|\?)?(?:\s|$)/gm)].map(([, name]) => name)
    expect([...new Set(relations)].sort()).toEqual(['attendance', 'lecture', 'lectures', 'savedAttendance', 'values'])
  })
})

/** What a file of this folder imports itself, also as a type */
const importsOfFolder = (folder: string) => {
  const files = sourceFiles.filter((file) => file.startsWith(folder))
  expect(files.length).toBeGreaterThan(0)
  return files.flatMap((file) => importsOf(file).map((name) => `${file} -> ${name}`))
}
const ATTENDANCE = /-> (?:lib\/lectures\/|lib\/db\/queries\/(?:attendance|lecture))/

describe('the rest of the site', () => {
  it('attendance is in no grade: lib/grades and its queries import nothing of it, also not through other files (6.10)', () => {
    expect(importsOfFolder('lib/grades/').filter((name) => ATTENDANCE.test(name))).toEqual([])
    const grades = sourceFiles.filter((file) => /^lib\/(?:grades\/|db\/queries\/.*(?:grade|result|recitation|point))/.test(file))
    expect(grades).toEqual(expect.arrayContaining(['lib/grades/index.ts', 'lib/db/queries/student-grades.ts']))
    for (const file of grades) {
      // lib/exams uses the two input fields of a date and a time, and nothing else
      const found = reachedFrom(file, { values: true }).filter((name) =>
        (name.startsWith('lib/lectures/') && name !== 'lib/lectures/input.ts') ||
        ['lib/db/queries/attendance.ts', 'lib/db/queries/lecture-pages.ts'].includes(name))
      expect([file, found]).toEqual([file, []])
    }
  })

  it('lib/academics does not know lib/lectures, only the clash query and the check of W16', () => {
    expect(importsOfFolder('lib/academics/').filter((name) => ATTENDANCE.test(name))).toEqual([
      'lib/academics/lecture-clashes.ts -> lib/db/queries/lectures.ts',
    ])
  })

  it('the form that saves many values does not know attendance (D11)', () => {
    for (const folder of ['lib/bulk-save/', 'lib/http/', 'components/bulk-save/']) {
      expect(importsOfFolder(folder).filter((name) => ATTENDANCE.test(name))).toEqual([])
    }
  })

  it('browser code of the lectures reaches no database and no secret', () => {
    const files = sourceFiles.filter((file) => /^components\/(?:lectures|bulk-save)\//.test(file) && readSource(file).startsWith("'use client'"))
    expect(files.length).toBeGreaterThan(4)
    for (const file of files) {
      // A Server Action is only a name in the browser
      const reached = new Set<string>()
      const visit = (name: string) => {
        if (reached.has(name) || name.startsWith('app/actions/')) return
        reached.add(name)
        if (!name.startsWith('generated/')) importsOf(name, { values: true }).forEach(visit)
      }
      visit(file)
      expect([file, [...reached].filter((name) => /^lib\/(?:db|security\/index|config|auth)\b/.test(name))]).toEqual([file, []])
    }
  })
})
