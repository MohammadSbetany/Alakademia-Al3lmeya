import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatDate, formatDateTime, formatDay, formatSlot, formatTime, formatWeekday } from '@/lib/i18n'

const utc = (value: string) => new Date(value)

describe('dates and times in Hebron', () => {
  it('adds 2 hours in winter', () => {
    expect(formatDateTime(utc('2027-01-15T10:05:00Z'))).toBe('15\u00A0كانون الثاني 2027 في 12:05\u00A0م')
    expect(formatTime(utc('2027-01-15T06:05:00Z'))).toBe('8:05\u00A0ص')
  })

  it('adds 3 hours in summer', () => {
    expect(formatDateTime(utc('2027-07-15T10:05:00Z'))).toBe('15\u00A0تموز 2027 في 1:05\u00A0م')
    expect(formatTime(utc('2027-07-15T06:05:00Z'))).toBe('9:05\u00A0ص')
  })

  it('changes the date at Hebron midnight, not at UTC midnight, in winter', () => {
    expect(formatDateTime(utc('2026-12-31T21:59:00Z'))).toBe('31\u00A0كانون الأول 2026 في 11:59\u00A0م')
    expect(formatDateTime(utc('2026-12-31T22:00:00Z'))).toBe('1\u00A0كانون الثاني 2027 في 12:00\u00A0ص')
    expect(formatDate(utc('2026-12-31T22:00:00Z'))).toBe('1\u00A0كانون الثاني 2027')
  })

  it('changes the date at Hebron midnight in summer', () => {
    expect(formatDateTime(utc('2027-07-14T20:59:00Z'))).toBe('14\u00A0تموز 2027 في 11:59\u00A0م')
    expect(formatDateTime(utc('2027-07-14T21:00:00Z'))).toBe('15\u00A0تموز 2027 في 12:00\u00A0ص')
  })

  it('shows noon as 12 in the afternoon', () => {
    expect(formatTime(utc('2027-07-15T09:00:00Z'))).toBe('12:00\u00A0م')
  })
})

describe('the day and times of a lecture', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('are shown as they are written, with 0123 digits and 12 hours', () => {
    expect(formatDay('2030-10-05')).toBe('5\u00A0تشرين الأول 2030')
    expect(formatWeekday('2030-10-05')).toBe('السبت')
    expect(formatSlot({ start: '10:00', end: '13:30' })).toBe('10:00\u00A0ص – 1:30\u00A0م')
    expect(formatSlot({ start: '00:05', end: '12:00' })).toBe('12:05\u00A0ص – 12:00\u00A0م')
  })

  it.each(['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Asia/Hebron'])('are the same on a computer in %s', async (zone) => {
    vi.stubEnv('TZ', zone)
    vi.resetModules()
    const format = await import('@/lib/i18n/format')
    const midnight = new Date(2030, 9, 5)
    expect(midnight.toISOString()).not.toBe('2030-10-05T00:00:00.000Z') // The time zone is really another one
    expect(format.formatDay('2030-10-05')).toBe('5\u00A0تشرين الأول 2030')
    expect(format.formatWeekday('2030-10-05')).toBe('السبت')
    expect(format.formatSlot({ start: '00:05', end: '23:59' })).toBe('12:05\u00A0ص – 11:59\u00A0م')
  })
})
