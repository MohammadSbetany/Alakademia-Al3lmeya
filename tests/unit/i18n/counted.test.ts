import { describe, expect, it } from 'vitest'
import { counted, fillText, messages, warningText } from '@/lib/i18n'

describe('counted', () => {
  it.each([
    [0, '0 طالب'], [1, 'طالب واحد'], [2, 'طالبان'], [3, '3 طلاب'], [10, '10 طلاب'], [11, '11 طالبًا'], [99, '99 طالبًا'],
    [100, '100 طالب'], [101, '101 طالب'], [102, '102 طالب'], [103, '103 طلاب'], [111, '111 طالبًا'], [1000, '1000 طالب'],
  ])('%i', (count, text) => {
    expect(counted('student', count)).toBe(text)
    // Only the dual looks different in the genitive
    expect(counted('student', count, true)).toBe(count === 2 ? 'طالبين' : text)
  })

  it('has its own words for no minutes', () => {
    expect(counted('minute', 0)).toBe('أقل من دقيقة')
  })
})

describe('fillText with a counted noun', () => {
  it('takes a number as text, and leaves a missing one, so the mistake is seen', () => {
    expect(fillText('({n:minute}) ({n:minute:genitive})', { n: '2' })).toBe('(دقيقتان) (دقيقتين)')
    expect(fillText('{n:minute}', {})).toBe('{n:minute}')
  })
})

const { accounts, examTaking, examTakingNew, grades, practice } = messages
/** Each text with a counted noun, and the words that 1, 2, 5 and 11 must give in it */
const cases: [string, (count: number) => string, (words: string) => string, string[]][] = [
  ['accounts.many.submit', (count) => fillText(accounts.many.submit, { count }),
    (words) => `إنشاء ${words}`, ['حساب واحد', 'حسابين', '5 حسابات', '11 حسابًا']],
  ['accounts.many.done', (count) => fillText(accounts.many.done, { count }),
    (words) => `تم إنشاء ${words}`, ['حساب واحد', 'حسابين', '5 حسابات', '11 حسابًا']],
  ['warning.W1', (count) => warningText({ code: 'W1', params: { count, semester: 'FIRST', subjects: [] } }),
    (words) => `سيصبح لدى الطالب ${words} في هذا الفصل، والحد المعتاد 3 مواد.`, ['مادة واحدة', 'مادتان', '5 مواد', '11 مادة']],
  ['warning.W2', (count) => warningText({ code: 'W2', params: { count, semester: 'FIRST' } }),
    (words) => `سيصبح لدى الصف ${words} في الفصل الأول، والحد المعتاد 3 مواد.`, ['مادة واحدة', 'مادتان', '5 مواد', '11 مادة']],
  ['examTaking.lessTime', (minutes) => fillText(examTaking.lessTime, { time: '1:05 م', minutes }),
    (words) => `ينتهي الامتحان في 1:05 م، والوقت المتاح لك ${words} فقط.`, ['دقيقة واحدة', 'دقيقتان', '5 دقائق', '11 دقيقة']],
  ['examTakingNew.minutes', (count) => fillText(examTakingNew.minutes, { count }),
    (words) => words, ['دقيقة واحدة', 'دقيقتان', '5 دقائق', '11 دقيقة']],
  ['examTakingNew.minutesLeft', (count) => fillText(examTakingNew.minutesLeft, { count }),
    (words) => words, ['دقيقة واحدة', 'دقيقتان', '5 دقائق', '11 دقيقة']],
  ['grades.confirmRelease', (count) => fillText(grades.confirmRelease, { count, subject: 'الفقه' }),
    (words) => `ستصدر علامات ${words} في الفقه، وسيرى كل طالب علامته مباشرة.`, ['طالب واحد', 'طالبين', '5 طلاب', '11 طالبًا']],
  ['grades.maxOfferings', (count) => fillText(grades.maxOfferings, { count }),
    (words) => `الحد الأقصى في المرة الواحدة: ${words}. أصدر علامات المقررات المختارة أولًا، ثم اختر غيرها`,
    ['مقرر واحد', 'مقرران', '5 مقررات', '11 مقررًا']],
  ['grades.maxStudents', (count) => fillText(grades.maxStudents, { count }),
    (words) => `الحد الأقصى في المرة الواحدة: ${words}. أزل بعض المقررات وأصدر علاماتها بعد ذلك`,
    ['طالب واحد', 'طالبان', '5 طلاب', '11 طالبًا']],
  ['practice.fewer', (count) => fillText(practice.fewer, { count }),
    (words) => `المتاح الآن ${words} فقط. هل تريد إنشاء اختبار بهذا العدد؟`, ['سؤال واحد', 'سؤالان', '5 أسئلة', '11 سؤالًا']],
  ['practice.dayLimit', (count) => fillText(practice.dayLimit, { count: String(count) }),
    (words) => `وصلت إلى الحد اليومي: ${words}. يمكنك إنشاء اختبار جديد غدًا`,
    ['اختبار تدريبي واحد', 'اختباران تدريبيان', '5 اختبارات تدريبية', '11 اختبارًا تدريبيًا']],
]

describe('the texts with a counted noun', () => {
  it.each(cases)('%s is right for 1, 2, 5 and 11', (_key, shown, sentence, words) => {
    expect([1, 2, 5, 11].map(shown)).toEqual(words.map(sentence))
  })

  const texts: [string, string][] = []
  const collect = (value: object, path: string): void =>
    Object.entries(value).forEach(([key, text]) =>
      typeof text === 'string' ? texts.push([`${path}${key}`, text]) : collect(text, `${path}${key}.`))
  collect(messages, '')

  it('are all in the list above, and use only nouns that exist', () => {
    const found = texts.filter(([, text]) => /\{\w+:/.test(text))
    expect(found.map(([key]) => key).sort()).toEqual(cases.map(([key]) => key).sort())
    for (const [, text] of found) {
      for (const [, noun] of text.matchAll(/\{\w+:([^}]*)\}/g)) expect(Object.keys(messages.nouns)).toContain(noun.replace(/:genitive$/, ''))
    }
  })

  it('no text puts a counted word directly after a plain number', () => {
    const words = Object.values(messages.nouns).flatMap((forms) => Object.values(forms)).map((form) => form.split(' ')[0])
    const wrong = texts.filter(([, text]) =>
      [...text.matchAll(/\{\w+\} (?:من ال)?([\p{L}\p{M}]+)/gu)].some(([, word]) => words.includes(word)))
    expect(wrong).toEqual([])
  })
})
