import { expect, it } from 'vitest'
import { db } from '@/lib/db'
import { hebronNow } from '@/lib/academics/calendar'
import { hasEnded, hasStarted, recordingRefused } from '@/lib/lectures/time'

const show = (zone: string, instant: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' }).format(instant)

it('a new clock rule moves a stored UTC moment, not a stored day and time', async () => {
  // Amman keeps summer time all year since 2022: the same as a new rule that Hebron does not change back in winter
  const planned = { day: '2030-01-10', start: '10:00', end: '11:00' }
  const asMoment = new Date('2030-01-10T08:00:00Z') // 10:00 by the rule of today
  expect(show('Asia/Hebron', asMoment)).toBe('10:00')
  expect(show('Asia/Amman', asMoment)).toBe('11:00') // Wrong after the change of the rule
  const [row] = await db.$queryRaw<{ day: string; start: string }[]>`SELECT ${planned.day}::date::text AS day, to_char(${planned.start}::time, 'HH24:MI') AS start`
  expect(row).toEqual({ day: '2030-01-10', start: '10:00' }) // No time zone takes part
})

it('now at the clock changes of 2026', () => {
  const changes: string[] = []
  let before = ''
  for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 0, 1); t += 3_600_000) {
    const offset = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Hebron', timeZoneName: 'shortOffset' }).format(t).split(', ')[1]
    if (before && offset !== before) changes.push(new Date(t).toISOString())
    before = offset
  }
  expect(changes).toHaveLength(2)
  const [spring, autumn] = changes.map((c) => Date.parse(c))
  const at = (t: number) => { const n = hebronNow(new Date(t)); return `${n.day} ${n.time}` }
  console.log(changes, [spring - 60_000, spring, autumn - 60_000, autumn].map(at))
  // The night before and after: every minute has a day, midnight is 00:00 and not 24:00
  for (const c of [spring, autumn]) for (let t = c - 7_200_000 * 2; t < c + 7_200_000 * 2; t += 60_000) expect(at(t)).toMatch(/^\d{4}-\d\d-\d\d ([01]\d|2[0-3]):[0-5]\d$/)
  // On both days the lecture starts at the time on the clock
  for (const day of [new Date(spring).toISOString().slice(0, 10), new Date(autumn).toISOString().slice(0, 10)]) {
    const l = { day, start: '08:00', end: '09:00' }
    const first = Array.from({ length: 1440 }, (_, i) => Date.parse(`${day}T00:00:00Z`) + i * 60_000).find((t) => hasStarted(l, hebronNow(new Date(t))))!
    expect(at(first)).toBe(`${day} 08:00`)
  }
})

it('6.2 to 6.8 at the edges, by the time of arrival', () => {
  const l = { day: '2026-12-20', start: '10:00', end: '11:00' }
  const now = (s: string) => hebronNow(new Date(s)) // Winter: UTC+2
  expect(recordingRefused(l, 'ADMIN', now('2026-12-20T07:59:59.999Z'))).toBe('lectures.notStarted')
  expect(recordingRefused(l, 'TEACHER', now('2026-12-20T08:00:00Z'))).toBeNull()
  expect(recordingRefused(l, 'TEACHER', now('2026-12-20T21:59:59.999Z'))).toBeNull()
  expect(recordingRefused(l, 'TEACHER', now('2026-12-20T22:00:00Z'))).toBe('lectures.dayEnded')
  expect(recordingRefused(l, 'ADMIN', now('2027-12-20T22:00:00Z'))).toBeNull()
  expect(hasEnded(l, now('2026-12-20T09:00:00Z'))).toBe(true)
  expect(hasEnded(l, now('2026-12-20T08:59:59Z'))).toBe(false)
})
