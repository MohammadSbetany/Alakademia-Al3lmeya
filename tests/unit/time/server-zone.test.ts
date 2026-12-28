import { afterEach, describe, expect, it, vi } from 'vitest'
import { dayBefore, hebronDay, hebronEndDay, hebronMoment, hebronNow, startOfDay } from '@/lib/academics/calendar'
import { toSettings } from '@/lib/exams/input'
import { outsideDays, reachesNextSemester, requestDeadline } from '@/lib/exams/rules'
import { formatDate, formatDateTime, formatDay, formatTime } from '@/lib/i18n/format'
import { recordingRefused, weeklySlots } from '@/lib/lectures/time'

// The site must not care in which time zone its server is. Los Angeles is a day behind Hebron for ten hours, Kiritimati a
// day ahead, and Los Angeles changes its clock on other days

afterEach(() => vi.unstubAllEnvs())

const summer = new Date('2027-10-29T21:00:00Z') // Saturday, October 30, 00:00 in Hebron, some hours before the clock goes back
const night = '2027-10-30' // 02:00 comes back to 01:00 at 23:00 UTC
const settings = (day: string, start: string, end: string) => {
  const { startsAt, endsAt } = toSettings({
    name: null, start: { day, time: start }, end: { day, time: end }, duration: '60', shuffleQuestions: false, shuffleOptions: false,
  })
  return [startsAt!.toISOString(), endsAt!.toISOString()]
}

/** Everything about time that a page or an operation can ask, as text */
const facts = () => ({
  days: [hebronDay(summer), hebronDay(new Date(summer.getTime() - 1)), hebronEndDay(summer), dayBefore('2028-03-01'), dayBefore('2027-01-01')],
  now: [hebronNow(new Date('2027-10-29T22:30:00Z')), hebronNow(new Date('2027-10-29T23:30:00Z'))].map(({ day, time }) => `${day} ${time}`),
  moments: [hebronMoment(night, '01:30'), hebronMoment(night, '02:00'), hebronMoment('2027-03-27', '02:30'), startOfDay('2027-03-28')]
    .map((moment) => moment.toISOString()),
  form: [settings('2027-03-27', '01:00', '04:00'), settings(night, '00:30', '02:30'), settings('2028-02-29', '09:00', '23:59')],
  shown: [
    formatDateTime(new Date('2027-03-26T23:59:00Z')), formatDateTime(new Date('2027-03-27T00:00:00Z')),
    formatDate(new Date('2026-12-31T22:00:00Z')), formatTime(new Date('2026-12-31T21:59:00Z')), formatDay('2028-02-29'),
  ],
  outside: outsideDays({ startsAt: hebronMoment('2027-01-31', '23:59'), endsAt: hebronMoment('2027-06-01', '00:00') }, { start: '2027-02-01', end: '2027-05-31' }),
  next: reachesNextSemester(hebronMoment('2027-02-01', '00:00'), '2027-02-01'),
  deadline: requestDeadline({ type: 'FINAL', endsAt: hebronMoment('2027-10-29', '12:00') }).toISOString(),
  recording: ['23:59', '00:00'].map((time, i) =>
    recordingRefused({ day: '2026-12-31', start: '22:00', end: '23:59' }, 'TEACHER', { day: ['2026-12-31', '2027-01-01'][i], time })),
  // A week on both sides of each clock change, and over the end of February in a leap year
  weekly: [['2027-03-26', '2027-04-04'], ['2027-10-29', '2027-11-07'], ['2028-02-26', '2028-03-05']].map(([start, end]) => {
    const slots = weeklySlots([{ weekday: 6, start: '01:30', end: '02:30' }], { start, end }, [])
    return 'create' in slots && slots.create.map(({ day }) => day)
  }),
})

const expected: ReturnType<typeof facts> = {
  days: ['2027-10-30', '2027-10-29', '2027-10-29', '2028-02-29', '2026-12-31'],
  now: ['2027-10-30 01:30', '2027-10-30 01:30'],
  moments: ['2027-10-29T22:30:00.000Z', '2027-10-30T00:00:00.000Z', '2027-03-27T00:30:00.000Z', '2027-03-27T21:00:00.000Z'],
  form: [
    ['2027-03-26T23:00:00.000Z', '2027-03-27T01:00:00.000Z'], // Two hours: one is missing
    ['2027-10-29T21:30:00.000Z', '2027-10-30T00:30:00.000Z'], // Three hours: one comes twice
    ['2028-02-29T07:00:00.000Z', '2028-02-29T21:59:00.000Z'],
  ],
  shown: [
    '27\u00A0آذار 2027 في 1:59\u00A0ص', '27\u00A0آذار 2027 في 3:00\u00A0ص', '1\u00A0كانون الثاني 2027', '11:59\u00A0م', '29\u00A0شباط 2028',
  ],
  outside: ['2027-01-31'],
  next: false,
  deadline: '2027-10-30T09:00:00.000Z', // 24 hours, although the clock shows 23 hours more only
  recording: [null, 'lectures.dayEnded'],
  weekly: [['2027-03-27', '2027-04-03'], ['2027-10-30', '2027-11-06'], ['2028-02-26', '2028-03-04']],
}

describe('dates and times', () => {
  it.each([
    ['UTC', 0], ['America/Los_Angeles', 480], ['Asia/Tokyo', -540], ['Pacific/Kiritimati', -840], ['Asia/Hebron', -120],
  ])('are the same on a server in %s', (zone, offset) => {
    vi.stubEnv('TZ', zone)
    expect(new Date('2027-01-15T12:00:00Z').getTimezoneOffset()).toBe(offset) // It is really another time zone
    expect(facts()).toEqual(expected)
  })
})
