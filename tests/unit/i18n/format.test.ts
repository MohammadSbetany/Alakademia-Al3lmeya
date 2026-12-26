import { describe, expect, it } from 'vitest'
import { formatDate, formatDateTime, formatTime } from '@/lib/i18n'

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
