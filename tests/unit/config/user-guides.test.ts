import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { messages } from '@/lib/i18n/messages/ar'
import { fillText } from '@/lib/i18n/warnings'

// The guides name the buttons and pages of the site between «». A person looks for exactly these words,
// so a changed text of the site must also change the guides

const guides = ['admin.md', 'teacher.md', 'student.md']

const { addToSemester } = messages.academics.pages
const { semester } = messages.academics

/** What stands between «» in the guides and is not one whole text of `ar.ts`, with what the site shows */
const EXCEPTIONS: Record<string, string> = {
  // The site puts the name of the semester into the button
  'إضافة مادة إلى الفصل الأول': fillText(addToSemester, { semester: semester.FIRST }),
  'إضافة مادة إلى الفصل الثاني': fillText(addToSemester, { semester: semester.SECOND }),
  // Only the start of the message: after it comes the list of what is missing
  'لا يمكن نشر الامتحان': messages.exams.cannotPublish,
}

const leaves = (value: unknown): string[] =>
  typeof value === 'string' ? [value] : Object.values(value as object).flatMap(leaves)
const texts = new Set(leaves(messages))

const labelsOf = (file: string) => {
  const text = readFileSync(join(import.meta.dirname, '../../../docs/user-guide', file), 'utf8')
  return [...new Set([...text.matchAll(/«([^«»]+)»/g)].map(([, label]) => label))]
}

describe.each(guides)('the guide %s', (file) => {
  it('names only texts that the site has', () => {
    const labels = labelsOf(file)
    expect(labels.length).toBeGreaterThan(20)
    expect(labels.filter((label) => !texts.has(label) && !(label in EXCEPTIONS))).toEqual([])
  })
})

// A part of the admin guide that waits for the owner (question 12 in docs/owner-review.md). Goes away when it is moved
it('the draft about many accounts names only texts that the site has', () => {
  const labels = labelsOf('admin-bulk-accounts-draft.md')
  expect(labels.length).toBeGreaterThan(8)
  expect(labels.filter((label) => !texts.has(label))).toEqual([])
})

it('has only exceptions that are needed and that fit the site', () => {
  const used = new Set(guides.flatMap(labelsOf))
  expect(Object.keys(EXCEPTIONS).filter((label) => !used.has(label) || texts.has(label))).toEqual([])
  expect(Object.entries(EXCEPTIONS).filter(([label, shown]) => !shown.startsWith(label))).toEqual([])
})
