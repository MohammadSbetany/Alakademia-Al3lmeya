import { describe, expect, it } from 'vitest'
import { fromColumn, hebronDay, hebronNow, startOfDay, toColumn } from '@/lib/academics/calendar'

describe('hebronDay', () => {
  it.each([
    ['just before midnight in summer', '2026-06-30T20:59:59.999Z', '2026-06-30'],
    ['at midnight in summer', '2026-06-30T21:00:00.000Z', '2026-07-01'],
    ['just before midnight in winter', '2027-01-15T21:59:59.999Z', '2027-01-15'],
    ['at midnight in winter', '2027-01-15T22:00:00.000Z', '2027-01-16'],
    ['at the turn of the year', '2026-12-31T22:00:00.000Z', '2027-01-01'],
  ])('%s', (_case, instant, day) => {
    expect(hebronDay(new Date(instant))).toBe(day)
  })
})

describe('hebronNow', () => {
  it.each([
    ['in summer', '2026-07-01T06:30:59.999Z', '2026-07-01', '09:30'],
    ['in winter', '2026-12-27T07:30:00.000Z', '2026-12-27', '09:30'],
    ['at midnight, as 00 and not 24', '2026-06-30T21:00:00.000Z', '2026-07-01', '00:00'],
    ['in the last minute of a day', '2027-01-15T21:59:59.999Z', '2027-01-15', '23:59'],
    ['just before the clock goes forward', '2026-03-27T23:59:59.000Z', '2026-03-28', '01:59'],
    ['just after the clock goes forward', '2026-03-28T00:00:00.000Z', '2026-03-28', '03:00'],
  ])('shows the clock %s', (_case, instant, day, time) => {
    expect(hebronNow(new Date(instant))).toEqual({ day, time })
  })

  it('shows the same hour twice in the night when the clock goes back', () => {
    const times = ['2026-10-23T22:30:00Z', '2026-10-23T23:30:00Z'].map((at) => hebronNow(new Date(at)))
    expect(times).toEqual([times[0], times[0]])
    expect(times[0].day).toBe('2026-10-24')
  })
})

describe('startOfDay', () => {
  it('is 3 hours before UTC in summer and 2 hours in winter', () => {
    expect(startOfDay('2026-07-01')).toEqual(new Date('2026-06-30T21:00:00Z'))
    expect(startOfDay('2027-01-01')).toEqual(new Date('2026-12-31T22:00:00Z'))
  })

  it('makes one day of 23 hours and one of 25 hours in each year, and is right on both', () => {
    for (let year = 2024; year <= 2035; year++) {
      const lengths: number[] = []
      for (let at = Date.UTC(year, 0, 1); at < Date.UTC(year + 1, 0, 1); at += 86_400_000) {
        const [day, next] = [fromColumn(new Date(at)), fromColumn(new Date(at + 86_400_000))]
        const [start, end] = [startOfDay(day), startOfDay(next)]
        expect([hebronDay(start), hebronDay(new Date(end.getTime() - 1))]).toEqual([day, day])
        expect(hebronDay(new Date(start.getTime() - 1))).not.toBe(day)
        lengths.push((end.getTime() - start.getTime()) / 3_600_000)
      }
      expect(lengths.filter((hours) => hours !== 24).sort()).toEqual([23, 25])
    }
  })
})

describe('calendar days in the database', () => {
  it('are midnight UTC, and come back unchanged', () => {
    expect(toColumn('2030-02-28')).toEqual(new Date('2030-02-28T00:00:00Z'))
    expect(fromColumn(toColumn('2028-02-29'))).toBe('2028-02-29')
  })
})
