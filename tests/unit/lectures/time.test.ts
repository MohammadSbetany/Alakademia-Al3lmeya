import { describe, expect, it } from 'vitest'
import { hebronNow, type Now } from '@/lib/academics/calendar'
import {
  defaultPeriod, hasEnded, hasStarted, overlap, recordingRefused, weeklySlots, type Slot, type WeeklyTime,
} from '@/lib/lectures/time'

/** 'YYYY-MM-DD HH:MM-HH:MM' */
function slot(text: string): Slot {
  const [day, times] = text.split(' ')
  const [start, end] = times.split('-')
  return { day, start, end }
}
const now = (instant: string) => hebronNow(new Date(instant))

describe('when attendance may be recorded', () => {
  const lecture = slot('2026-12-20 10:00-11:00') // Winter: UTC+2

  it.each([
    ['one millisecond before the start', '2026-12-20T07:59:59.999Z', 'lectures.notStarted', 'lectures.notStarted'],
    ['at the start', '2026-12-20T08:00:00.000Z', null, null],
    ['after the end of the lecture', '2026-12-20T12:00:00.000Z', null, null],
    ['in the last millisecond of the day', '2026-12-20T21:59:59.999Z', null, null],
    ['at midnight', '2026-12-20T22:00:00.000Z', 'lectures.dayEnded', null],
    ['a year later', '2027-12-20T08:30:00.000Z', 'lectures.dayEnded', null],
    ['at the same time a day earlier', '2026-12-19T08:30:00.000Z', 'lectures.notStarted', 'lectures.notStarted'],
  ])('%s', (_case, instant, teacher, admin) => {
    expect(recordingRefused(lecture, 'TEACHER', now(instant))).toBe(teacher)
    expect(recordingRefused(lecture, 'ADMIN', now(instant))).toBe(admin)
  })

  it('follows the new date of a lecture that was moved', () => {
    const at = now('2026-12-21T09:00:00Z')
    expect(recordingRefused(lecture, 'TEACHER', at)).toBe('lectures.dayEnded')
    expect(recordingRefused({ ...lecture, day: '2026-12-21' }, 'TEACHER', at)).toBeNull()
    expect(recordingRefused({ ...lecture, day: '2026-12-22' }, 'ADMIN', at)).toBe('lectures.notStarted')
  })

  it('knows the end of the lecture itself', () => {
    expect(hasEnded(lecture, now('2026-12-20T08:59:59.999Z'))).toBe(false)
    expect(hasEnded(lecture, now('2026-12-20T09:00:00Z'))).toBe(true)
  })
})

describe('the clock changes of 2026', () => {
  const MINUTE = 60_000
  const HOUR = 60 * MINUTE

  it.each([
    ['2026-03-28', Date.UTC(2026, 2, 28, 0)],
    ['2026-10-24', Date.UTC(2026, 9, 23, 23)],
  ])('on %s a lecture starts, ends and its day ends when the clock shows it', (day, change) => {
    // The clock really changes at this moment
    const offsets = [change - MINUTE, change].map((t) => Date.parse(`${clock(t).replace(' ', 'T')}:00Z`) - t)
    expect(offsets[0]).not.toBe(offsets[1])

    const lecture = { day, start: '08:00', end: '09:30' }
    const first = (reached: (n: Now) => boolean) => {
      for (let t = change - 30 * HOUR; ; t += MINUTE) if (reached(hebronNow(new Date(t)))) return clock(t)
    }
    expect(first((n) => hasStarted(lecture, n))).toBe(`${day} 08:00`)
    expect(first((n) => hasEnded(lecture, n))).toBe(`${day} 09:30`)
    const dayAfter = new Date(Date.parse(`${day}T00:00:00Z`) + 24 * HOUR).toISOString().slice(0, 10)
    const ended = (n: Now) => recordingRefused(lecture, 'TEACHER', n) === 'lectures.dayEnded'
    expect(first(ended)).toBe(`${dayAfter} 00:00`)
  })

  const clock = (t: number) => {
    const { day, time } = hebronNow(new Date(t))
    return `${day} ${time}`
  }
})

it('a new clock rule moves a stored UTC moment, not a stored day and time', () => {
  // Amman keeps summer time all year: the same as a new rule that Hebron does not change back in winter
  const clockOf = (timeZone: string, instant: Date) =>
    new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' }).format(instant)
  const asMoment = new Date('2030-01-10T08:00:00Z')
  expect(clockOf('Asia/Hebron', asMoment)).toBe('10:00')
  expect(clockOf('Asia/Amman', asMoment)).toBe('11:00')

  // The stored text still says 10:00, and the lecture starts when the new clock shows it
  const lecture = slot('2030-01-10 10:00-11:00')
  const newRule = (instant: string): Now => ({ day: '2030-01-10', time: clockOf('Asia/Amman', new Date(instant)) })
  expect(hasStarted(lecture, newRule('2030-01-10T06:59:00Z'))).toBe(false)
  expect(hasStarted(lecture, newRule('2030-01-10T07:00:00Z'))).toBe(true)
})

describe('overlap', () => {
  const lecture = slot('2030-10-05 10:00-11:00')
  it.each([
    ['ends when it starts', '2030-10-05 09:00-10:00', false],
    ['starts when it ends', '2030-10-05 11:00-12:00', false],
    ['shares the first minute', '2030-10-05 09:00-10:01', true],
    ['shares the last minute', '2030-10-05 10:59-12:00', true],
    ['is inside it', '2030-10-05 10:15-10:30', true],
    ['is around it', '2030-10-05 09:00-12:00', true],
    ['is the same', '2030-10-05 10:00-11:00', true],
    ['is on another day', '2030-10-06 10:00-11:00', false],
  ])('one that %s: %s', (_case, other, expected) => {
    expect(overlap(lecture, slot(other))).toBe(expected)
    expect(overlap(slot(other), lecture)).toBe(expected)
  })
})

describe('defaultPeriod', () => {
  const semester = { start: '2030-09-01', end: '2031-01-15' }
  it.each([
    ['before the semester', '2030-08-20', '2030-09-01'],
    ['on its first day', '2030-09-01', '2030-09-01'],
    ['during the semester', '2030-11-07', '2030-11-07'],
    ['on its last day', '2031-01-15', '2031-01-15'],
    ['after the semester', '2031-01-16', '2030-09-01'],
  ])('%s', (_case, today, start) => {
    expect(defaultPeriod(semester, today)).toEqual({ start, end: '2031-01-15' })
  })
})

describe('weeklySlots', () => {
  const SUNDAY: WeeklyTime = { weekday: 0, start: '10:00', end: '11:00' }
  const TUESDAY: WeeklyTime = { weekday: 2, start: '08:00', end: '09:00' }
  const october = { start: '2030-10-01', end: '2030-10-13' }

  it('gives every date of the period in order, also its first and last day', () => {
    expect(weeklySlots([SUNDAY, TUESDAY], october, [])).toEqual({
      create: [
        slot('2030-10-01 08:00-09:00'), slot('2030-10-06 10:00-11:00'), slot('2030-10-08 08:00-09:00'),
        slot('2030-10-13 10:00-11:00'),
      ],
      exists: [],
    })
  })

  it('sorts two times of one weekday, and crosses both clock changes and the end of a year', () => {
    const times = [{ weekday: 6, start: '12:00', end: '13:00' }, { weekday: 6, start: '08:00', end: '09:00' }]
    const slots = weeklySlots(times, { start: '2026-03-21', end: '2027-01-02' }, [])
    if ('error' in slots) throw new Error(slots.error)
    expect(slots.create).toHaveLength(84) // 42 Saturdays
    expect(slots.create.slice(2, 4)).toEqual([slot('2026-03-28 08:00-09:00'), slot('2026-03-28 12:00-13:00')])
    expect(slots.create.at(-1)).toEqual(slot('2027-01-02 12:00-13:00'))
  })

  it('lists the ones that exist apart, compared by day and start', () => {
    const existing = [slot('2030-10-06 10:00-10:30'), slot('2030-10-08 08:30-09:00')]
    expect(weeklySlots([SUNDAY, TUESDAY], { start: '2030-10-02', end: '2030-10-08' }, existing)).toEqual({
      create: [slot('2030-10-08 08:00-09:00')],
      exists: [slot('2030-10-06 10:00-11:00')],
    })
    // 3.7
    const all = weeklySlots([SUNDAY], { start: '2030-10-02', end: '2030-10-08' }, existing)
    expect(all).toEqual({ error: 'lectures.nothingNew' })
    expect(weeklySlots([SUNDAY], { start: '2030-10-07', end: '2030-10-12' }, [])).toEqual({ error: 'lectures.nothingNew' })
  })

  it('accepts 200 new lectures and refuses 201. Existing ones do not count', () => {
    const daily = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '10:00', end: '11:00' }))
    const lastDay = { 200: '2030-07-19', 201: '2030-07-20' } // From January 1
    const count = (end: string, existing: Slot[] = []) => {
      const slots = weeklySlots(daily, { start: '2030-01-01', end }, existing)
      return 'error' in slots ? slots.error : slots.create.length
    }
    expect(count(lastDay[200])).toBe(200)
    expect(count(lastDay[201])).toBe('lectures.tooMany')
    expect(count(lastDay[201], [slot('2030-05-05 10:00-11:00')])).toBe(200)
    expect(count('9999-12-31')).toBe('lectures.tooMany')
  })

  it.each<[string, WeeklyTime[], string, string]>([
    ['no weekly time', [], '2030-10-13', 'lectures.timesRequired'],
    ['a time without a start', [SUNDAY, { ...TUESDAY, start: '' }], '2030-10-13', 'lectures.timesRequired'],
    ['a time without an end', [{ ...SUNDAY, end: '' }], '2030-10-13', 'lectures.timesRequired'],
    ['no last date', [SUNDAY], '', 'lectures.timesRequired'],
    ['an end that is the start', [SUNDAY, { ...TUESDAY, end: '08:00' }], '2030-10-13', 'lectures.endBeforeStart'],
    ['an end before the start', [{ ...SUNDAY, end: '09:00' }], '2030-10-13', 'lectures.endBeforeStart'],
    ['two times with the same start', [SUNDAY, { ...SUNDAY, end: '12:00' }], '2030-10-13', 'lectures.alreadyExists'],
    ['a last date before the first', [SUNDAY], '2030-09-30', 'academics.endBeforeStart'],
  ])('refuses %s', (_case, times, end, error) => {
    expect(weeklySlots(times, { ...october, end }, [])).toEqual({ error })
  })
})
