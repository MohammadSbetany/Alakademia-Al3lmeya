import type { Warning } from '@/lib/academics/warnings'
import { messages, type MessageKey } from '@/lib/i18n'
import { isUsualIdNumber, isUsualPhoneNumber, normalizeIdNumber, normalizePhoneNumber } from '@/lib/security/normalize'
import { checkNewAccount, numberWarnings, type AccountFieldErrors } from './form-rules'

// Reads the lines that admin copies from a spreadsheet. The browser makes the preview with it, and the server reads the
// same text again. It has no rules of its own for names and numbers: those are in form-rules.ts.

export const MAX_PASTED_ACCOUNTS = 300
export const MAX_PASTE_LENGTH = 60_000
/** Longer than three real values. It also keeps the time short that the patterns below need */
const MAX_LINE_LENGTH = 1_000

/** What a browser gets back about the creation: numbers of lines, and never what is in them */
export type ManyCreated = {
  created: number[]
  /** These have an ID number that has an account already */
  taken: number[]
}

export type NumberField = 'phoneNumber' | 'idNumber'

export type PastedLine = {
  /** Counted from 1, with the empty lines, as in the text */
  line: number
  raw: string
  /** As typed. Null when the line does not have three columns */
  values: { fullName: string; phoneNumber: string; idNumber: string } | null
  mistakes: AccountFieldErrors
  /** What admin must confirm before the creation (23.1) */
  warnings: Warning[]
  /** Numbers whose first zero the spreadsheet may have dropped (22.14). Nobody but admin can know it */
  zeroLost: NumberField[]
  /** Other lines with this ID number */
  sameIdNumber: number[]
  /** Other lines with this phone number. Allowed: a family can share one */
  samePhoneNumber: number[]
}

export type PastedAccounts = {
  /** Why the text as a whole cannot be used. Then there are no lines */
  mistake: MessageKey | null
  /** The line with the names of the columns */
  header: number | null
  lines: PastedLine[]
}

/** A line that can become an account, as far as the text alone can tell */
export const isRight = (line: PastedLine): line is PastedLine & { values: NonNullable<PastedLine['values']> } =>
  line.values !== null && Object.keys(line.mistakes).length === 0 && line.sameIdNumber.length === 0

export function readPastedAccounts(text: string, role: string): PastedAccounts {
  if (text.length > MAX_PASTE_LENGTH) return refused('accounts.many.tooLong')
  const all = text
    .split(/\r\n|\r|\n/)
    .map((raw, index) => ({ raw, line: index + 1 }))
    .filter(({ raw }) => /[^\s,\u060c]/.test(raw))
  const header = all[0] && isHeader(valuesOf(all[0].raw)) ? all.shift()!.line : null
  if (all.length === 0) return refused('accounts.many.empty')
  if (all.length > MAX_PASTED_ACCOUNTS) return refused('accounts.many.tooMany')

  const lines = all.map(({ raw, line }): PastedLine => {
    const values = valuesOf(raw)
    const mistakes = values ? checkNewAccount({ ...values, role }) : {}
    const phoneNumber = values ? normalizePhoneNumber(values.phoneNumber) : null
    const idNumber = values ? normalizeIdNumber(values.idNumber) : null
    const warnings = numberWarnings({ phoneNumber: phoneNumber ?? undefined, idNumber: idNumber ?? undefined })
    return { line, raw, values, mistakes, warnings, zeroLost: values ? zeroLostIn(values) : [], sameIdNumber: [], samePhoneNumber: [] }
  })
  markSame(lines, 'sameIdNumber', ({ idNumber }) => normalizeIdNumber(idNumber))
  markSame(lines, 'samePhoneNumber', ({ phoneNumber }) => normalizePhoneNumber(phoneNumber))
  return { mistake: null, header, lines }
}

/**
 * A spreadsheet takes 012345678 for a number and copies 12345678, and 599123456 for 0599123456. These have their usual form
 * again with the zeros in front. The number itself never changes: it can also be right as it is.
 */
function zeroLostIn({ phoneNumber, idNumber }: NonNullable<PastedLine['values']>): NumberField[] {
  const lost: NumberField[] = []
  if (isUsualPhoneNumber(normalizePhoneNumber(`0${phoneNumber}`) ?? '')) lost.push('phoneNumber')
  if (['0', '00', '000'].some((zeros) => isUsualIdNumber(normalizeIdNumber(zeros + idNumber) ?? ''))) lost.push('idNumber')
  return lost
}

const refused = (mistake: MessageKey): PastedAccounts => ({ mistake, header: null, lines: [] })

function valuesOf(raw: string): PastedLine['values'] {
  if (raw.length > MAX_LINE_LENGTH) return null
  const tabs = raw.includes('\t')
  const cells = raw.split(tabs ? '\t' : /[,\u060c]/)
  // A copied table can have empty columns at its end
  while (cells.length > 3 && !cells.at(-1)!.trim()) cells.pop()
  if (cells.length < 3 || (tabs && cells.length > 3)) return null

  const [phoneNumber, idNumber] = cells.slice(-2).map(clean)
  // Without tabs the rest is the name, with its own commas
  const fullName = clean(raw.slice(0, cells.slice(0, -2).join(',').length))
  return { fullName, phoneNumber, idNumber }
}

/** Spreadsheets put signs without a shape around a number in an Arabic text, and quotation marks around some values */
const EDGE = '[\\s\\u061c\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ufeff]+'
const EDGES = new RegExp(`^${EDGE}|${EDGE}$`, 'g')

function clean(cell: string): string {
  const value = cell.replace(EDGES, '')
  if (!/^".*"$/.test(value) || value.length < 2) return value
  return value.slice(1, -1).replaceAll('""', '"').replace(EDGES, '')
}

/** Only with the name of a number column in it. Another line without digits is a mistake that admin must see */
const COLUMN_NAME = new RegExp(`${messages.accounts.many.columnWords.join('|')}|phone|mobile|\\bid\\b`, 'i')
const isHeader = (values: PastedLine['values']) =>
  values !== null && !/\p{Nd}/u.test(Object.values(values).join('')) &&
  COLUMN_NAME.test(`${values.phoneNumber} ${values.idNumber}`)

function markSame(
  lines: PastedLine[],
  field: 'sameIdNumber' | 'samePhoneNumber',
  numberOf: (values: NonNullable<PastedLine['values']>) => string | null
) {
  const groups = new Map<string, PastedLine[]>()
  for (const line of lines) {
    const number = line.values && numberOf(line.values)
    if (number) groups.set(number, [...(groups.get(number) ?? []), line])
  }
  for (const group of groups.values()) {
    for (const line of group) line[field] = group.filter((other) => other !== line).map((other) => other.line)
  }
}
