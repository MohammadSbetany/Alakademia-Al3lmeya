import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { documentXml, docxParts, level, lines, NS, num, NUMBERING, p, Q, r, STYLES, t, types, zip } from './make-docx'
import { GOOD, one, questions, read, show } from './read-file'
import { parseQuestions, readDocx } from '@/lib/question-import'

// How people really write in Word, Google Docs and WPS. Each file gives the right question or a clear error,
// never a wrong question without a word

const [TEXT, ...REST] = Q.split('\n')
const rest = lines(REST.join('\n'))
const END = lines(REST.slice(4).join('\n'))
const OPTIONS = ['سنة', 'فرض', 'مكروهة', 'مباحة']
const lettered = (texts: string[], list = 2) => texts.map((x) => p(x && r(x), num(list))).join('')
const look = (rpr: string) => p(r('ما حكم ') + r('النية؟', `<w:rPr>${rpr}</w:rPr>`)) + rest
const field = (code: string, result = '') => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve">${code}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${result}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
const table = (...cells: string[]) => `<w:tbl><w:tr>${cells.map((c) => `<w:tc>${c}</w:tc>`).join('')}</w:tr></w:tbl>`

describe('layout of the page', () => {
  it('everything in a table: no question, and the table is shown', async () =>
    expect(await read(table(lines(Q)))).toEqual([{ kind: 'other', text: '', object: true }]))
  it('only the options in a table', async () => expect(await one(t(TEXT) + table(lines('أ) سنة\nب) فرض'), lines('ج) مكروهة\nد) مباحة')) + END)).toContain('object'))
  it('tabs and fixed spaces', async () => {
    expect(await one(lines(Q.replaceAll(') ', ')\t').replace('الإجابة: ', 'الإجابة\u00a0:\u202f')))).toBe(GOOD)
    expect(await one(lines(Q.replaceAll('\n', '\n\t\u00a0').replaceAll(') ', '\u00a0)\u00a0')))).toBe(GOOD)
  })
  it.each([
    ['two options on one line', 'أ) سنة\t\tب) فرض\nج) مكروهة\t\tد) مباحة'], ['all options on one line', 'أ) سنة  ب) فرض  ج) مكروهة  د) مباحة'],
    ['a fifth option behind the fourth', 'أ) سنة\nب) فرض\nج) مكروهة\nد) مباحة\tهـ) واجب'],
  ])('%s', async (_, options) => expect(await one(lines([TEXT, options, ...REST.slice(4)].join('\n')))).toContain('notFourOptions'))
  it('a Hijri year in an option is no fifth option', async () =>
    expect(await one(lines(Q.replace('مباحة', 'مباحة (كتاب من سنة 150 هـ) عند الجمهور')))).not.toContain('notFourOptions'))
  it('answer and difficulty on one line', async () => expect(await one(lines(Q.replace('\nالصعوبة', '\tالصعوبة')))).toContain('answerNotOneLetter'))
  it('a page break between two questions in one paragraph', async () => {
    const both = p(r('الصعوبة: سهل') + '<w:r><w:br w:type="page"/></w:r>' + r(TEXT))
    expect((await questions(lines(Q.replace('\nالصعوبة: سهل', '')) + both + rest)).map(show)).toEqual([GOOD, GOOD])
  })
  it('a page break at the end of a paragraph is no empty line', async () =>
    expect(await one(p(r('ما حكم') + '<w:r><w:br w:type="page"/></w:r>') + t('النية؟') + rest)).toBe(GOOD.replace('حكم ', 'حكم\n')))
  it('a line break of the file inside a text is a space', async () =>
    expect(await one(p('<w:r><w:t>ما حكم\r\nالنية؟</w:t></w:r>') + rest)).toBe(GOOD))
})

describe('letters', () => {
  /** Isolated forms, as programs copy them out of a PDF */
  const FORMS: Record<string, string> = { ا: '\uFE8D', إ: '\uFE87', أ: '\uFE83', ب: '\uFE8F', ج: '\uFE9D', د: '\uFEA9', ة: '\uFE93', ل: '\uFEDD', ص: '\uFEB9', ع: '\uFEC9', و: '\uFEED', س: '\uFEB1', ه: '\uFEE9', ':': ':' }
  const old = (text: string) => [...text].map((c) => FORMS[c] ?? c).join('')
  it('old presentation letters in the parts', async () => {
    const file = Q.replace(/^[أبجد]\)/gm, old).replace('الإجابة: ب', old('الإجابة: ب')).replace('الصعوبة: سهل', old('الصعوبة: سهل'))
    expect(await one(lines(file))).toBe(GOOD)
    expect(await one(lines(Q.replace('الإجابة', '\uFE8D\uFEF9\uFE9F\uFE8E\uFE91\uFE94')))).toBe(GOOD) // With lam-alef as one letter
  })
  it('stay as they are in the text', async () =>
    expect(await one(lines(Q.replace('سنة', '\uFEB3\uFEE8\uFE94')))).toBe(GOOD.replace('سنة', '\uFEB3\uFEE8\uFE94')))
  it('alef and hamza as two signs', async () => expect(await one(lines(Q.replace(/^أ\)/m, 'ا\u0654)')))).toBe(GOOD))
})

describe('lines that almost look right', () => {
  const next = `\n${Q}` // Directly behind it, so a line that is not recognized would enter the next question
  it.each([
    ['الصعوبة سهل'], ['الصعوبة ـ سهل'], ['مستوى الصعوبة: سهل'], ['درجة الصعوبة: صعب'], ['المستوى: متوسط'], ['صعوبة السؤال: سهلة'], ['سهل'], ['(صعب)'],
  ])('difficulty: %s', async (line) => {
    const all = (await questions(lines(Q.replace('الصعوبة: سهل', line) + next))).map(show)
    expect(all).toEqual([expect.stringContaining('badDifficulty'), GOOD])
  })
  it.each([['الإجابة ب'], ['الجواب: ب'], ['الجواب الصحيح: ب'], ['الإجابة الصحيحة هي ب'], ['الحل: (ب)'], ['Answer: ب'], ['الإجابة ـ ب']])(
    'answer: %s', async (line) => {
      for (const file of [Q.replace('الإجابة: ب', line), Q.replace(/الإجابة: ب\n(.*)/, `$1\n${line}`)]) {
        const all = (await questions(lines(file + next))).map(show)
        expect(all).toEqual([expect.stringContaining('noAnswer'), GOOD])
      }
    })
  it.each(['الإجابة عن دعوة الوليمة ما حكمها؟', 'ما مخرج حرف الباء', 'ما مخرج حرف ب', 'المستوى الأول من الترتيل ما اسمه؟', 'سهل بن سعد من هو؟', 'الحل والحرمة ما الفرق بينهما؟'])(
    'a question that begins or ends like that: %s', async (text) =>
      expect((await questions(lines(`${Q}\n${Q.replace(TEXT, text)}`))).map(show)).toEqual([GOOD, GOOD.replace(TEXT, text)]))
})

describe('automatic numbering', () => {
  it('an empty line with a letter counts, because Word shows the letters behind it', async () => {
    expect(await one(t(TEXT) + lettered(['سنة', '', 'فرض', 'مكروهة', 'مباحة']) + END)).toMatch(/notFourOptions.*optionEmpty1|optionEmpty1.*notFourOptions/)
    expect(await one(t(TEXT) + lettered(['سنة', '', 'مكروهة', 'مباحة']) + END)).toContain('optionEmpty1')
    expect((await questions((t(TEXT) + lettered([...OPTIONS, '']) + END).repeat(2))).map(show)).toEqual([GOOD, GOOD])
  })
  it('a list that takes its letters from a list style', async () => {
    const numbering = NUMBERING.replace('</w:numbering>', `<w:abstractNum w:abstractNumId="8"><w:numStyleLink w:val="Abjad"/></w:abstractNum><w:abstractNum w:abstractNumId="9"><w:styleLink w:val="Abjad"/>${level(0, 'arabicAbjad', '%1)')}</w:abstractNum><w:num w:numId="8"><w:abstractNumId w:val="8"/></w:num><w:num w:numId="9"><w:abstractNumId w:val="9"/></w:num></w:numbering>`)
    const styles = STYLES.replace('</w:styles>', '<w:style w:type="numbering" w:styleId="Abjad"><w:pPr><w:numPr><w:numId w:val="9"/></w:numPr></w:pPr></w:style></w:styles>')
    expect(await one(t(TEXT) + lettered(OPTIONS, 8) + END, { 'word/numbering.xml': numbering, 'word/styles.xml': styles })).toBe(GOOD)
  })
  it('the letter of a deleted line does not go to the next line', async () => {
    const deleted = `<w:p><w:pPr>${num(2)}<w:rPr><w:del w:id="1"/></w:rPr></w:pPr><w:del w:id="2"><w:r><w:delText>قديم</w:delText></w:r></w:del></w:p>`
    expect((await questions(lines(Q) + deleted + lines(Q))).map(show)).toEqual([GOOD, GOOD])
  })
  it('a number of Word inside the text would be lost: a note', async () => {
    const list = p(r('الوضوء'), num(1)) + p(r('الغسل'), num(1))
    expect(await one(t('أي مما يأتي عبادة؟') + list + rest)).toBe(`${GOOD.replace(TEXT, 'أي مما يأتي عبادة؟\nالوضوء\nالغسل')}|extraLine`)
    expect(await one(p(r(TEXT), num(1)) + REST.map((x) => p(r(x), num(1))).join(''))).toBe(GOOD) // Every line has a number
  })
  it('Latin letters of Google Docs', async () => expect(await one(t(TEXT) + lettered(OPTIONS, 3) + END)).toContain('notFourOptions'))
})

describe('a line that is perhaps not part of the question', () => {
  const NOTE = '|extraLine'
  it('a title above a typed or automatic number', async () => {
    expect(await one(lines(`كتاب الطهارة\n1. ${Q}`))).toBe(`كتاب الطهارة\n1. ${GOOD}${NOTE}`)
    expect(await one(t('كتاب الطهارة') + p(r(TEXT), num(1)) + rest)).toBe(`كتاب الطهارة\n${GOOD}${NOTE}`)
  })
  it('a source behind the answer goes into the next question', async () =>
    expect((await questions(lines(`1. ${Q}\nالمرجع: ص 12\n٢. ${Q}`))).map(show)).toEqual([GOOD, `المرجع: ص 12\n٢. ${GOOD}${NOTE}`]))
  it('a line behind an option', async () =>
    expect(await one(lines(Q.replace('مباحة', 'مباحة\nالمرجع: ص 12')))).toBe(`${GOOD.replace('مباحة', 'مباحة\nالمرجع: ص 12')}${NOTE}`))
  it('nothing for a text of several lines without numbers', async () =>
    expect(await one(lines(Q.replace(TEXT, `اقرأ ثم أجب:\n${TEXT}`)))).toBe(`اقرأ ثم أجب:\n${GOOD}`))
})

describe('looks that change the meaning', () => {
  it.each([
    ['color behind words in Google Docs', '<w:shd w:val="clear" w:fill="ffff00"/>'], ['a line through words', '<w:strike/>'],
    ['two lines through words', '<w:dstrike w:val="1"/>'], ['small raised signs', '<w:vertAlign w:val="superscript"/>'],
  ])('%s: a note', async (_, rpr) => expect(await one(look(rpr))).toBe(`${GOOD}|marked`))
  it.each([
    ['no color', '<w:shd w:val="clear" w:fill="auto"/>'], ['white', '<w:shd w:val="clear" w:fill="FFFFFF"/>'], ['no line', '<w:strike w:val="0"/>'],
    ['normal line', '<w:vertAlign w:val="baseline"/>'], ['bold and color', '<w:b/><w:color w:val="C00000"/>'],
  ])('%s: nothing', async (_, rpr) => expect(await one(look(rpr))).toBe(GOOD))
  it('an underline of the standard style', async () => {
    const styles = STYLES.replace('</w:styles>', '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:rPr><w:u w:val="single"/></w:rPr></w:style></w:styles>')
    expect(await one(lines(Q), { 'word/styles.xml': styles })).toBe(`${GOOD}|marked`)
  })
})

describe('content that is no text', () => {
  it.each([
    ['a fraction as a field', p(r(TEXT) + field(' EQ \\f(1;2) ')), 'object'], ['a sign as a field', p(r(TEXT) + field('SYMBOL 74 \\f Wingdings', r('J'))), 'unreadable'],
    ['a file inside the file', `${t(TEXT)}<w:altChunk r:id="rId9"/>`, 'object'],
  ])('%s', async (_, body, problem) => expect(await one(body + rest)).toContain(problem))
  it('an emoji, which newer versions of Word write as a sign with a replacement beside it', async () => {
    const emoji = `<w:r><mc:AlternateContent xmlns:w16se="http://schemas.microsoft.com/office/word/2015/wordml/symex"><mc:Choice Requires="w16se"><w16se:symEx w16se:font="Segoe UI Emoji" w16se:char="1F54C"/></mc:Choice><mc:Fallback><w:t>🕌</w:t></mc:Fallback></mc:AlternateContent></w:r>`
    expect(await one(p(r(`${TEXT} `) + emoji) + rest)).toContain('unreadable')
  })
  it('a text box around the question', async () => {
    const box = `<w:r><w:pict><v:textbox><w:txbxContent>${lines(Q)}</w:txbxContent></v:textbox></w:pict></w:r>`
    expect(await read(p(box))).toEqual([{ kind: 'other', text: '', object: true }])
  })
  it('content controls, and a page background', async () => {
    const control = `<w:sdt><w:sdtPr><w:rPr><w:del/><w:u w:val="single"/></w:rPr><w:text/></w:sdtPr><w:sdtContent>${lines(Q)}</w:sdtContent></w:sdt>`
    expect(await one(control)).toBe(GOOD)
    const background = documentXml(lines(Q)).replace('<w:body>', '<w:background><w:drawing/></w:background><w:body>')
    expect(await one('', { 'word/document.xml': background })).toBe(GOOD)
  })
})

it('Word Online: parts with a number in their name', async () => {
  const { 'word/document.xml': main, 'word/numbering.xml': numbering, 'word/styles.xml': styles, ...others } = docxParts(t(TEXT) + lettered(OPTIONS) + END)
  const kind = (name: string) => `application/vnd.openxmlformats-officedocument.wordprocessingml.${name}+xml`
  const file = zip({
    ...others, 'word/document2.xml': main, 'word/numbering2.xml': numbering, 'word/styles2.xml': styles,
    '[Content_Types].xml': types(undefined, `<Override PartName="/word/glossary/numbering.xml" ContentType="${kind('numbering')}"/><Override PartName="/word/numbering2.xml" ContentType="${kind('numbering')}"/><Override PartName="/word/styles2.xml" ContentType="${kind('styles')}"/>`).replace('/word/document.xml', '/word/document2.xml'),
  })
  const result = await readDocx(file)
  if (!result.success) throw new Error(result.error)
  expect(await parseQuestions(result.data)).toMatchObject([{ problems: [], correct: 1 }])
})

// A file that another program made, not our own builder. textutil is only on macOS
it.runIf(process.platform === 'darwin')('a file of macOS textutil, and its old .doc', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'docx-'))
  try {
    const paragraphs = `${Q}\n${Q.replace('النية', 'إِنَّمَا ﷺ')}`.split('\n').map((l) => `<p>${l}</p>`).join('')
    writeFileSync(path.join(dir, 'a.html'), `<html><head><meta charset="utf-8"></head><body dir="rtl">${paragraphs}</body></html>`)
    for (const format of ['docx', 'doc']) execFileSync('textutil', ['-convert', format, 'a.html'], { cwd: dir })
    const result = await readDocx(readFileSync(path.join(dir, 'a.docx')))
    if (!result.success) throw new Error(result.error)
    const items = await parseQuestions(result.data)
    expect(items.map((i) => (i.kind === 'question' ? [i.text, i.problems.length, i.correct] : i)))
      .toEqual([['ما حكم النية؟', 0, 1], ['ما حكم إِنَّمَا ﷺ؟', 0, 1]])
    expect(await readDocx(readFileSync(path.join(dir, 'a.doc')))).toEqual({ success: false, error: expect.stringContaining('notDocx') })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
