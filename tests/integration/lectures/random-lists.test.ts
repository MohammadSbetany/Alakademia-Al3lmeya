import { beforeAll, expect, it } from 'vitest'
import { Prisma } from '@/generated/prisma/client'
import type { AttendanceStatus } from '@/generated/prisma/client'
import {
  addClassSubject, addStudents, endEnrollment, endMembership, enrollInSubject, removeClassSubject, replaceSubject,
  transferStudent, undoEnrollment, type ChangeContext, type Outcome,
} from '@/lib/academics'
import { markAddedByMistake, recordYearResult, undoMembership, withdrawYearResult } from '@/lib/academics/placing'
import { isOpen, openMain } from '@/lib/academics/rules'
import type { OfferingState, StudentState } from '@/lib/academics/state'
import { db } from '@/lib/db'
import { loadClasses, loadStudents } from '@/lib/db/queries/academic-state'
import { existingLectures, withAttendanceList } from '@/lib/db/queries/attendance-list'
import { lecturePage, type LectureState } from '@/lib/db/queries/lecture-pages'
import { insist, klass, user, year } from '../academics/world'
import { checkList } from './reference'
import { lecture, mark, save, type TestLecture } from './world'

// Random actions of admin, with dates up to 120 days in the past, and recorded attendance in between. After each one
// the list of every lecture is compared with a second implementation. The same seed gives the same actions.
// More of them: RANDOM_SEEDS=40 npx vitest run --project integration <this file>

const SEEDS = Number(process.env.RANDOM_SEEDS ?? 4)
const STEPS = 100
const DAY_MS = 86_400_000

/** Numbers from 0 to 1 that depend only on the seed (mulberry32) */
function randomNumbers(seed: number) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

let admin: string
let y: string
beforeAll(async () => {
  admin = await user('ADMIN')
  y = await year(2030)
})

/** How often each action was saved, and what the lists had, over all seeds */
const seen: Record<string, number> = {}
const note = (name: string) => void (seen[name] = (seen[name] ?? 0) + 1)

const nameOf = ({ subject, semester }: OfferingState) => `${subject} ${semester}`
// The database sorts rows of the same millisecond by their random IDs. Here the order must depend only on the seed
function inOrder({ enrollments }: StudentState) {
  const actions = [...new Set(enrollments.map((e) => e.startActionId))]
  const key = (e: StudentState['enrollments'][number]) =>
    `${String(actions.indexOf(e.startActionId)).padStart(4, '0')} ${nameOf(e.offering)}`
  return enrollments.toSorted((a, b) => (key(a) < key(b) ? -1 : 1))
}

const LATER = { day: '2040-01-01', time: '00:00' } // Every lecture has started

/** The search by state, which builds few lists, finds the same lectures as all lists together */
async function checkStates(lectureIds: string[], where: string) {
  const asked = Prisma.sql`l.id = ANY(${lectureIds}::uuid[])`
  const lists = await db.$queryRaw<{ id: string; listed: number; recorded: number }[]>`
    ${withAttendanceList(existingLectures(asked))}
    SELECT w.lecture_id::text AS id, count(a.lecture_id)::int AS listed, count(a.status)::int AS recorded
    FROM wanted w LEFT JOIN attendance_list a USING (lecture_id) GROUP BY 1`
  const stateOf = ({ listed, recorded }: (typeof lists)[number]): LectureState =>
    listed === 0 ? 'NO_STUDENTS' : recorded === 0 ? 'NOT_RECORDED' : recorded < listed ? 'PARTLY' : 'RECORDED'
  for (const state of ['NO_STUDENTS', 'NOT_RECORDED', 'PARTLY', 'RECORDED'] as const) {
    const found: string[] = []
    for (let page = 1, pages = 1; page <= pages; page++) {
      const result = await lecturePage(db, { where: asked, states: [state], order: 'ASC', page }, LATER)
      pages = result.pages
      for (const item of result.items) {
        expect(item.state, where).toBe(state)
        found.push(item.id)
      }
    }
    const right = lists.filter((list) => stateOf(list) === state).map(({ id }) => id)
    expect(found.toSorted(), `${where}, ${state}`).toEqual(right.toSorted())
    if (right.length > 0) note(`lectures: ${state}`)
  }
}

async function runSeed(seed: number) {
  const random = randomNumbers(seed)
  const pick = <T>(items: T[]): T | undefined => items[Math.floor(random() * items.length)]
  const day = (n: number) => new Date(Date.parse('2030-09-01') + n * DAY_MS).toISOString().slice(0, 10)

  // They share offerings, and also have the same subjects with other offerings
  const a = await klass(y, 1, ['فقه@1', 'تفسير@1', 'حديث@2', 'عقيدة@2'])
  const b = await klass(y, 1, ['فقه@1', 'تفسير@1', 'نحو@1', 'حديث@2'], { 'فقه@1': a.o['فقه@1'], 'حديث@2': a.o['حديث@2'] })
  const c = await klass(y, 2, ['فقه@1', 'تفسير@2', 'نحو@1'], { 'فقه@1': a.o['فقه@1'], 'نحو@1': b.o['نحو@1'] })
  const all = [a, b, c]
  const lectures: TestLecture[] = []
  for (const id of new Set(all.flatMap((k) => k.all))) {
    for (let d = 3; d < 300; d += 19) lectures.push(await lecture(id, `${day(d)} 10:00-11:00`))
  }
  const lectureIds = lectures.map(({ id }) => id)

  const studentIds: string[] = []
  for (let i = 0; i < 6; i++) studentIds.push(await user('STUDENT'))

  let now = 20
  let ticks = 0
  for (let step = 0; step < STEPS; step++) {
    now = Math.min(now + Math.floor(random() * 6), 300)
    const s = pick(studentIds)!
    const load = async () => (await loadStudents(db, [s])).get(s)!
    const moment = () => Date.parse(`${day(now)}T09:00:00Z`) + ++ticks
    const ctx: ChangeContext = { actor: { id: admin, role: 'ADMIN' }, ipAddress: null, clock: () => new Date(moment()) }
    const state = await load()
    const enrollments = inOrder(state)
    const main = openMain(state)
    const [m, e, k] = [pick(state.memberships), pick(enrollments), pick(all)!]
    const date = day(Math.max(0, now - (random() < 0.4 ? 0 : Math.floor(random() * 120))))
    // Chosen once, because a request is sent again with the confirmation
    const offeringIds = k.all.filter(() => random() < 0.7)
    const single = { classId: k.id, offeringId: pick(k.all)!, countedStudyYear: 1 as const }
    const result = random() < 0.5 ? 'PASSED' : 'STAYED'
    const ending = { kind: random() < 0.5 ? 'LEFT' : 'REMOVED', reason: 'x', endedOn: date } as const
    const link = pick((await loadClasses(db, [k.id])).get(k.id)!.links.toSorted((p, q) => (nameOf(p.offering) < nameOf(q.offering) ? -1 : 1)))!

    type Step = [string, (confirmed: string[]) => Promise<Outcome<unknown>>]
    const add: Step = ['add', (confirmed) =>
      addStudents(ctx, { classId: k.id, studentIds: [s], offeringIds, startedOn: date, confirmed })]
    const steps: Step[] = [add, ['single', (confirmed) => enrollInSubject(ctx, { studentId: s, ...single, confirmed })]]
    if (main) {
      const transfer: Step = ['transfer', (confirmed) =>
        transferStudent(ctx, { membershipId: main.id, classId: k.id, offeringIds, date, confirmed })]
      steps.push(transfer, transfer, transfer)
    }
    if (m) {
      const membershipId = m.id
      const undo: Step = ['undo', (confirmed) => undoMembership(ctx, { membershipId, confirmed })]
      steps.push(
        undo, undo,
        ['leave', () => endMembership(ctx, { membershipId, ...ending })],
        ['mistake', (confirmed) => markAddedByMistake(ctx, { membershipId, confirmed })],
        m.result
          ? ['withdraw', (confirmed) => withdrawYearResult(ctx, { membershipId, confirmed })]
          : ['result', (confirmed) => recordYearResult(ctx, { memberships: [{ id: membershipId }], result, confirmed })]
      )
    }
    // Often a class that a transfer ended: undone, and then the other one was a mistake (5.9)
    const old = pick(state.memberships.filter((x) => x.endKind === 'TRANSFERRED' && !x.mistakeActionId))
    if (old) {
      const back: Step = ['undo', (confirmed) => undoMembership(ctx, { membershipId: old.id, confirmed })]
      const wrong: Step = ['mistake', (confirmed) => markAddedByMistake(ctx, { membershipId: old.id, confirmed })]
      steps.push(back, back, wrong, wrong)
    }
    if (e && !e.endedOn) {
      const enrollmentId = e.id
      steps.push(
        ['end subject', (confirmed) => endEnrollment(ctx, { enrollmentId, ...ending, confirmed })],
        ['replace', (confirmed) => replaceSubject(ctx, { enrollmentId, reason: 'x', ...single, confirmed })]
      )
    }
    const open = new Set(state.memberships.filter(isOpen).map(({ id }) => id))
    const ended = pick(enrollments.filter((x) => x.endedOn && open.has(x.membershipId)))
    if (ended) {
      const undo: Step = ['undo subject', (confirmed) => undoEnrollment(ctx, { enrollmentId: ended.id, confirmed })]
      steps.push(undo, undo)
    }
    if (link.removedAt || random() < 0.3) {
      steps.push(['class subject', async (confirmed) => {
        const { id: offeringId, subjectId, semester } = link.offering
        const back = { classId: k.id, subjectId, semester, offeringId, studentIds: [], confirmed }
        if (link.removedAt) return addClassSubject(ctx, back)
        const row = await db.classSubject.findFirstOrThrow({ where: { classId: k.id, offeringId, removedAt: null } })
        return removeClassSubject(ctx, { classSubjectId: row.id, confirmed })
      }])
    }

    const [name, run] = pick(steps)!
    const where = `seed ${seed}, step ${step}, ${day(now)} (${date}): ${name}`
    if ((await insist(run)).success) note(name)

    // Admin records for any lecture that has started, also for a student who is not on its list (W26)
    const offerings = new Set((await load()).enrollments.map((x) => x.offering.id))
    const l = pick(lectures.filter((x) => offerings.has(x.offeringId) && x.day < day(now)))
    if (l && random() < 0.5) {
      const lectureId = l.id
      const row = await db.attendance.findUnique({ where: { lectureId_studentId: { lectureId, studentId: s } } })
      const value = pick<AttendanceStatus | null>(['PRESENT', 'PRESENT', 'ABSENT', null])!
      const recording = await insist((confirmed) =>
        save(l, { id: admin, role: 'ADMIN' }, [mark(s, value, row?.status ?? null)], {
          when: new Date(moment()).toISOString(), confirmed,
        }))
      if (recording.success && recording.data.saved && recording.data.notInList === 0) note('attendance')
    }
    if (random() < 0.1) {
      const deactivatedAt = random() < 0.5 ? new Date(moment()) : null
      await db.user.update({ where: { id: s }, data: { deactivatedAt } })
    }

    // Only a subject that leaves or joins a class can concern the others
    for (const id of name === 'class subject' ? studentIds : [s]) {
      for (const { listed, status } of await checkList(id, lectureIds, where)) {
        if (!listed) note('kept by its status')
        else note(status ? 'listed with a status' : 'listed')
      }
    }
    if (step % 5 === 4) await checkStates(lectureIds, where)
  }
}

it.each(Array.from({ length: SEEDS }, (_, i) => i + 1))(
  'seed %i: the list is the same as the second implementation after each random action', runSeed, 120_000
)

it('really tried each action, and each kind of row', () => {
  console.table(seen)
  const names = [
    'add', 'single', 'transfer', 'undo', 'leave', 'mistake', 'result', 'withdraw', 'undo subject', 'end subject', 'replace',
    'class subject', 'attendance', 'kept by its status', 'listed with a status', 'listed',
    'lectures: NO_STUDENTS', 'lectures: NOT_RECORDED', 'lectures: PARTLY', 'lectures: RECORDED',
  ]
  expect(names.filter((name) => !seen[name])).toEqual([])
})
