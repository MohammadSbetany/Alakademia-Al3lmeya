import { describe, expect, it } from 'vitest'
import { isRight, MAX_PASTE_LENGTH, MAX_PASTED_ACCOUNTS, readPastedAccounts } from '@/lib/accounts/paste'

const read = (text: string) => readPastedAccounts(text, 'STUDENT')
const only = (text: string) => {
  const { lines } = read(text)
  expect(lines).toHaveLength(1)
  return lines[0]
}
const MARIAM = { fullName: 'مريم أحمد', phoneNumber: '0599123456', idNumber: '012345678' }

describe('reading a line', () => {
  it.each([
    ['tabs', 'مريم أحمد\t0599123456\t012345678'],
    ['commas', 'مريم أحمد,0599123456,012345678'],
    ['Arabic commas', 'مريم أحمد، 0599123456، 012345678'],
    ['spaces around the values', '  مريم أحمد \t 0599123456\u00a0\t 012345678  '],
    ['empty columns at the end', 'مريم أحمد\t0599123456\t012345678\t\t \t'],
    ['commas at the end', 'مريم أحمد,0599123456,012345678,, '],
    ['quotation marks', '"مريم أحمد"\t"0599123456"\t"012345678"'],
    ['direction marks around the numbers', 'مريم أحمد\t\u202a0599123456\u202c\t\u200e012345678\u200f'],
    ['the mark at the start of a file', '\ufeffمريم أحمد\t0599123456\t012345678'],
  ])('with %s', (_case, text) => {
    const line = only(text)
    expect(line).toMatchObject({ line: 1, raw: text, values: MARIAM, mistakes: {} })
    expect(isRight(line)).toBe(true)
  })

  it('keeps Arabic digits as typed, and accepts them', () => {
    const line = only('مريم أحمد\t٠٥٩٩١٢٣٤٥٦\t۰۱۲۳۴۵۶۷۸')
    expect(line.values).toEqual({ ...MARIAM, phoneNumber: '٠٥٩٩١٢٣٤٥٦', idNumber: '۰۱۲۳۴۵۶۷۸' })
    expect(isRight(line)).toBe(true)
  })

  it.each([
    ['مريم, أحمد\t0599123456\t012345678', 'مريم, أحمد'],
    ['مريم, أحمد، علي,0599123456,012345678', 'مريم, أحمد، علي'],
    ['"مريم, أحمد",0599123456,012345678', 'مريم, أحمد'],
    ['"مريم ""أم علي"""\t0599123456\t012345678', 'مريم "أم علي"'],
  ])('keeps a name with a comma or quotation marks: %s', (text, fullName) => {
    expect(only(text)).toMatchObject({ values: { ...MARIAM, fullName }, mistakes: {} })
  })

  it.each([
    'مريم أحمد', 'مريم أحمد\t0599123456', 'مريم أحمد,0599123456', 'مريم أحمد 0599123456 012345678',
    'مريم أحمد\t0599123456\t012345678\tالخليل', '\tمريم أحمد\t0599123456\t012345678', 'ا'.repeat(1001),
  ])('without three columns is wrong: %s', (text) => {
    const line = only(text)
    expect(line).toMatchObject({ values: null, raw: text })
    expect(isRight(line)).toBe(false)
  })

  it('gives the messages of the form for one account, all of them', () => {
    expect(only('\t123\t12').mistakes).toEqual({
      fullName: 'account.nameInvalid', phoneNumber: 'account.phoneInvalid', idNumber: 'account.idNumberInvalid',
    })
    // Two columns in the wrong order
    expect(only('مريم\t012345678\t0599123456').mistakes).toEqual({ phoneNumber: 'account.phoneInvalid' })
    expect(only('مريم\t0599123456\t12345').mistakes).toEqual({ idNumber: 'account.idNumberInvalid' })
    expect(only('مريم 0599123456\t0599123456\t012345678').mistakes).toEqual({ fullName: 'account.nameInvalid' })
  })
})

describe('a number of another form', () => {
  it.each([
    ['0599123456', '012345678', []],
    ['+962 79 123 4567', '012345678', ['W57']],
    ['0599123456', 'kb 123456', ['W58']],
    ['+962791234567', '1234567890', ['W57', 'W58']],
  ])('gives the warnings of the form for one account: %s, %s', (phoneNumber, idNumber, codes) => {
    const line = only(`مريم\t${phoneNumber}\t${idNumber}`)
    expect(line).toMatchObject({ values: { phoneNumber, idNumber }, mistakes: {}, zeroLost: [] })
    expect(line.warnings.map(({ code }) => code)).toEqual(codes)
    expect(isRight(line)).toBe(true)
  })

  it.each([
    // 012345678, 001234567 and 000123456 as a spreadsheet copies them. They can be saved, so nobody else would notice
    ['0599123456', '12345678', ['idNumber'], true],
    ['0599123456', '١٢٣٤٥٦٧', ['idNumber'], true],
    ['0599123456', '123456', ['idNumber'], true],
    ['599123456', '012345678', ['phoneNumber'], false],
    ['٥٩٩ ١٢٣ ٤٥٦', '12345678', ['phoneNumber', 'idNumber'], false],
    // No zero is missing here
    ['0599123456', '1234567890', [], true],
    ['0599123456', 'A1234567', [], true],
    ['0599123456', '1234', [], false],
    ['59912345', '012345678', [], false],
    ['+599123456', '012345678', [], true],
    ['970599123456', '012345678', [], true],
    ['', '', [], false],
  ])('says where the first zero may be missing, and changes nothing: %s, %s', (phoneNumber, idNumber, lost, right) => {
    const line = only(`مريم\t${phoneNumber}\t${idNumber}\t`)
    expect(line).toMatchObject({ values: { phoneNumber, idNumber }, zeroLost: lost })
    expect(isRight(line)).toBe(right)
  })
})

describe('reading the text', () => {
  it.each(['\n', '\r\n', '\r'])('skips empty lines, and counts them, with the line end %j', (end) => {
    const { lines } = read(['', 'أ\t0599123456\t000000001', ' \t\t', ',,', 'ب\t0599123457\t000000002', ''].join(end))
    expect(lines.map(({ line, values }) => [line, values?.fullName])).toEqual([[2, 'أ'], [5, 'ب']])
    expect(lines.every(isRight)).toBe(true)
  })

  it.each(['الاسم\tرقم الهاتف\tرقم الهوية', 'الاسم,الجوال,الهويه', 'Name\tPhone\tID'])('skips the names of the columns: %s', (names) => {
    const { header, lines } = read(`\n${names}\nأ\t0599123456\t000000001`)
    expect(header).toBe(2)
    expect(lines.map(({ line }) => line)).toEqual([3])
  })

  it('never skips a person: without numbers, or below the first line', () => {
    expect(read('مريم\tلا يوجد\tلا يوجد')).toMatchObject({ header: null, lines: [{ line: 1 }] })
    expect(read('مريم\tهاتف 0599123456\tهوية').header).toBeNull()
    const { header, lines } = read('أ\t0599123456\t000000001\nالاسم\tرقم الهاتف\tرقم الهوية')
    expect(header).toBeNull()
    expect(lines.map(isRight)).toEqual([true, false])
  })

  it('refuses every line with a repeated ID number, however it is written, and only notes a shared phone', () => {
    const { lines } = read([
      'أ\t0599123456\t000000001', 'ب\t0599123457\t٠٠٠٠٠٠٠٠١', 'ج\t+970599123456\t000000003', 'د\t1\t000000001', 'هـ\t1\t12', 'و\t1\t12',
    ].join('\n'))
    expect(lines.map(({ sameIdNumber }) => sameIdNumber)).toEqual([[2, 4], [1, 4], [], [1, 2], [], []])
    expect(lines.map(({ samePhoneNumber }) => samePhoneNumber)).toEqual([[3], [], [1], [], [], []])
    expect(lines.map(isRight)).toEqual([false, false, true, false, false, false])
  })

  it('refuses an empty text and too many lines, but not 300 with the names of the columns', () => {
    const people = (count: number) =>
      Array.from({ length: count }, (_, i) => `أ\t0599123456\t${String(i).padStart(9, '0')}`).join('\n')
    expect(read(' \n\t\n')).toEqual({ mistake: 'accounts.many.empty', header: null, lines: [] })
    expect(read('الاسم\tالهاتف\tالهوية').mistake).toBe('accounts.many.empty')
    const full = read(`الاسم\tالهاتف\tالهوية\n${people(MAX_PASTED_ACCOUNTS)}`)
    expect(full.mistake).toBeNull()
    expect(full.lines.filter(isRight)).toHaveLength(MAX_PASTED_ACCOUNTS)
    expect(read(people(MAX_PASTED_ACCOUNTS + 1))).toEqual({ mistake: 'accounts.many.tooMany', header: null, lines: [] })
    expect(read('ا'.repeat(MAX_PASTE_LENGTH + 1)).mistake).toBe('accounts.many.tooLong')
  })

  it('reads the worst text quickly', () => {
    const start = performance.now()
    // The last one: marks of tashkeel in an order that NFC has to change, minutes for one MB
    for (const sign of [' ', '\u200e', ',', '"', '1', '\u200d', '\u0651\u064e\u0316']) {
      read(`${`${sign.repeat(990 / sign.length)}x\n`.repeat(60)}`)
      read(`${sign.repeat((MAX_PASTE_LENGTH - 3) / sign.length)}x`)
      expect(read(sign.repeat(1_000_000)).mistake).toBe('accounts.many.tooLong')
    }
    expect(performance.now() - start).toBeLessThan(3000)
  })
})
