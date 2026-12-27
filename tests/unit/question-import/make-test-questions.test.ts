import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { makeTestQuestions } from '../../../scripts/make-test-questions'
import { parseQuestions, readDocx } from '@/lib/question-import'

it('makes a Word file whose 4 questions import without a problem, with tashkeel and ﷺ', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'test-questions-'))
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  await makeTestQuestions(folder)
  log.mockRestore()
  const file = await readDocx(readFileSync(join(folder, 'test-questions.docx')))
  rmSync(folder, { recursive: true, force: true })
  if (!file.success) throw new Error(file.error)

  const items = await parseQuestions(file.data)
  expect(items).toHaveLength(4)
  for (const item of items) expect(item).toMatchObject({ kind: 'question', problems: [], notes: [] })
  expect(JSON.stringify(items)).toContain('ﷺ')
  expect(JSON.stringify(items)).toContain('﴿وَقُلْ رَبِّ زِدْنِي عِلْمًا﴾')
})

it('is kept out of Git', () => {
  const root = join(import.meta.dirname, '../../..')
  expect(() => execFileSync('git', ['check-ignore', 'samples/test-questions.docx'], { cwd: root })).not.toThrow()
})
