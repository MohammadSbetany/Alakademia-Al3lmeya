import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatDate, formatDateTime, formatDay, formatSlot, formatTime, formatWeekday } from '@/lib/i18n'

const utc = (value: string) => new Date(value)

describe('dates and times in Hebron', () => {
  it('adds 2 hours in winter', () => {
    expect(formatDateTime(utc('2027-01-15T10:05:00Z'))).toBe('15 كانون الثاني 2027 في 12:05 م')
    expect(formatTime(utc('2027-01-15T06:05:00Z'))).toBe('8:05 ص')
  })

  it('adds 3 hours in summer', () => {
    expect(formatDateTime(utc('2027-07-15T10:05:00Z'))).toBe('15 تموز 2027 في 1:05 م')
    expect(formatTime(utc('2027-07-15T06:05:00Z'))).toBe('9:05 ص')
  })

  it('changes the date at Hebron midnight, not at UTC midnight, in winter', () => {
    expect(formatDateTime(utc('2026-12-31T21:59:00Z'))).toBe('31 كانون الأول 2026 في 11:59 م')
    expect(formatDateTime(utc('2026-12-31T22:00:00Z'))).toBe('1 كانون الثاني 2027 في 12:00 ص')
    expect(formatDate(utc('2026-12-31T22:00:00Z'))).toBe('1 كانون الثاني 2027')
  })

  it('changes the date at Hebron midnight in summer', () => {
    expect(formatDateTime(utc('2027-07-14T20:59:00Z'))).toBe('14 تموز 2027 في 11:59 م')
    expect(formatDateTime(utc('2027-07-14T21:00:00Z'))).toBe('15 تموز 2027 في 12:00 ص')
  })

  it('shows noon as 12 in the afternoon', () => {
    expect(formatTime(utc('2027-07-15T09:00:00Z'))).toBe('12:00 م')
  })
})

describe('the day and times of a lecture', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('are shown as they are written, with 0123 digits and 12 hours', () => {
    expect(formatDay('2030-10-05')).toBe('5 تشرين الأول 2030')
    expect(formatWeekday('2030-10-05')).toBe('السبت')
    expect(formatSlot({ start: '10:00', end: '13:30' })).toBe('10:00 ص – 1:30 م')
    expect(formatSlot({ start: '00:05', end: '12:00' })).toBe('12:05 ص – 12:00 م')
  })

  it.each(['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Asia/Hebron'])('are the same on a computer in %s', async (zone) => {
    vi.stubEnv('TZ', zone)
    vi.resetModules()
    const format = await import('@/lib/i18n/format')
    const midnight = new Date(2030, 9, 5)
    expect(midnight.toISOString()).not.toBe('2030-10-05T00:00:00.000Z') // The time zone is really another one
    expect(format.formatDay('2030-10-05')).toBe('5 تشرين الأول 2030')
    expect(format.formatWeekday('2030-10-05')).toBe('السبت')
    expect(format.formatSlot({ start: '00:05', end: '23:59' })).toBe('12:05 ص – 11:59 م')
  })
})
