import { expect, it } from 'vitest'
import { messages } from '@/lib/i18n'
import { fullMarksMessage } from '@/lib/ready-results/message'
import { whatsAppAddress } from '@/lib/share'

const words = messages.readyResults.message
const facts = (names: string[]) => ({ className: 'الأولى - رجال', subject: 'الفقه', exam: messages.exams.type.MIDTERM, names })
const R = '\u200F'

const EXPECTED = [
  `${R}السلام عليكم ورحمة الله وبركاته`,
  '',
  `${R}الصف: الأولى - رجال`,
  `${R}المادة: الفقه`,
  `${R}الامتحان: امتحان نصفي`,
  '',
  `${R}أسماء من حصل على العلامة الكاملة:`,
  `${R}1. أحمد محمد علي`,
  `${R}2. سارة خليل`,
  '',
  `${R}بارك الله فيكم`,
].join('\n')

it('is exactly the text of 3.1 and 3.2, byte for byte', () => {
  const text = fullMarksMessage(facts(['أحمد محمد علي', 'سارة خليل']), words)
  expect(Buffer.from(text).equals(Buffer.from(EXPECTED))).toBe(true)
  const final = fullMarksMessage({ ...facts(['سارة خليل']), exam: messages.exams.type.FINAL }, words)
  expect(final.split('\n')[4]).toBe(`${R}الامتحان: امتحان نهائي`)
})

it('writes each value on one line, without other direction characters', () => {
  expect(fullMarksMessage(facts(['أحمد\u202E محمد\n علي\u2069', '\u200Fسارة\r\n\u2028 خليل\u061C ']), words)).toBe(EXPECTED)
  const strange = { ...facts(['أ']), className: 'صف\n\u202Eأول\u2066', subject: 'فقه\r\n\r\nالعبادات' }
  const lines = fullMarksMessage(strange, words).split('\n')
  expect(lines).toHaveLength(10)
  expect(lines.slice(2, 4)).toEqual([`${R}الصف: صف أول`, `${R}المادة: فقه العبادات`])
})

it('has the digits 0123', () => {
  const lines = fullMarksMessage({ ...facts(Array(12).fill('أ')), className: 'صف ١٢', subject: 'فقه ۳' }, words).split('\n')
  expect(lines.slice(2, 4)).toEqual([`${R}الصف: صف 12`, `${R}المادة: فقه 3`])
  expect(lines.slice(7, 19)).toEqual(Array.from({ length: 12 }, (_, i) => `${R}${i + 1}. أ`))
})

it('has nothing else, whatever comes with the facts', () => {
  const more = { ...facts(['أحمد محمد علي', 'سارة خليل']), phone: '0599123456', idNumber: '123456789', points: '20', url: 'https://x.y' }
  expect(fullMarksMessage(more, words)).toBe(EXPECTED)
})

it('fits in a link with some names, and gives back the same text', () => {
  const text = (count: number) => fullMarksMessage(facts(Array(count).fill('محمد أحمد عبد الله الشريف')), words)
  expect(new URL(whatsAppAddress(text(7))!).searchParams.get('text')).toBe(text(7))
  expect(whatsAppAddress(text(8))).toBeNull()
})
