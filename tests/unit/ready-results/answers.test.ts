import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { answersData, type AnswersFacts } from '@/lib/ready-results/answers'

const words = { academy: 'الأكاديمية', correct: 'الإجابة الصحيحة:', page: 'صفحة {number} من {count}', letters: ['أ', 'ب', 'ج', 'د'] }
const facts: AnswersFacts = { title: 'إجابات امتحان نصفي', facts: [['المادة', 'الفقه']], note: null, day: '2027-05-20', questions: [] }
const question = (text: string, options = ['نعم', 'لا', 'ربما', 'غير ذلك'], correct = 0) => ({ text, options, correct })
const dataOf = (...questions: AnswersFacts['questions']) => answersData({ ...facts, questions }, words).questions
const shown = (text: string) => dataOf(question(text))[0].text
const BREAK = '\u200D\u200B\u200D'

describe('the data of the answers PDF', () => {
  it('has each question with its number, letters and correct answer, and nothing else (4.2, 4.4)', () => {
    const extra = { ...question('الثاني', ['1', '2', '3', '4'], 2), difficulty: 'HARD', points: 5 }
    const data = answersData({ ...facts, note: 'تنبيه', questions: [question('الأول'), extra] }, words)
    expect(data).toEqual({ ...words, title: facts.title, facts: facts.facts, note: 'تنبيه', day: '2027-05-20', questions: data.questions })
    expect(data.questions[1]).toEqual({
      number: 2, quran: false, text: { ltr: false, lines: ['الثاني'] },
      options: ['أ', 'ب', 'ج', 'د'].map((letter, i) => ({ letter, text: { ltr: true, lines: [String(i + 1)] } })),
      answer: { letter: 'ج', text: { ltr: true, lines: ['3'] } },
    })
    expect(data.questions[0]).toMatchObject({ number: 1, answer: { letter: 'أ', text: { ltr: false, lines: ['نعم'] } } })
  })

  it.each([
    ['ما الحكم؟', false], ['12.5 دينار', false], ['What is الفقه?', true], ['PDF ملف', true], ['12.5', true], ['3 + 4', true],
    ['\u200FABC', false], ['\u200Eعربي', true], ['ٱلرحمن', false], ['ﷺ', false], ['', true],
  ])('takes the direction of %j from its first letter, as dir="auto"', (text, ltr) => {
    expect(shown(text).ltr).toBe(ltr)
  })

  it('uses the Quran font for the whole question when one text needs it (4.6)', () => {
    const verse = ['لا', 'نعم', '﴿قُلْ هُوَ ٱللَّهُ أَحَدٌ﴾', 'ربما']
    expect(dataOf(question('سؤال', verse), question('سؤال')).map((q) => q.quran)).toEqual([true, false])
  })

  it('knows every kind of line end, and keeps empty lines', () => {
    expect(shown('1\n2\r\n3\r4\u20285\u20296\v7\f8\u00859\n\nا').lines).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '', 'ا'])
  })

  it('leaves out what has no shape, and keeps all other signs', () => {
    expect(shown('\uFEFFأ\u0001ب\u007Fج\tد  ه\u200C\u00A0و').lines).toEqual(['أبج\tد  ه\u200C\u00A0و'])
  })

  it('lets a word of more than 20 letters break, and never cuts tashkeel from its letter', () => {
    expect(shown(`${'ا'.repeat(20)} ${'ب'.repeat(45)}`).lines)
      .toEqual([`${'ا'.repeat(20)} ${['ب'.repeat(20), 'ب'.repeat(20), 'ب'.repeat(5)].join(BREAK)}`])
    // 15 letters with 30 marks are one normal word
    expect(shown('بَّ'.repeat(15)).lines).toEqual(['بَّ'.repeat(15)])
    expect(shown('بَّ'.repeat(21)).lines).toEqual(['بَّ'.repeat(20) + BREAK + 'بَّ'])
    expect(answersData({ ...facts, facts: [['الصفوف', 'x'.repeat(21)]] }, words).facts).toEqual([['الصفوف', `${'x'.repeat(20)}${BREAK}x`]])
  })
})

describe('the fonts of the answers PDF', () => {
  const folder = join(import.meta.dirname, '../../../src/lib/ready-results/fonts')
  // The official files: IBM/plex, @ibm/plex-sans-arabic 1.1.0, and silnrsi/font-scheherazade 4.500. Both have the SIL Open Font License 1.1
  it.each([
    ['IBMPlexSansArabic-Regular.ttf', '8e0f1046c736bf939d4939ee3ae0116acf61cbcd6592deae7656761627080981'],
    ['IBMPlexSansArabic-Bold.ttf', 'b74f809dead12442ed56e02a12c3bcc02076c9ad4e32f17d0a9ca6fc1aafc89e'],
    ['ScheherazadeNew-Regular.ttf', '794bac8dc9e83d1d620bc471ea694f5f31d0965ce8006490a79dfc51a2d283b3'],
  ])('%s is the official file, with its licence beside it', (name, sum) => {
    expect(createHash('sha256').update(readFileSync(join(folder, name))).digest('hex')).toBe(sum)
    const licence = join(folder, `OFL-${name.split('-')[0]}.txt`)
    expect(existsSync(licence) && readFileSync(licence, 'utf8')).toContain('SIL OPEN FONT LICENSE Version 1.1')
  })

  it('has no other font', () => {
    expect(readdirSync(folder).filter((name) => name.endsWith('.ttf'))).toHaveLength(3)
  })
})
