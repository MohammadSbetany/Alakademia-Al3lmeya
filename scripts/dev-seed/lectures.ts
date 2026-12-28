import type { Slot } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { loadRecordable } from '@/lib/db/queries/attendance'
import { closeLectures, createLectures, saveAttendance, type Status } from '@/lib/lectures'
import { addDays, as, done, pastMoment, type World } from './tools'

// Early, so the teacher can record the lecture of today during most of the day.
// Nobody chooses this time by hand, so the seed finds its own lectures again
const [START, END] = ['08:10', '09:40']

type Lecture = Slot & { id: string }

/** One lecture for each of these days, counted from today. Null: an earlier run made them */
async function schedule({ now, today, begin, people }: World, offeringId: string, days: number[]): Promise<Lecture[] | null> {
  const startTime = new Date(`1970-01-01T${START}:00Z`)
  if (await db.lecture.findFirst({ where: { offeringId, startTime } })) return null
  const lectures = days.map((day) => ({ day: addDays(today, day), start: START, end: END }))
  const ctx = as(people.admin, pastMoment(now, begin))
  const { ids } = await done((confirmed) => createLectures(ctx, { offeringId, lectures, confirmed }))
  return lectures.map((lecture, i) => ({ ...lecture, id: ids[i] }))
}

/** The teacher records it on its day. Every student is absent or late once in a while, and `without` stays not recorded */
async function record({ now, people }: World, lecture: Lecture, turn: number, without?: string): Promise<void> {
  const moment = pastMoment(now, lecture.day, '10:00')
  const order = Object.values(people).map(({ id }) => id)
  const list = (await loadRecordable(db, lecture.id, false)).filter(({ studentId }) => studentId !== without)
  const choices = list.map(({ studentId }) => {
    const place = (order.indexOf(studentId) + turn) % 4
    const value: Status = place === 0 ? 'ABSENT' : place === 1 ? 'LATE' : 'PRESENT'
    return { id: studentId, value, seen: [null] }
  })
  await done((confirmed) => saveAttendance(as(people.teacher, moment), moment, { lecture, choices, confirmed }))
}

/** Two offerings with lectures of the last weeks, today and the next weeks */
export async function seedLectures(world: World): Promise<void> {
  const { now, today, people, fiqh, tafsir } = world

  const first = await schedule(world, fiqh.offeringId, [-21, -14, -7, 0, 7, 14])
  if (first) for (const [i, lecture] of first.slice(0, 3).entries()) await record(world, lecture, i)

  const second = await schedule(world, tafsir.offeringId, [-19, -12, -5, -4, 2, 9])
  if (!second) return
  const [recorded, , partly, mistake, , cancelled] = second // The one without a name has no attendance at all
  await record(world, recorded, 3)
  await record(world, partly, 0, people.fifth.id)
  const admin = as(people.admin, pastMoment(now, addDays(today, -2)))
  for (const [lecture, status] of [[mistake, 'MISTAKE'], [cancelled, 'CANCELLED']] as const) {
    const lectures = [{ ...lecture, status: 'SCHEDULED' as const }]
    await done((confirmed) => closeLectures(admin, { lectures, status, confirmed }))
  }
}
