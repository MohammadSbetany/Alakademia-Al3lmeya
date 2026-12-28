import './setup/next-mocks'
import type { Metadata } from 'next'
import { expect, it } from 'vitest'
import { messages } from '@/lib/i18n'

// The title in the tab of the browser: Arabic, on every page, and different for all pages that one person can open

const pages = import.meta.glob<Metadata | undefined>('../../src/app/**/page.tsx', { import: 'metadata' })

/** Who opens a page, by its folder */
function rolesOf(path: string): string[] {
  const own = /^(admin|teacher|student)\//.exec(path)?.[1]
  if (own) return [own]
  return path.startsWith('exams/') ? ['student'] : ['admin', 'teacher', 'student'] // Staff go on to their own page of the exam
}

it('says on every page where the person is', async () => {
  const titles = new Map<string, unknown>()
  for (const [file, load] of Object.entries(pages)) {
    const path = file.replace('../../src/app/', '').replace(/\/?page\.tsx$/, '')
    if (path !== '') titles.set(path, (await load())?.title) // `/` only redirects
  }
  expect(titles.size).toBeGreaterThan(70)
  for (const [path, title] of titles) {
    expect([path, title]).toEqual([path, expect.stringMatching(/^[ء-ي][^{}]+$/)])
    expect([path, title]).not.toEqual([path, messages.app.name])
  }

  for (const role of ['admin', 'teacher', 'student']) {
    const seen = new Map<unknown, string>()
    const twice: string[] = []
    for (const [path, title] of titles) {
      if (!rolesOf(path).includes(role)) continue
      if (seen.has(title)) twice.push(`${title}: ${seen.get(title)}, ${path}`)
      seen.set(title, path)
    }
    expect(twice).toEqual([])
  }
}, 60_000)
