import { expect, it } from 'vitest'
import { answersFileName } from '@/lib/ready-results/file-name'

const name = (subject: string, type: 'MIDTERM' | 'FINAL' = 'MIDTERM') => answersFileName({ subject, type, year: '2026-2027' })

it('has the subject, the exam and the year (4.10)', () => {
  expect(name('الفقه')).toBe('الفقه - امتحان نصفي - 2026-2027.pdf')
  expect(name('أصول التفسير', 'FINAL')).toBe('أصول التفسير - امتحان نهائي - 2026-2027.pdf')
})

it('has no sign that a computer refuses, and no line end or direction character', () => {
  expect(name('أ/ب\\ج:د*ه?و"ز<ح>ط|ي')).toBe('أ-ب-ج-د-ه-و-ز-ح-ط-ي - امتحان نصفي - 2026-2027.pdf')
  expect(name('../../etc\r\nX: \u202Efdp.exe')).not.toMatch(/[/\\\r\n\u202E]/)
})

it('keeps the exam and the year with a subject of 100 letters, and never cuts a letter in two', () => {
  expect(name('ف'.repeat(100))).toBe(`${'ف'.repeat(80)} - امتحان نصفي - 2026-2027.pdf`)
  const long = name('😀'.repeat(100), 'FINAL')
  expect(long).toBe(`${'😀'.repeat(80)} - امتحان نهائي - 2026-2027.pdf`)
  expect(new TextEncoder().encode(name('ﷺ'.repeat(100))).length).toBeLessThan(300)
})
