import { beforeAll, describe, expect, it } from 'vitest'
import { hebronNow } from '@/lib/academics'
import { db } from '@/lib/db'
import { createLectures, previewWeekly, type WeeklyTime } from '@/lib/lectures'
import { at, codes, confirm, klass, member, unchanged, user, year } from '../academics/world'
import { lecture, slot, teach } from './world'

const NOBODY = '00000000-0000-4000-8000-000000000000'
const SUNDAY: WeeklyTime = { weekday: 0, start: '10:00', end: '11:00' }
const TUESDAY: WeeklyTime = { weekday: 2, start: '08:00', end: '09:00' }
const OCTOBER = { from: '2030-10-01', to: '2030-10-13' }

let admin: string
let y: string
beforeAll(async () => {
  admin = await user('ADMIN')
  y = await year(2030)
})

type Input = Parameters<typeof previewWeekly>[1]
/** Shown at 12:00 on this day, and saves nothing */
const preview = (input: Input, today = '2030-09-20') =>
  unchanged(() => previewWeekly(db, input, hebronNow(new Date(`${today}T09:00:00Z`))))
const created = (result: Awaited<ReturnType<typeof preview>>) => {
  if ('error' in result) throw new Error(result.error)
  return result.create.map((l) => [`${l.day} ${l.start}`, l.codes])
}

describe('the weekly preview', () => {
  it('shows each new lecture with its own warnings, and those that exist apart', async () => {
    const [a, b] = [await klass(y, 1, ['فقه@1', 'نحو@1']), await klass(y, 1, ['صرف@1'])]
    const [offeringId, other, taught] = [a.o['فقه@1'], a.o['نحو@1'], b.all[0]]
    const teacher = await user('TEACHER')
    await member(await user('STUDENT'), a, a.all, '2030-09-01')
    for (const id of [offeringId, taught]) await teach(id, teacher)
    await lecture(offeringId, '2030-10-06 10:00-10:30')
    await lecture(offeringId, '2030-10-08 08:30-10:00')
    await lecture(other, '2030-10-08 08:00-09:00')
    await lecture(taught, '2030-10-13 10:30-12:00')
    await lecture(taught, '2030-10-15 07:00-08:00') // Ends when the planned one starts

    const input = { offeringId, times: [SUNDAY, TUESDAY], from: '2030-10-01', to: '2030-10-15' }
    expect(await preview(input, '2030-10-02')).toEqual({
      create: [
        { ...slot('2030-10-01 08:00-09:00'), codes: ['W20'] },
        { ...slot('2030-10-08 08:00-09:00'), codes: expect.toSatisfy((all: string[]) => [...all].sort().join(' ') === 'W21 W23') },
        { ...slot('2030-10-13 10:00-11:00'), codes: ['W22'] },
        { ...slot('2030-10-15 08:00-09:00'), codes: [] },
      ],
      exists: [slot('2030-10-06 10:00-11:00')],
    })
  })

  it('marks the days outside the semester', async () => {
    const input = { offeringId: (await klass(y, 1, ['فقه@1'])).all[0], times: [SUNDAY], from: '2031-01-12', to: '2031-01-20' }
    expect(created(await preview(input))).toEqual([['2031-01-12 10:00', []], ['2031-01-19 10:00', ['W19']]])
  })

  it('gives the errors of the values, and of a period without a new lecture', async () => {
    const offeringId = (await klass(y, 1, ['فقه@1'])).all[0]
    const input = { offeringId, times: [SUNDAY], ...OCTOBER }
    expect(await preview({ ...input, times: [] })).toEqual({ error: 'lectures.timesRequired' })
    expect(await preview({ ...input, from: '' })).toEqual({ error: 'lectures.timesRequired' })
    expect(await preview({ ...input, times: [{ ...SUNDAY, end: '10:00' }] })).toEqual({ error: 'lectures.endBeforeStart' })
    expect(await preview({ ...input, to: '2030-09-30' })).toEqual({ error: 'academics.endBeforeStart' })
    expect(await preview({ ...input, to: '2034-12-31' })).toEqual({ error: 'lectures.tooMany' })
    expect(await preview({ ...input, offeringId: NOBODY })).toEqual({ error: 'academics.staleData' })
    for (const day of ['2030-10-06', '2030-10-13']) await lecture(offeringId, `${day} 10:00-11:00`)
    expect(await preview(input)).toEqual({ error: 'lectures.nothingNew' })
  })

  it('that is old saves nothing wrong', async () => {
    const offeringId = (await klass(y, 1, ['فقه@1'])).all[0]
    const shown = await preview({ offeringId, times: [SUNDAY, TUESDAY], ...OCTOBER })
    if ('error' in shown) throw new Error(shown.error)
    const lectures = shown.create.map(({ day, start, end }) => ({ day, start, end }))
    const save = (today: string, slots = lectures, confirmed: string[] = []) =>
      createLectures(at(admin, today), { offeringId, lectures: slots, confirmed })

    await lecture(offeringId, '2030-10-06 10:00-12:00') // Another admin was faster
    expect(codes(await unchanged(() => save('2030-09-20')))).toBe('lectures.alreadyExists')
    // Without that one, but one of the others has started by now
    const rest = lectures.filter((l) => l.day !== '2030-10-06')
    await confirm('W20', (confirmed) => save('2030-10-01', rest, confirmed))
    expect(await db.lecture.count({ where: { offeringId } })).toBe(4)
  })
})

it('checks 198 lectures against a full schedule in a short time', async () => {
  const names = Array.from({ length: 20 }, (_, i) => `مادة ${i}@2`)
  const c = await klass(y, 1, names)
  const teacher = await user('TEACHER')
  for (const offeringId of c.all) await teach(offeringId, teacher)
  for (let i = 0; i < 20; i++) await member(await user('STUDENT'), c, c.all, '2030-09-01')
  const days = Array.from({ length: 99 }, (_, i) => new Date(Date.UTC(2031, 1, 1 + i)))
  const time = (text: string) => new Date(`1970-01-01T${text}:00Z`)
  const [offeringId, ...others] = c.all
  await db.lecture.createMany({
    data: others.flatMap((id) => days.map((day) => ({
      offeringId: id, day, startTime: time('09:00'), endTime: time('17:00'), createdAt: new Date(),
    }))),
  })

  const times = [0, 1, 2, 3, 4, 5, 6].flatMap((weekday) => [
    { weekday, start: '08:00', end: '10:00' }, { weekday, start: '16:00', end: '18:00' },
  ])
  const start = performance.now()
  const now = hebronNow(new Date('2030-09-20T09:00:00Z'))
  const shown = await previewWeekly(db, { offeringId, times, from: '2031-02-01', to: '2031-05-10' }, now)
  const ms = performance.now() - start
  const all = created(shown)
  expect(all).toHaveLength(198)
  expect(new Set(all.map(([, found]) => [...found].sort().join(' ')))).toEqual(new Set(['W22 W23']))
  // It takes about 0.1 seconds. The transaction of the saving may take 10
  expect(ms).toBeLessThan(5_000)
}, 60_000)
