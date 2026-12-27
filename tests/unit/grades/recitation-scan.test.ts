import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const src = join(import.meta.dirname, '../../../src')

// Requirement 11.11: the semester recitation changes no grade, no year result and no move to the next year.
// A page that shows it, and the student's file of grades, are added here with their task
const MAY_READ = [
  'app/actions/semester-recitations.ts',
  'app/api/classes/[id]/semester-recitations/route.ts',
  'components/grades/GradesTable.tsx',
  'components/grades/RecitationText.tsx',
  'lib/audit/index.ts',
  'lib/db/queries/academic-records.ts',
  'lib/db/queries/grade-pages.ts',
  'lib/db/queries/semester-recitations.ts',
  'lib/grades/recitations.ts',
]
const NAMES = /semester_?recitation|semester-recitations|required_?hizb/i

it('only the files of the semester recitation know it', () => {
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !file.startsWith('generated/') && !file.startsWith('lib/i18n/'))
  const found = files.filter((file) => NAMES.test(file + readFileSync(join(src, file), 'utf8')))
  expect(found.sort()).toEqual(MAY_READ)
})
