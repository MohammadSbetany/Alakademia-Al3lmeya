import { appendFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { messages } from '@/lib/i18n'
import { answersData } from '@/lib/ready-results/answers'
import { fullMarksMessage } from '@/lib/ready-results/message'
import { whatsAppAddress } from '@/lib/share'

const note = (...x: unknown[]) => appendFileSync('measured.txt', x.join(' ') + '\n')
const words = messages.readyResults.message, R = '\u200F'
const facts = (names: string[]) => ({ className: 'الأولى ١ - رجال', subject: 'الفقه', exam: messages.exams.type.MIDTERM, names })

it('is exactly the text of 3.1 and 3.2', () => {
  expect(fullMarksMessage(facts(['أحمد\u202E محمد\n علي', 'سارة  خليل']), words)).toBe([
    `${R}السلام عليكم ورحمة الله وبركاته`, '', `${R}الصف: الأولى 1 - رجال`, `${R}المادة: الفقه`, `${R}الامتحان: امتحان نصفي`, '',
    `${R}أسماء من حصل على العلامة الكاملة:`, `${R}1. أحمد محمد علي`, `${R}2. سارة خليل`, '', `${R}بارك الله فيكم`].join('\n'))
})
it('gives a link up to 2,000 characters, never more', () => {
  let last = 0
  for (let n = 1; n < 30; n++) {
    const text = fullMarksMessage(facts(Array.from({ length: n }, () => 'محمد أحمد عبد الله الشريف')), words), address = whatsAppAddress(text)
    if (address) { last = n; expect(address.length).toBeLessThanOrEqual(2000); expect(new URL(address).searchParams.get('text')).toBe(text) }
    else expect(`https://wa.me/?text=${encodeURIComponent(text)}`.length).toBeGreaterThan(2000)
  }
  note('names that fit in the link:', last, '| address without names:', whatsAppAddress(fullMarksMessage(facts([]), words))!.length)
  // The edge itself: 2,000 is a link, 2,001 is not
  const room = 2000 - 'https://wa.me/?text='.length
  expect(whatsAppAddress('a'.repeat(room))).not.toBeNull()
  expect(whatsAppAddress('a'.repeat(room + 1))).toBeNull()
})
it('gives every text its direction as the site does', () => {
  const [q] = answersData({ title: '', facts: [], note: null, day: '2027-01-01', questions: [{ text: '1) 2) 3)', options: ['Paris ثم', '١٢ آية', '12'], correct: 1 }] }, { academy: '', correct: '', page: '', letters: ['أ', 'ب', 'ج', 'د'] }).questions
  expect([q.text.ltr, ...q.options.map((o) => o.text.ltr)]).toEqual([true, true, false, true])
  expect(q.answer.letter).toBe('ب')
})
it('chooses the font for the whole question by the rule of the pages', () => {
  const quran = (text: string, option = 'أ') => answersData({ title: '', facts: [], note: null, day: '2027-01-01', questions: [{ text, options: [option, 'ب', 'ج', 'د'], correct: 0 }] }, { academy: '', correct: '', page: '', letters: ['أ', 'ب', 'ج', 'د'] }).questions[0].quran
  expect([quran('سؤال'), quran('سؤال', '﴿الٓمٓ﴾'), quran('كتاب «الأمّ»'), quran('«كَلِمَةٌ وَكَلِمَةٌ»')]).toEqual([false, true, false, true])
})
