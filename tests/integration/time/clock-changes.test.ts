import { describe, expect, it } from 'vitest'
import { hebronMoment } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { examReleases, resultsVisible } from '@/lib/db/queries/exam-release'
import { giveMakeups, updateExam } from '@/lib/exams'
import { startAttempt } from '@/lib/exams/attempts'
import { toPeriod, toSettings } from '@/lib/exams/input'
import { requestMakeup } from '@/lib/exams/request-makeup'
import { saveAttendance } from '@/lib/lectures'
import { confirm, saved } from '../academics/world'
import { begin, running, student } from '../exam-taking/world'
import { as, newQuestion, publish, putIn, result, school } from '../exams/world'
import { lecture, mark } from '../lectures/world'

// The two nights of 2027 in which the clock in Hebron changes, with the real operations and the real database

/** 02:00 becomes 03:00, at 00:00 UTC */
const SPRING = '2027-03-27'
/** 02:00 becomes 01:00, at 23:00 UTC of the day before */
const AUTUMN = '2027-10-30'
const minutes = (from: Date, count: number) => new Date(from.getTime() + count * 60_000)

async function examOf(day: string, start: string, end: string) {
  const s = await school(2)
  await publish(s.midterm)
  await putIn(s.midterm, await newQuestion(s))
  const settings = (from: string, to: string, on = day) => toSettings({
    name: null, start: { day: on, time: from }, end: { day: on, time: to }, duration: '60', shuffleQuestions: false, shuffleOptions: false,
  })
  const seen = settings('11:00', '14:00', '2026-11-10') // As publish() saves it, in winter time
  // All these nights are outside semester 1
  await confirm('W27', (confirmed) =>
    updateExam(as(s.admin, 'ADMIN', new Date('2026-10-01T09:00:00Z')), { examId: s.midterm, seen, wanted: settings(start, end), confirmed }))
  const { startsAt, endsAt } = await db.exam.findUniqueOrThrow({ where: { id: s.midterm } })
  return { s, startsAt: startsAt!, endsAt: endsAt! }
}

describe('an exam in the night of a clock change', () => {
  it.each([
    ['spring, over the missing hour', SPRING, '01:30', '03:30', 60],
    ['spring, from inside the missing hour', SPRING, '02:30', '04:30', 60],
    ['autumn, over the hour that comes twice', AUTUMN, '01:30', '03:30', 180],
    ['autumn, until an hour that comes twice', AUTUMN, '00:30', '01:30', 60],
  ])('%s: the time that is left never jumps', async (_name, day, start, end, length) => {
    const { s, startsAt, endsAt } = await examOf(day, start, end)
    const [a] = s.students
    expect((endsAt.getTime() - startsAt.getTime()) / 60_000).toBe(length)

    const early = { examId: s.midterm, arrivedAt: new Date(startsAt.getTime() - 1), intro: [] }
    expect(result(await startAttempt(student(a, early.arrivedAt), early))).toBe('examTaking.notStarted')
    const from = minutes(startsAt, 10)
    const { page } = await begin(a, s.midterm, from)
    const deadline = Math.min(minutes(from, 60).getTime(), endsAt.getTime())
    for (let now = from; now.getTime() < deadline; now = minutes(now, 7)) {
      const state = running(await page.save(student(a, now), []))
      expect([state.left, state.endsAt]).toEqual([deadline - now.getTime(), new Date(deadline).toISOString()])
    }
    expect(await page.save(student(a, new Date(deadline)), [])).toMatchObject({ state: 'ENDED', by: 'TIME' })
  })

  it.each([['spring', '2027-03-26', 25], ['autumn', '2027-10-29', 23]])('%s: requests and the release take 24 hours', async (_name, day, hour) => {
    const { s, endsAt } = await examOf(day, '10:00', '12:00')
    const [a, b] = s.students
    // On the clock in Hebron it is one hour later or earlier than 12:00
    const release = minutes(endsAt, 24 * 60)
    expect(release).toEqual(hebronMoment(day === '2027-03-26' ? SPRING : AUTUMN, `${hour - 12}:00`))
    expect((await examReleases(db, [s.midterm], endsAt)).get(s.midterm)).toMatchObject({ released: false, at: release })
    const before = new Date(release.getTime() - 1)
    expect([await resultsVisible(db, s.midterm, b, before), await resultsVisible(db, s.midterm, b, release)]).toEqual([false, true])
    const ask = (now: Date) => requestMakeup(student(a, now), { examId: s.midterm, reason: 'كنت مريضًا' })
    expect(result(await ask(release))).toBe('makeups.tooLate')
    expect(result(await ask(before))).toBe('saved')
  })

  it('a makeup exam that ends in the hour that comes twice hides the results until its real end', async () => {
    const { s } = await examOf('2027-10-29', '10:00', '12:00')
    const [a, b] = s.students
    const period = toPeriod({ start: { day: AUTUMN, time: '00:15' }, end: { day: AUTUMN, time: '01:45' } })!
    await confirm('W32', (confirmed) =>
      giveMakeups(as(s.admin, 'ADMIN', new Date('2027-10-29T10:00:00Z')), { examId: s.midterm, studentIds: [a], ...period, confirmed }))
    expect(period.endsAt.toISOString()).toBe('2027-10-29T22:45:00.000Z') // The first 01:45
    const visible = (now: Date) => Promise.all([a, b].map((id) => resultsVisible(db, s.midterm, id, now)))
    expect(await visible(minutes(period.endsAt, 60))).toEqual([false, false]) // The second 01:45: the request time still runs
    const release = new Date('2027-10-30T09:00:00Z')
    expect(await visible(new Date(release.getTime() - 1))).toEqual([false, false])
    expect(await visible(release)).toEqual([true, true])
  })
})

describe('attendance in the night of a clock change', () => {
  const saveAt = (l: Awaited<ReturnType<typeof lecture>>, teacher: string, id: string, when: Date) => {
    const { id: lectureId, day, start, end } = l
    return saveAttendance(as(teacher, 'TEACHER', when), when, { lecture: { id: lectureId, day, start, end }, choices: [mark(id, 'PRESENT')], confirmed: [] })
  }

  it('starts at the first 01:30 of the two, and ends with the day', async () => {
    const s = await school(1)
    const l = await lecture(s.offeringId, `${AUTUMN} 01:30-02:30`)
    const at = async (text: string) => result(await saveAt(l, s.teacher, s.students[0], new Date(text)) as never)
    expect(await at('2027-10-29T22:29:59.999Z')).toBe('lectures.notStarted')
    expect(await at('2027-10-30T21:59:59.999Z')).toBe('saved') // 25 hours after the day started
    expect(await at('2027-10-30T22:00:00.000Z')).toBe('lectures.dayEnded')
  })

  it('a lecture in the missing hour starts when the clock jumps over it', async () => {
    const s = await school(1)
    const l = await lecture(s.offeringId, `${SPRING} 02:30-03:30`)
    const at = async (text: string) => result(await saveAt(l, s.teacher, s.students[0], new Date(text)) as never)
    expect(await at('2027-03-26T23:59:59.999Z')).toBe('lectures.notStarted')
    expect(await at('2027-03-27T00:00:00.000Z')).toBe('saved')
    expect(await at('2027-03-27T20:59:59.999Z')).toBe('saved') // 23 hours after the day started
    expect(await at('2027-03-27T21:00:00.000Z')).toBe('lectures.dayEnded')
  })
})
