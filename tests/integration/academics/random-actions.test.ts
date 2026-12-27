import { beforeAll, expect, it } from 'vitest'
import {
  addClassSubject, addStudents, changeCountedYear, endEnrollment, endMembership, enrollInSubject, placeStudent,
  removeClassSubject, replaceSubject, transferStudent, undoEnrollment, type ChangeContext, type Outcome, type
  StudyYear,
} from '@/lib/academics'
import { markAddedByMistake, recordYearResult, undoMembership, withdrawYearResult } from '@/lib/academics/placing'
import { isOpen, latestMain, openMain } from '@/lib/academics/rules'
import type { OfferingState, StudentState } from '@/lib/academics/state'
import { db } from '@/lib/db'
import { loadClasses, loadStudents } from '@/lib/db/queries/academic-state'
import { codes, insist, klass, user, year } from './world'

// Random actions of admin, with dates up to 120 days in the past. The same seed gives the same actions.
// More of them: RANDOM_SEEDS=40 RANDOM_STEPS=300 npx vitest run --project integration <this file>

const SEEDS = Number(process.env.RANDOM_SEEDS ?? 2)
const STEPS = Number(process.env.RANDOM_STEPS ?? 300)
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
let years: string[]
beforeAll(async () => {
  admin = await user('ADMIN')
  years = [await year(2030), await year(2031)]
})

/** The enrollments that count, with their class and study year */
const counting = (s: StudentState) =>
  s.enrollments
    .filter((e) => !e.endedOn)
    .map((e) => `${e.id} ${e.offering.subject} ${e.membershipId} y${e.countedStudyYear}:${e.countedYearSource}`)
    .sort()

// The database sorts rows of the same millisecond by their random IDs. Here the order must depend only on the seed
const byKey = <T>(items: T[], key: (item: T) => string) => items.toSorted((a, b) => (key(a) < key(b) ? -1 : 1))
const nameOf = ({ subject, semester }: OfferingState) => `${subject} ${semester}`
function inOrder({ enrollments }: StudentState) {
  const actions = [...new Set(enrollments.map((e) => e.startActionId))]
  const position = (id: string) => String(actions.indexOf(id)).padStart(4, '0')
  return byKey(enrollments, (e) => `${position(e.startActionId)} ${nameOf(e.offering)}`)
}

/** The rules for one moment. The last one compares the state before an action and after its undo */
function brokenRules(s: StudentState): string[] {
  const broken: string[] = []
  if (s.memberships.filter((m) => m.kind === 'MAIN' && isOpen(m)).length > 1) broken.push('two open main memberships')
  const counts = s.enrollments.filter((e) => !e.endedOn)
  if (new Set(counts.map((e) => e.offering.id)).size < counts.length) broken.push('counts twice in one offering')
  for (const e of counts) {
    const m = s.memberships.find((membership) => membership.id === e.membershipId)!
    if (m.mistakeActionId) broken.push('counts in a class that was a mistake')
    if (m.endedOn && e.offering.year.semesterEnd[e.offering.semester] > m.endedOn) {
      broken.push(`counts in a class that ended before its semester (${m.endKind} ${m.endedOn})`)
    }
  }
  for (const m of s.memberships) {
    if (m.kind !== 'SUBJECT_ONLY' || m.endedOn || m.mistakeActionId) continue
    if (!counts.some((e) => e.membershipId === m.id)) broken.push('subject-only without a subject') // 8.10
  }
  return broken
}

/** How often each action was saved, refused and undone, over all seeds */
const answers: Record<string, { saved: number; refused: number; undone: number }> = {}
function note(name: string, answer: 'saved' | 'refused' | 'undone') {
  answers[name] ??= { saved: 0, refused: 0, undone: 0 }
  answers[name][answer] += 1
}

type Ids = { membershipId: string } | { enrollmentId: string } | { resultOf: string }
type Step = {
  name: string
  run: (confirmed: string[]) => Promise<Outcome<unknown>>
  /** What an undo directly after it opens again */
  undo?: Ids
}

async function runSeed(seed: number) {
  const random = randomNumbers(seed)
  const pick = <T>(items: T[]): T | undefined => items[Math.floor(random() * items.length)]

  // Classes of two years. In each year, two of them share offerings, and one has the same subjects as another
  const classIds: string[] = []
  for (const id of years) {
    const a = await klass(id, 1, ['فقه@1', 'تفسير@1', 'حديث@2', 'نحو@2'])
    const b = await klass(id, 2, ['فقه@1', 'تفسير@1', 'حديث@2', 'سيرة@2'], { 'فقه@1': a.o['فقه@1'], 'حديث@2': a.o['حديث@2'] })
    const c = await klass(id, 3, ['تفسير@1', 'نحو@1', 'فقه@2', 'سيرة@2'], { 'سيرة@2': b.o['سيرة@2'] })
    classIds.push(a.id, b.id, c.id)
  }
  const studentIds: string[] = []
  for (let i = 0; i < 5; i++) studentIds.push(await user('STUDENT'))

  let now = Date.parse('2030-09-01T06:00:00Z')
  let ticks = 0
  const today = () => new Date(now).toISOString().slice(0, 10)
  // The moments keep their order, also on the same day
  const ctx: ChangeContext = {
    actor: { id: admin, role: 'ADMIN' }, ipAddress: null, clock: () => new Date(now + ++ticks),
  }

  for (let step = 0; step < STEPS; step++) {
    now += Math.floor(random() * 4) * DAY_MS
    const states = await loadStudents(db, studentIds)
    const classes = await loadClasses(db, classIds)
    const s = states.get(pick(studentIds)!)!
    const target = classes.get(pick(classIds)!)!
    const links = byKey(target.links, (l) => `${nameOf(l.offering)} ${l.removedAt?.toISOString() ?? ''}`)
    const offered = links.filter((link) => !link.removedAt).map((link) => link.offering.id)
    const date = new Date(now - Math.floor(random() ** 2 * 120) * DAY_MS).toISOString().slice(0, 10)
    const countedStudyYear = (1 + Math.floor(random() * 4)) as StudyYear
    // Chosen once, because a request is sent again with the confirmation
    const selected = offered.filter(() => random() < 0.7)
    const link = pick(links)!
    // Mostly something for which the action is possible
    const mostly = <T>(items: T[], possible: (item: T) => boolean) =>
      pick(random() < 0.7 && items.some(possible) ? items.filter(possible) : items)
    const enrollments = inOrder(s)
    const membership = mostly(s.memberships, isOpen)
    const closed = mostly(s.memberships, (m) => !isOpen(m))
    const enrollment = mostly(enrollments, (e) => !e.endedOn)
    const ended = mostly(enrollments, (e) => e.endedOn !== null)
    const enrolledIn = s.memberships.find((m) => m.id === enrollment?.membershipId)
    const main = openMain(s)
    const last = latestMain(s)
    const withResult = mostly(s.memberships, (m) => m.result !== null)
    const result = random() < 0.6 ? 'PASSED' : 'STAYED'
    const kind = random() < 0.5 ? 'LEFT' : 'REMOVED'
    const ending = { kind, reason: 'x', endedOn: random() < 0.7 ? date : today() } as const
    const single = { classId: target.id, offeringId: pick(offered) ?? target.id, countedStudyYear }
    // One more subject for a placement, often a repeat with another class
    const extra = classes.get(pick(classIds)!)!
    const extraLink = pick(byKey(extra.links, (l) => `${nameOf(l.offering)} ${l.removedAt?.toISOString() ?? ''}`))!
    const singles = random() < 0.4 ? [{ classId: extra.id, offeringId: extraLink.offering.id, countedStudyYear }] : []

    const place: Step | false = !!last?.result && {
      name: 'place',
      run: (confirmed) =>
        placeStudent(ctx, { membershipId: last.id, classId: target.id, offeringIds: selected, singles, confirmed }),
    }
    const steps: (Step | false | undefined)[] = [
      place, place, place, place, // More often, because a student seldom waits
      {
        name: 'add',
        undo: main && { membershipId: main.id },
        run: (confirmed) => {
          const input = { classId: target.id, studentIds: [s.id], offeringIds: selected, startedOn: date }
          return addStudents(ctx, { ...input, confirmed })
        },
      },
      main && {
        name: 'transfer',
        undo: { membershipId: main.id },
        run: (confirmed) =>
          transferStudent(ctx, {
            membershipId: main.id, classId: target.id, offeringIds: selected, date, confirmed,
          }),
      },
      membership && {
        name: 'leave',
        undo: { membershipId: membership.id },
        run: () => endMembership(ctx, { membershipId: membership.id, ...ending }),
      },
      membership && {
        name: 'mistake',
        undo: { membershipId: membership.id },
        run: (confirmed) => markAddedByMistake(ctx, { membershipId: membership.id, confirmed }),
      },
      closed && {
        name: 'undo',
        run: (confirmed) => undoMembership(ctx, { membershipId: closed.id, confirmed }),
      },
      { name: 'enroll', run: (confirmed) => enrollInSubject(ctx, { studentId: s.id, ...single, confirmed }) },
      enrollment && {
        name: 'end subject',
        // 12.2: not in a class that had ended before
        undo: enrolledIn?.endedOn ? undefined : { enrollmentId: enrollment.id },
        run: (confirmed) => endEnrollment(ctx, { enrollmentId: enrollment.id, ...ending, confirmed }),
      },
      ended && {
        name: 'undo subject',
        run: (confirmed) => undoEnrollment(ctx, { enrollmentId: ended.id, confirmed }),
      },
      enrollment && {
        name: 'replace',
        run: (confirmed) =>
          replaceSubject(ctx, { enrollmentId: enrollment.id, reason: 'x', ...single, confirmed }),
      },
      enrollment && {
        name: 'counted year',
        run: (confirmed) => changeCountedYear(ctx, { enrollmentId: enrollment.id, countedStudyYear, confirmed }),
      },
      membership && {
        name: 'result',
        undo: membership.result || membership.mistakeActionId ? undefined : { resultOf: membership.id },
        run: (confirmed) => recordYearResult(ctx, { memberships: [{ id: membership.id }], result, confirmed }),
      },
      withResult && {
        name: 'withdraw',
        run: (confirmed) => withdrawYearResult(ctx, { membershipId: withResult.id, confirmed }),
      },
      random() < 0.3 && {
        name: 'class subject',
        run: async (confirmed) => {
          const { id: offeringId, subjectId, semester } = link.offering
          const input = { classId: target.id, subjectId, semester, offeringId, studentIds: [] }
          if (link.removedAt) return addClassSubject(ctx, { ...input, confirmed }) // It comes back
          const row = await db.classSubject.findFirstOrThrow({
            where: { classId: target.id, offeringId, removedAt: null },
          })
          return removeClassSubject(ctx, { classSubjectId: row.id, confirmed })
        },
      },
    ]
    const action = pick(steps.filter((entry) => !!entry))!
    const where = `seed ${seed}, step ${step}, ${today()} (${date}): ${action.name}`
    const outcome = await insist(action.run)
    note(action.name, outcome.success ? 'saved' : 'refused')
    const check = async () => {
      for (const state of (await loadStudents(db, studentIds)).values()) {
        expect(brokenRules(state), where).toEqual([])
      }
    }
    await check()

    if (outcome.success && action.undo && random() < 0.5) {
      const opened = await undoDirectly(ctx, action.undo)
      expect(codes(opened), `${where}, undone`).toBe('saved')
      const after = (await loadStudents(db, [s.id])).get(s.id)!
      expect(counting(after), `${where}, undone`).toEqual(counting(s))
      note(action.name, 'undone')
      await check()
    }
  }
}

async function undoDirectly(ctx: ChangeContext, ids: Ids): Promise<Outcome<unknown>> {
  if ('membershipId' in ids) {
    return insist((confirmed) => undoMembership(ctx, { membershipId: ids.membershipId, confirmed }))
  }
  if ('resultOf' in ids) {
    return insist((confirmed) => withdrawYearResult(ctx, { membershipId: ids.resultOf, confirmed }))
  }
  const { enrollmentId } = ids
  const { membership } = await db.enrollment.findUniqueOrThrow({
    where: { id: enrollmentId }, include: { membership: true },
  })
  // It was the last subject of a subject-only membership, which ended with it
  if (membership.endedOn) return undoDirectly(ctx, { membershipId: membership.id })
  return insist((confirmed) => undoEnrollment(ctx, { enrollmentId, confirmed }))
}

it.each(Array.from({ length: SEEDS }, (_, i) => i + 1))(
  'seed %i keeps the rules after each random action, and an undo gives back what was there',
  runSeed,
  STEPS * 1_000
)

it('really tried, saved and undid each action', () => {
  console.table(answers)
  for (const [name, { saved }] of Object.entries(answers)) expect([name, saved > 0]).toEqual([name, true])
  for (const name of ['add', 'transfer', 'leave', 'mistake', 'end subject', 'result']) {
    expect([name, answers[name].undone > 0]).toEqual([name, true])
  }
})
