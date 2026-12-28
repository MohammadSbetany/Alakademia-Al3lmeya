import { describe, expect, it } from 'vitest'
import { withoutNames, type Warning } from '@/lib/academics/warnings'
import { readWarning, WARNING_CODES } from '@/lib/continued-warnings/stored-warnings'
import { messages, warningText } from '@/lib/i18n'
import { importsOf, readSource, sourceFiles } from '../source-files'

const slot = { day: '2030-10-05', start: '10:00', end: '11:30' }
/** Every field that a warning can have */
const EVERY = {
  count: 4, semester: 'FIRST', subjects: ['فقه', 'نحو'], subject: 'فقه', other: 'نحو', class: 'صف', teacher: 'معلم', exam: 'امتحان',
  label: 'PASSED', studyYear: 3, days: [slot.day], slots: [slot], date: slot.day, from: slot.day, to: slot.day, total: '90', name: 'مدير',
}

describe('a warning of an audit entry', () => {
  it('has a line, a text and a short name for each code', () => {
    const codes = Object.keys(messages.warning).filter((key) => /^W\d+$/.test(key)).sort()
    expect([...WARNING_CODES].sort()).toEqual(codes)
    expect(Object.keys(messages.continuedWarnings.code).sort()).toEqual(codes)
  })

  it.each(WARNING_CODES)('%s gets its text, and only its own fields', (code) => {
    const read = readWarning({ code, params: { ...EVERY, students: [{ name: 'طالب' }], phone: 'secret' }, studentId: 'secret' })
    expect(read?.code).toBe(code)
    expect(warningText(read!)).not.toMatch(/[{}]|undefined|Invalid/)
    expect(JSON.stringify(read)).not.toMatch(/secret|طالب/)
  })

  it('reads W49 as the entry has it, without names', () => {
    const warning: Warning = { code: 'W49', params: { count: 2, students: [{ name: 'طالب', old: '1', new: '2' }] } }
    expect(readWarning(withoutNames(warning))).toEqual({ code: 'W49', params: { count: 2, students: [] } })
  })

  it.each([null, 'W1', {}, { code: 'W0', params: {} }, { code: 'toString', params: {} }, { code: 'W5' }, { code: 'W19', params: { days: ['x'] } }])(
    'does not fail with %j', (value) => expect(readWarning(value)).toBeNull())
})

it('one file reads the audit log, and it leads only to the page of admin', () => {
  const QUERY = 'lib/db/queries/continued-warnings.ts'
  const DOMAIN = 'lib/continued-warnings/index.ts'
  const CHECK = 'lib/db/queries/data-rules.ts'
  const reading = /auditLog\s*\.\s*(find|count|aggregate|groupBy)|(FROM|JOIN)\s+(public\.)?"?audit_logs/i
  expect(sourceFiles.length).toBeGreaterThan(300)
  expect(sourceFiles.filter((file) => reading.test(readSource(file)))).toEqual([QUERY, CHECK])
  const users = (of: string) => sourceFiles.filter((file) => importsOf(file).includes(of))
  expect(users(QUERY)).toEqual([DOMAIN])
  expect(users(DOMAIN)).toEqual(['app/admin/continued-warnings/page.tsx'])
  // The other file belongs to the command of the operator. No page, action or route can reach it
  expect(users(CHECK)).toEqual(['lib/operations/check-data.ts'])
  expect(users('lib/operations/check-data.ts')).toEqual([])
})
