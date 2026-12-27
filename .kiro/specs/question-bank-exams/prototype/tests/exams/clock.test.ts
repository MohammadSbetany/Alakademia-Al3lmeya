import { expect, it } from 'vitest'
import { hebronMoment, hebronNow, startOfDay } from '@/lib/academics/calendar'

it('Hebron day and time to a moment and back', () => {
  let skipped = 0, checks = 0
  const check = (day: string, time: string) => {
    const m = hebronMoment(day, time), shown = hebronNow(m)
    checks++
    if (shown.day === day && shown.time === time) {
      const earlier = hebronNow(new Date(m.getTime() - 3_600_000))
      expect([day, earlier.time]).not.toEqual([earlier.day, time]) // The first of two equal hours
      return
    }
    skipped++
    expect(shown).toEqual({ day, time: `${String(Number(time.slice(0, 2)) + 1).padStart(2, '0')}${time.slice(2)}` })
  }
  for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2031, 0, 1); t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10)
    for (const time of ['00:00', '01:30', '02:30', '09:00', '23:59']) check(day, time)
    expect(hebronMoment(day, '00:00')).toEqual(startOfDay(day))
  }
  for (const day of ['2026-03-27', '2026-03-28', '2026-03-29', '2026-10-23', '2026-10-24', '2026-10-25'])
    for (let i = 0; i < 1440; i++) check(day, `${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`)
  console.log(`${checks} checks, ${skipped} skipped times`)
  expect(skipped).toBeGreaterThanOrEqual(60)
})
