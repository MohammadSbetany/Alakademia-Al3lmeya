import { describe, expect, it } from 'vitest'
import { checkContent } from '@/lib/question-bank'
import { parseQuestions, readDocx, type FileItem, type FileQuestion } from '@/lib/question-import'
import { lines, makeDocx, num, p, Q, r, t } from './make-docx'

const read = async (body: string): Promise<FileItem[]> => {
  const result = await readDocx(makeDocx(body))
  if (!result.success) throw new Error(result.error)
  const items = await parseQuestions(result.data)
  // A question without an error can always be saved (3.3)
  for (const i of items) {
    if (i.kind === 'question' && i.problems.length === 0) {
      expect(checkContent({ text: i.text, options: i.options.map((o) => o.text), correct: i.correct, difficulty: i.difficulty }).ok).toBe(true)
    }
  }
  return items
}
const questions = async (body: string) => (await read(body)).filter((i): i is FileQuestion => i.kind === 'question')
const show = (q: FileQuestion) => [q.text, ...q.options.map((o) => `${o.letter}:${o.text}`), q.correct, q.difficulty,
  ...q.problems.map((x) => ('letter' in x ? `${x.code}${x.letter}` : x.code)), ...q.notes].join('|')
const GOOD = 'ما حكم النية؟|0:سنة|1:فرض|2:مكروهة|3:مباحة|1|EASY'
const one = async (body: string) => { const q = await questions(body); expect(q).toHaveLength(1); return show(q[0]) }

describe('format of 5.1 to 5.4', () => {
  it('reads the example', async () => expect(await one(lines(Q))).toBe(GOOD))
  it.each([
    ['dots', Q.replaceAll(')', '.')], ['hyphens', Q.replaceAll(')', ' -')], ['colons', Q.replaceAll(')', ':')],
    ['Word turns a hyphen into a dash', Q.replaceAll(')', ' –')],
    ['brackets', Q.replace(/^([أبجد])\)/gm, '($1)')], ['without space', Q.replaceAll(') ', ')')],
    ['alef without hamza', Q.replace('أ)', 'ا)')],
    ['Arabic digits and a colon', `س١٢: ${Q}`],
    ['brackets with spaces', Q.replace(/^([أبجد])\)/gm, '( $1 )')], ['spaces before', Q.replaceAll('\n', '\n  \u00a0')],
    ['answer spelling', Q.replace('الإجابة:', 'الاجابه الصحيحه -')],
    ['answer with bracket', Q.replace('الإجابة: ب', 'الإجابة الصحيحة: ب)')], ['answer in brackets', Q.replace(': ب', ': (ب)')],
    ['answer with alef', Q.replace('الإجابة', 'الاجابة')], ['answer with ه', Q.replace('الإجابة', 'الإجابه')],
    ['the long answer line', Q.replace('الإجابة:', 'الإجابة الصحيحة:')],
    ['feminine', Q.replace('سهل', 'سهلة')], ['difficulty with a hyphen', Q.replace('الصعوبة:', 'الصعوبة -')],
    ['difficulty before the answer', Q.replace('الإجابة: ب\nالصعوبة: سهل', 'الصعوبة: سهل\nالإجابة: ب')],
    ['tashkeel, tatweel and direction marks in the parts', Q.replace('الإجابة: ب', '\u200fالإِجَابَةُ\u200f :\u200e بـ').replace('الصعوبة', 'الصُّعـــوبة').replace('أ)', '\u200fأَ\u200f)')],
    ['empty lines inside', Q.replaceAll('\n', '\n\n')],
    ['number', `12. ${Q}`], ['Arabic number', `٣) ${Q}`], ['with a letter', `س٣: ${Q}`], ['with a hyphen', `١٢ - ${Q}`],
    ['number on its own line', `12.\n${Q}`],
  ])('%s', async (_, text) => expect(await one(lines(text))).toBe(GOOD))
  it.each([
    ['سهل', 'EASY'], ['سهلة', 'EASY'], ['متوسط', 'MEDIUM'], ['متوسطة', 'MEDIUM'], ['صعب', 'HARD'], ['صعبة', 'HARD'],
  ])('difficulty %s', async (word, expected) => expect(await one(lines(Q.replace('سهل', word)))).toBe(GOOD.replace('EASY', expected)))
  it.each([['أ', 0], ['ا', 0], ['ب', 1], ['ج', 2], ['د', 3]])('answer %s', async (letter, place) =>
    expect(await one(lines(Q.replace(': ب', `: ${letter}`)))).toBe(GOOD.replace('|1|EASY', `|${place}|EASY`)))
  it('sorts the options as أ, ب, ج, د', async () => {
    const [text, a, b, c, d, ...rest] = Q.split('\n')
    expect(await one(lines([text, d, b, a, c, ...rest].join('\n')))).toBe(GOOD)
  })
  it('uses medium without a value', async () => {
    expect(await one(lines(Q.replace('\nالصعوبة: سهل', '')))).toBe(GOOD.replace('EASY', 'MEDIUM'))
    expect(await one(lines(Q.replace(' سهل', '')))).toBe(GOOD.replace('EASY', 'MEDIUM'))
  })
  it('keeps a number that belongs to the text', async () => {
    expect(await one(lines(Q.replace('ما', '1.5 كم ما')))).toBe(GOOD.replace('ما', '1.5 كم ما'))
  })
  it('reads one paragraph with line breaks', async () => expect(await one(t(Q))).toBe(GOOD))
})

describe('text stays as it is', () => {
  const SIGNS = [
    'كتـــاب\u200f (abc) \u200e<b>x</b> & "y"', 'شدة ثم فتحة: \u0628\u0651\u064E وفتحة ثم شدة: \u0628\u064E\u0651',
    'e\u0301 é', '😀 نص ٤٥ و 45', 'عَلَامَةُ ۩ ثُمَّ ۞ وَ ۖ ۗ',
  ]
  it.each([
    'مَنْ رَاوِي حَدِيثِ «إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ»؟', 'مِنْ أَيِّ سُورَةٍ ﴿ٱلۡحَمۡدُ لِلَّهِ رَبِّ ٱلۡعَٰلَمِينَ ۝٢﴾؟', ...SIGNS,
  ])('question: %s', async (text) => {
    const [q] = await questions(lines(Q.replace('ما حكم النية؟', text)))
    expect([q.text, q.problems]).toEqual([text, []])
  })
  it.each(SIGNS)('option: %s', async (text) => {
    const [q] = await questions(lines(Q.replace('سنة', text)))
    expect([q.options[0].text, q.problems]).toEqual([text, []])
  })
  it('splits runs anywhere, also inside a word', async () => {
    const split = Q.split('\n').map((l) => p([...l].map((c) => r(c)).join(''))).join('')
    expect(await one(split)).toBe(GOOD)
  })
  it('keeps text of several lines, also of an option', async () => {
    const q = (await questions(lines(Q.replace('؟', '؟\nسطر ثان').replace('سنة', 'سنة\nمؤكدة'))))[0]
    expect(q.text).toBe('ما حكم النية؟\nسطر ثان')
    expect(q.options[0].text).toBe('سنة\nمؤكدة')
  })
  it('does not eat a Quran sign after the letter', async () =>
    expect(await one(lines(Q.replace('أ) سنة', 'أ) ۞ سنة')))).toBe(GOOD.replace('سنة', '۞ سنة')))
})

describe('numbering of Word', () => {
  const auto = (id: number, level = 0) => ['سنة', 'فرض', 'مكروهة', 'مباحة'].map((x) => p(r(x), num(id, level))).join('')
  const end = lines('الإجابة: ب\nالصعوبة: سهل')
  it('Arabic letters in levels, with numbered questions', async () => {
    const body = p(r('ما حكم النية؟'), num(1)) + auto(1, 1) + end
    const all = await questions(body + body.replace('النية', 'الوضوء'))
    expect(all.map(show)).toEqual([GOOD, GOOD.replace('النية', 'الوضوء')])
  })
  it('abjad letters, also when the list never starts again', async () => {
    const all = await questions((t('ما حكم النية؟') + auto(2) + end).repeat(2))
    expect(all.map(show)).toEqual([GOOD, GOOD])
  })
  it('letters through a style, and through an override', async () => {
    const styled = ['سنة', 'فرض', 'مكروهة', 'مباحة'].map((x) => p(r(x), '<w:pStyle w:val="Options"/>')).join('')
    expect(await one(t('ما حكم النية؟') + styled + end)).toBe(GOOD)
    expect(await one(t('ما حكم النية؟') + auto(5) + end)).toBe(GOOD)
  })
  it('an empty list line at the end is only an empty line', async () =>
    expect(await one(t('ما حكم النية؟') + auto(2) + p('', num(2)) + end)).toBe(GOOD))
  it('refuses Latin letters, and bullets are not letters', async () => {
    expect(await one(t('ما حكم النية؟') + auto(3) + end)).toContain('notFourOptions')
    expect(await one(t('ما حكم النية؟') + auto(4) + end)).toContain('notFourOptions')
  })
})

describe('where a question starts and ends', () => {
  it('without empty lines', async () => expect((await questions(lines(`${Q}\n${Q}\n${Q}`))).map(show)).toEqual([GOOD, GOOD, GOOD]))
  it('after an option and an empty line', async () => {
    const all = await questions(lines(`${Q.replace(/\nالإجابة[^]*/, '')}\n\n${Q}`))
    expect(all.map(show)).toEqual([expect.stringContaining('noAnswer'), GOOD])
  })
  it('shows a title as a text of its own and notes it on the next question only', async () => {
    const all = await read(lines(`كتاب الطهارة\n\n${Q}\n\n${Q}`))
    expect(all.map((i) => (i.kind === 'other' ? `other ${i.text}` : show(i)))).toEqual(['other كتاب الطهارة', `${GOOD}|sideText`, GOOD])
  })
  it('two texts one after the other', async () => {
    expect((await read(lines(`أول\n\nثان\n\n${Q}`))).map((i) => i.kind)).toEqual(['other', 'other', 'question'])
  })
})

describe('errors of 5.11', () => {
  it.each([
    ['noText', Q.replace('ما حكم النية؟\n', '')], ['notFourOptions', Q.replace('\nد) مباحة', '')],
    ['notFourOptions', Q.replace('\nالإجابة', '\nهـ) خامس\nالإجابة')], ['notFourOptions', Q.replace('ج)', 'ت)')],
    ['letterTwice1', Q.replace('ج)', 'ب)')], ['optionEmpty2', Q.replace(' مكروهة', '')], ['equalOptions', Q.replace('مكروهة', ' سنة ')],
    ['noAnswer', Q.replace('الإجابة: ب\n', '')], ['noAnswer', Q.replace(': ب', ':')],
    ['answerNotOneLetter', Q.replace(': ب', ': ب، ج')], ['answerNotOneLetter', Q.replace(': ب', ': هـ')], ['answerNotOneLetter', Q.replace(': ب', ': فرض')],
    ['severalAnswers', Q.replace('الإجابة: ب', 'الإجابة: ب\nالإجابة: ج')], ['badDifficulty', Q.replace('سهل', 'عادي')],
    ['tooLong', Q.replace('النية', 'ا'.repeat(2000))], ['tooLong', Q.replace('سنة', 'ا'.repeat(501))],
    ['notFourOptions', Q.replace(/\n[أبجد]\) .*/g, '')], ['letterTwice0', Q.replace('الإجابة', 'أ) واجب\nالإجابة')],
    ['notFourOptions', Q.replace(/^([أبجد])\)/gm, (_, x: string) => `${'ABCD'['أبجد'.indexOf(x)]})`)],
    ['answerNotOneLetter', Q.replace(': ب', `: ب${' '.repeat(400)}ج`)],
  ])('%s', async (problem, text) => expect(await one(lines(text))).toContain(problem))
  it('exactly at the limits there is no error', async () =>
    expect((await questions(lines(Q.replace('ما حكم النية؟', 'ا'.repeat(2000)).replace('سنة', 'ا'.repeat(500)))))[0].problems).toEqual([]))
  it('shows several errors, and only the beginning of very long texts', async () => {
    const text = `${'😀'.repeat(3000)}\n${Array.from({ length: 50 }, () => `أ) ${'ا'.repeat(600)}`).join('\n')}`
    const [q] = await questions(lines(text))
    expect(q.problems.map((x) => x.code)).toEqual(['letterTwice', 'equalOptions', 'noAnswer', 'tooLong'])
    expect(q.text.length).toBeLessThanOrEqual(2001)
    expect(q.text.isWellFormed()).toBe(true)
    expect(q.options).toHaveLength(12)
    expect(q.options[0].text).toBe(`${'ا'.repeat(500)}…`)
  })
  it('options that differ only in tashkeel are different', async () =>
    expect(await one(lines(Q.replace('سنة', 'مَلِك').replace('مكروهة', 'مَلَك')))).not.toContain('equalOptions'))
})

const TABLE = `<w:tbl><w:tr><w:tc>${t('خلية')}</w:tc></w:tr></w:tbl>`
const IMAGE = '<w:r><w:drawing><wp:inline><a:graphic xmlns:a="x"/></wp:inline></w:drawing></w:r>'
const BOX = `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wps:txbx><w:txbxContent>${t('داخل الصندوق')}</w:txbxContent></wps:txbx></w:drawing></mc:Choice><mc:Fallback><w:pict><v:textbox><w:txbxContent>${t('داخل الصندوق')}</w:txbxContent></v:textbox></w:pict></mc:Fallback></mc:AlternateContent></w:r>`
const MATH = '<m:oMath><m:r><m:t>x+1</m:t></m:r></m:oMath>'

describe('things that cannot be imported', () => {
  const [first, ...rest] = Q.split('\n')
  it.each([['image', IMAGE], ['text box', BOX], ['equation', MATH]])('%s in the text', async (_, x) =>
    expect(await one(p(r(first) + x) + lines(rest.join('\n')))).toBe(`${GOOD}|object`))
  it.each([['table', TABLE], ['image', p(IMAGE)]])('%s between text and options', async (_, x) =>
    expect(await one(t(first) + x + lines(rest.join('\n')))).toBe(`${GOOD}|object`))
  it('directly before or behind a question', async () => {
    expect((await questions(TABLE + lines(Q))).map(show)).toEqual([`${GOOD}|object`])
    expect((await questions(lines(Q) + TABLE)).map(show)).toEqual([`${GOOD}|object`])
    expect((await questions(lines(Q) + TABLE + lines(Q))).map(show)).toEqual([`${GOOD}|object`, `${GOOD}|object`])
  })
  it('alone between empty lines: shown in its place, no error', async () => {
    const all = await read(lines(Q) + t('') + TABLE + t('') + lines(Q))
    expect(all.map((i) => (i.kind === 'other' ? i.object : show(i)))).toEqual([GOOD, true, GOOD])
  })
  it.each([
    ['private characters', r('\uF020\uE101')], ['w:sym', '<w:r><w:sym w:font="Wingdings" w:char="F04A"/></w:r>'],
    ['a Quran page font', r('ﭑ ﭒ ﭓ', '<w:rPr><w:rFonts w:ascii="QCF_P001" w:hAnsi="QCF_P001" w:cs="QCF_P001"/></w:rPr>')],
    ['letters in Wingdings', r('abc', '<w:rPr><w:rFonts w:ascii="Wingdings" w:hAnsi="Wingdings"/></w:rPr>')],
  ])('%s', async (_, x) => expect(await one(p(r(first) + x) + lines(rest.join('\n')))).toContain('unreadable'))
  it('Arabic text is readable when only the Latin font is a symbol font', async () =>
    expect(await one(p(r(first, '<w:rPr><w:rFonts w:ascii="Wingdings" w:hAnsi="Arial" w:cs="Arial"/></w:rPr>')) + lines(rest.join('\n')))).toBe(GOOD))
})

describe('notes and tracked changes', () => {
  const rest = Q.split('\n').slice(1).join('\n')
  it.each(['<w:u w:val="single"/>', '<w:highlight w:val="yellow"/>', '<w:rStyle w:val="Child"/>'])('marked: %s', async (x) =>
    expect(await one(p(r('ما حكم ') + r('النية؟', `<w:rPr>${x}</w:rPr>`)) + lines(rest))).toBe(`${GOOD}|marked`))
  it('not marked: w:val="none"', async () => expect(await one(p(r('ما حكم النية؟', '<w:rPr><w:u w:val="none"/></w:rPr>')) + lines(rest))).toBe(GOOD))
  it('a footnote', async () => expect(await one(p(r('ما حكم النية؟') + '<w:r><w:footnoteReference w:id="1"/></w:r>') + lines(rest))).toBe(`${GOOD}|sideText`))
  it('hidden text is not read, and noted', async () =>
    expect(await one(p(r('ما حكم النية؟') + r('سر', '<w:rPr><w:vanish/></w:rPr>')) + lines(rest))).toBe(`${GOOD}|sideText`))
  it('accepts all tracked changes', async () => {
    const x = r('ما حكم ') + `<w:del w:id="1">${r('الوضوء').replaceAll('w:t', 'w:delText')}</w:del><w:ins w:id="2">${r('النية؟')}</w:ins><w:moveFrom>${r('قديم')}</w:moveFrom>`
    expect(await one(p(x) + lines(rest))).toBe(GOOD)
  })
  it('a deleted paragraph mark joins two paragraphs', async () => {
    const a = `<w:p><w:pPr><w:rPr><w:del w:id="3"/></w:rPr></w:pPr>${r('ما حكم ')}</w:p>`
    expect(await one(a + t('النية؟') + lines(rest))).toBe(GOOD)
  })
  it('reads links and fields, not their code', async () => {
    const x = `<w:hyperlink>${r('ما حكم ')}</w:hyperlink><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>INCLUDETEXT "http://evil"</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${r('النية؟')}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
    expect(await one(p(x) + lines(rest))).toBe(GOOD)
  })
  it('ignores tab stops and page breaks', async () =>
    expect(await one(p(r('ما حكم النية؟') + '<w:r><w:br w:type="page"/></w:r>', '<w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs>') + lines(rest))).toBe(GOOD))
})
