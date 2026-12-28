import { describe, expect, it } from 'vitest'
import { fromColumn, hebronDay, hebronEndDay, hebronMoment, hebronNow, startOfDay, toColumn } from '@/lib/academics/calendar'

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

describe('hebronMoment', () => {
  it.each([
    ['in summer', '2026-07-01', '09:30', '2026-07-01T06:30:00Z'],
    ['in winter', '2026-12-27', '09:30', '2026-12-27T07:30:00Z'],
    ['at midnight', '2026-07-01', '00:00', '2026-06-30T21:00:00Z'],
    ['in the hour that comes twice: the first one', '2026-10-24', '01:30', '2026-10-23T22:30:00Z'],
    ['in the hour that is skipped: one hour later', '2026-03-28', '02:30', '2026-03-28T00:30:00Z'],
  ])('is the right moment %s', (_case, day, time, moment) => {
    expect(hebronMoment(day, time)).toEqual(new Date(moment))
  })

  it('comes back as the same day and time, on every day of 5 years and in every minute around the clock changes', () => {
    let skipped = 0
    const check = (day: string, time: string) => {
      const moment = hebronMoment(day, time)
      const shown = hebronNow(moment)
      if (shown.day === day && shown.time === time) {
        // The first of two equal hours
        if (hebronNow(new Date(moment.getTime() - 3_600_000)).time === time) throw new Error(`${day} ${time} is the second one`)
        return
      }
      skipped++
      const later = `${String(Number(time.slice(0, 2)) + 1).padStart(2, '0')}${time.slice(2)}`
      expect(shown).toEqual({ day, time: later })
    }
    for (let at = Date.UTC(2026, 0, 1); at < Date.UTC(2031, 0, 1); at += 86_400_000) {
      const day = fromColumn(new Date(at))
      for (const time of ['00:00', '01:30', '02:30', '09:00', '23:59']) check(day, time)
      expect(hebronMoment(day, '00:00')).toEqual(startOfDay(day))
    }
    const beforeMinutes = skipped
    for (const day of ['2026-03-27', '2026-03-28', '2026-03-29', '2026-10-23', '2026-10-24', '2026-10-25']) {
      for (let i = 0; i < 1440; i++) {
        check(day, `${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`)
      }
    }
    expect(skipped - beforeMinutes).toBe(60) // Exactly the hour that does not exist
  })
})

describe('calendar days in the database', () => {
  it('are midnight UTC, and come back unchanged', () => {
    expect(toColumn('2030-02-28')).toEqual(new Date('2030-02-28T00:00:00Z'))
    expect(fromColumn(toColumn('2028-02-29'))).toBe('2028-02-29')
  })
})

describe('hebronEndDay', () => {
  it('gives an end at midnight to the day before, also around the two clock changes', () => {
    for (const [day, before] of [['2026-11-11', '2026-11-10'], ['2027-03-27', '2027-03-26'], ['2027-10-31', '2027-10-30'], ['2027-01-01', '2026-12-31'], ['2028-03-01', '2028-02-29']]) {
      const midnight = hebronMoment(day, '00:00')
      expect([hebronEndDay(midnight), hebronEndDay(new Date(midnight.getTime() + 1)), hebronDay(midnight)]).toEqual([before, day, day])
    }
  })
})
