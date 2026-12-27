import { expect, it } from 'vitest'
import { parseQuestions, readDocx } from '@/lib/question-import'
import { makeDocx, p, r, t } from './make-docx'

/** Runs of three words, as Word splits them */
const line = (text: string) => p((text.match(/(?:\S+\s*){1,3}/g) ?? []).map((words) => r(words)).join(''))
const LONG = 'قَالَ رَسُولُ اللَّهِ ﷺ إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى'

it('reads 5,000 questions well within 30 seconds (6.11)', { timeout: 60_000 }, async () => {
  const body = Array.from({ length: 5000 }, (_, i) => [
    `${i + 1}. ${LONG} فما حكم المسألة رقم ${i}؟`, `أ) سنة مؤكدة عند جمهور الفقهاء ${i}`, `ب) فرض عين على كل مسلم ${i}`,
    `ج) مكروهة كراهة تنزيه ${i}`, `د) مباحة ${i}`, 'الإجابة: ب', 'الصعوبة: سهل', '',
  ].map(line).join('')).join('')
  const file = makeDocx(body)
  const start = performance.now()
  const read = await readDocx(file)
  if (!read.success) throw new Error(read.error)
  const items = await parseQuestions(read.data)
  expect(performance.now() - start).toBeLessThan(10_000)
  expect(items).toHaveLength(5000)
  expect(items.every((i) => i.kind === 'question' && i.problems.length === 0 && i.correct === 1)).toBe(true)
  expect(items[4999]).toMatchObject({ number: 5000, text: `${LONG} فما حكم المسألة رقم 4999؟`, difficulty: 'EASY' })
})

it('very long lines stay fast', { timeout: 60_000 }, async () => {
  const many = 200_000
  const slow = [
    `أ${'ـ'.repeat(many)}`, `الإجابة${'\u200f'.repeat(many)}`, `${' '.repeat(many)}x`, `س${'\u064b'.repeat(many)}`,
    `الإجابة:${' '.repeat(many)}ب`, `${'1'.repeat(many)}.`, `(${' '.repeat(many)}أ`, `أ)${' '.repeat(many)}ه)`,
  ]
  const start = performance.now()
  for (const text of slow) {
    const result = await readDocx(makeDocx(t(text)))
    if (!result.success) throw new Error(result.error)
    await parseQuestions(result.data)
  }
  expect(performance.now() - start).toBeLessThan(4000)
})

it('200,000 short lines without a question stay fast, and other requests are answered', { timeout: 60_000 }, async () => {
  const lines = Array.from({ length: 200_000 }, (_, i) => (
    { text: `${i % 2 ? 'أ) ' : ''}${'اـ'.repeat(200)}`, auto: null, object: false, unreadable: false, marked: false, sideText: false }))
  let turns = 0
  const timer = setInterval(() => { turns += 1 }, 1)
  const start = performance.now()
  await parseQuestions(lines)
  clearInterval(timer)
  expect(performance.now() - start).toBeLessThan(20_000)
  expect(turns).toBeGreaterThan(50)
})
