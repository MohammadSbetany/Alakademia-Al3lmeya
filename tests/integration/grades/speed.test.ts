import '../setup/next-mocks'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { getResultsPage, getStudentRecord, getWaitingPage, hebronDay, placeStudents, type Outcome } from '@/lib/academics'
import { recordYearResult, setNextClass } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { oneState } from '@/lib/db/one-state'
import { readyEnrollments, waitingForResult, waitingResults } from '@/lib/db/queries/grade-lists'
import {
  activitiesPage, adminGrades, adminRecitations, decisionsPage, enrollmentPage, percentagesPage, recordGrades, releasePage, resultGrades, teacherGrades,
  teacherRecitations, waitingResultsPage,
} from '@/lib/db/queries/grade-pages'
import { gradesInClass, myGrades } from '@/lib/db/queries/student-grades'
import { saveActivities } from '@/lib/grades/activities'
import { stoppedMoves } from '@/lib/grades/automatic'
import { changePassMark, changePercentages, MAX_OFFERINGS, MAX_STUDENTS, releaseGrades, type Shares } from '@/lib/grades/operations'
import { getMarks, getReadyExam, getReadyResults } from '@/lib/ready-results'
import { fingerprints } from '../academics/world'
import { largeAcademy, NOW, type Academy } from './helpers/large-academy'
import { asAdmin } from './world'

// The speed of the grades in a large academy (task 37, design §15). Slow, so only when asked for: GRADES_SPEED=1000, the number of
// students. The times are only reliable on a quiet computer. A smaller number shows what grows faster than the rows

const STUDENTS = Number(process.env.GRADES_SPEED ?? 0)
const now = NOW
const S = 1000

type Row = { what: string; times: number[]; limit: number; note: string }
const rows: Row[] = []
const middle = (times: number[]) => times.toSorted((a, b) => a - b)[Math.floor(times.length / 2)]

/** Runs once for each item, after one run that fills the caches as on a site in use. `limit`: for the middle time */
async function measure<I, T>(what: string, limit: number, items: I[], run: (item: I) => Promise<T>, note: (last: T) => string | number = () => ''): Promise<T> {
  await run(items[0])
  return once(what, limit, items, run, note)
}
/** For changes: every run counts */
async function once<I, T>(what: string, limit: number, items: I[], run: (item: I) => Promise<T>, note: (last: T) => string | number = () => ''): Promise<T> {
  let last: T
  const times: number[] = []
  for (const item of items) {
    const from = performance.now()
    last = await run(item)
    times.push(performance.now() - from)
  }
  rows.push({ what, times, limit, note: String(note(last!)) })
  return last!
}
const again = (times: number) => Array.from({ length: times }, () => null)
const warned = <T>(outcome: Outcome<T>): string[] => {
  if (outcome.success || 'error' in outcome) throw new Error(`Expected warnings: ${JSON.stringify(outcome).slice(0, 300)}`)
  return fingerprints(outcome)
}
const good = <T>(outcome: Outcome<T>): T => {
  if (!outcome.success) throw new Error(JSON.stringify(outcome).slice(0, 500))
  return outcome.data
}

describe.skipIf(!STUDENTS)('the speed of the grades in a large academy', { timeout: 20 * 60_000 }, () => {
  let a: Academy
  const ctx = () => asAdmin(a.admin)
  const adminNow = () => ({ ...asAdmin(a.admin), clock: () => new Date() })

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now }) // Some pages read the clock themselves
    const from = performance.now()
    a = await largeAcademy(STUDENTS)
    console.log(`made in ${Math.round((performance.now() - from) / 1000)} s:`, JSON.stringify(a.rows))
  }, 20 * 60_000)
  afterAll(() => {
    vi.useRealTimers()
    const width = Math.max(0, ...rows.map((r) => r.what.length))
    console.log(rows.map(({ what, times, limit, note }) =>
      `${what.padEnd(width)} ${String(Math.round(middle(times))).padStart(6)} ms, longest ${String(Math.round(Math.max(...times))).padStart(6)}, limit ${limit}  ${note}`
    ).join('\n'))
  })

  const current = () => a.offerings.filter((o) => o.year === 2026)
  /** Of the first semester, so its grades are released */
  const large = () => current().find((o) => o.shared && o.semester === 'FIRST' && o.studyYear === 2)!
  const small = () => current().find((o) => !o.shared && o.semester === 'FIRST' && o.studyYear === 2)!
  const inOffering = (offeringId: string) => a.enrollments.filter((e) => e.offeringId === offeringId && !e.endedOn)

  it('pages', async () => {
    // Students of year 4, with everything of the years before
    const old = [...new Set(inOffering(current().find((o) => o.studyYear === 4 && o.shared)!.id).map((e) => e.studentId))].slice(0, 25)
    await measure('student: my grades', 35, old, (id) => oneState((tx) => myGrades(tx, id, now)), (p) => `${p.years.length} years`)
    const classOf = (id: string) => a.memberships.find((m) => m.studentId === id)!.classId
    await measure('student: grades of a class', 35, old, (id) => oneState((tx) => gradesInClass(tx, id, classOf(id), now)), (g) => `${g.length} subjects`)
    await measure('admin: the record of a student', 100, old, async (id) => [await getStudentRecord(id), await oneState((tx) => recordGrades(tx, id, now))])
    const [first] = inOffering(large().id)
    await measure('admin: one student in one offering', 62, again(9), () => oneState((tx) => enrollmentPage(tx, first.id, now)))

    for (const [size, o] of [['small', small()], ['large', large()]] as const) {
      const people = inOffering(o.id)
      const teacher = { id: a.teachers[a.offerings.indexOf(o) % 30], role: 'TEACHER' as const }
      const count = () => `${people.length} students`
      await measure(`admin: ${size} offering, 20 students`, 62, again(9), () => oneState((tx) => adminGrades(tx, o.id, 1, now)), count)
      await measure(`teacher: ${size} offering, 20 students`, 62, again(9), () => oneState((tx) => teacherGrades(tx, teacher.id, o.id, people.slice(0, 20).map((e) => e.studentId), now)), count)
      await measure(`teacher: activities of a ${size} offering`, 100, again(9), () => oneState((tx) => activitiesPage(tx, teacher, o.id, now)), count)
      await measure(`teacher: recitations of a ${size} offering`, 100, again(9), () => oneState((tx) => teacherRecitations(tx, teacher.id, o.id, now)), count)
    }
    const c = a.classes.find((x) => x.year === 2026 && x.studyYear === 2)!
    await measure('admin: recitations of a class', 100, again(9), () => oneState((tx) => adminRecitations(tx, c.id, 'FIRST', now)))
    await measure('admin: percentages form', 62, again(9), () => oneState((tx) => percentagesPage(tx, large().id, now)))
    await measure('admin: results of a class', 200, again(9), async () => {
      const page = (await getResultsPage(c.id, {}))!
      return oneState((tx) => resultGrades(tx, page.rows, now))
    }, (g) => `${Object.keys(g).length} rows`)
    await measure('admin: release page, this semester', S, again(5), () =>
      oneState((tx) => releasePage(tx, { academicYearId: a.years.get(2026), semester: 'SECOND', ready: true, page: 1 }, now)), (p) => `${p.pages} pages`)
    await measure('admin: release page, all years', S, again(5), () => oneState((tx) => releasePage(tx, { ready: true, page: 1 }, now)), (p) => `${p.pages} pages`)
  })

  it('the three lists and the dashboard', async () => {
    const lists = {
      ready: () => oneState((tx) => readyEnrollments(tx, now)), waiting: () => oneState((tx) => waitingResults(tx, now)), decisions: () => oneState((tx) => waitingForResult(tx, now)),
    }
    await measure('list: ready for the release', S, again(5), lists.ready, (l) => l.length)
    await measure('list: results that wait', S, again(5), lists.waiting, (l) => l.length)
    await measure('list: students that wait', S, again(5), lists.decisions, (l) => l.length)
    await measure('page: results that wait', S, again(5), () => oneState((tx) => waitingResultsPage(tx, 1, now)))
    await measure('page: students that wait', S, again(5), () => oneState((tx) => decisionsPage(tx, 1, now)))
    await measure('dashboard: the three numbers', 1.7 * S, again(5), () => Promise.all([lists.ready(), lists.waiting(), lists.decisions()]))
  })

  it('ready results', async () => {
    const [large] = current().filter((o) => o.shared && o.semester === 'SECOND')
    const page = await measure('ready results: page of 20 exams', S, again(5), () => getReadyResults({}, now), (p) => `${p.pages} pages`)
    await measure('ready results: marks of 20 exams', S, again(5), () => getMarks(page.exams.map((e) => e.id), null, now))
    const view = await measure('ready results: one exam, all classes', 100, again(9), () => getReadyExam(large.exams[1].id, undefined, now), (v) => (typeof v === 'string' ? v : `${v.classes.length} classes`))
    expect(view).toMatchObject({ classes: { length: 7 } })
  })

  it('percentages and pass mark', async () => {
    const change = async (o: Academy['offerings'][number], confirmed: string[]) => {
      const seen: Shares = {
        activities: String(o.activities), exams: Object.fromEntries(o.exams.filter((x) => x.type !== 'DEMO').map((x) => [x.id, String(x.percentage)])),
      }
      return changePercentages(ctx(), { offeringId: o.id, seen, wanted: { activities: String(o.activities - 2), exams: { ...seen.exams, [o.exams[0].id]: '42' } }, confirmed })
    }
    for (const [size, o] of [['small', small()], ['large', large()]] as const) {
      const confirmed = warned(await measure(`percentages: dialog of a ${size} offering`, 176, again(5), () => change(o, []), () => `${inOffering(o.id).length} students`))
      good(await once(`percentages: save of a ${size} offering`, 1100, [confirmed], (c) => change(o, c)))
    }
    const passMark = (confirmed: string[]) => changePassMark(ctx(), { academicYearId: a.years.get(2026)!, seen: 60, passMark: '70', confirmed })
    const confirmed = warned(await measure('pass mark of a year: dialog', 3 * S, again(3), () => passMark([])))
    good(await once('pass mark of a year: save', 3 * S, [confirmed], passMark))
    good(await changePassMark(ctx(), { academicYearId: a.years.get(2026)!, seen: 70, passMark: '60', confirmed: warned(await changePassMark(ctx(), { academicYearId: a.years.get(2026)!, seen: 70, passMark: '60', confirmed: [] })) }))
  })

  it('activities of 250 students', async () => {
    const o = current().find((x) => x.shared && x.semester === 'SECOND' && x.studyYear === 1)!
    const page = (await oneState((tx) => activitiesPage(tx, { id: a.admin, role: 'ADMIN' }, o.id, now)))!
    await once('activities: save a large form', S, [page], (p) => saveActivities(ctx(), {
      offeringId: o.id, percentage: p.percentage, grades: p.rows.map((r) => ({ id: r.id, value: r.text === '8.5' ? '8' : '8.5', seen: [r.value] })),
    }).then(good), () => `${page.rows.length} students`)
  })

  /** Classes whose students passed, but have no next class yet */
  const unconnected = () => a.classes.filter((c) => c.year === 2026 && c.studyYear === 1).slice(0, 3)
  it('large releases, with the year results and the moves to the next year', async () => {
    await db.class.updateMany({ where: { id: { in: unconnected().map((c) => c.id) } }, data: { nextClassId: null } })
    const all = await readyEnrollments(db, now)
    const byStudent = Map.groupBy(all, (e) => e.studentId)
    const release = async (what: string, limit: number, chosen: typeof all) => {
      const offerings = [...Map.groupBy(chosen, (e) => e.offering.id)].map(([offeringId, list]) => ({ offeringId, ready: list.map((e) => e.id) }))
      expect(offerings.length).toBeLessThanOrEqual(MAX_OFFERINGS)
      expect(chosen.length).toBeLessThanOrEqual(MAX_STUDENTS)
      const run = (confirmed: string[]) => releaseGrades(ctx(), { offerings, confirmed })
      const size = `${offerings.length} offerings, ${chosen.length} grades`
      const asked = await once(`${what}: dialog`, S, [[]], run, () => size)
      const count = async () => ({
        results: await db.classMembership.count({ where: { result: { not: null } } }), moved: await db.classMembership.count({ where: { class: { academicYearId: a.years.get(2027) } } }),
      })
      const before = await count()
      if (!asked.success) good(await once(`${what}: save`, limit, [warned(asked)], run))
      const after = await count()
      rows.at(-1)!.note = `${size}, ${after.results - before.results} year results, ${after.moved - before.moved} moves`
    }
    // Both limits at once: every subject of a third of the students
    const third = [...byStudent.values()].flat().slice(0, Math.min(MAX_STUDENTS, all.length / 3))
    await release('release at both limits', 3 * S, third)
    const left = all.filter((e) => !third.includes(e))
    const shared = new Set(a.offerings.filter((o) => o.shared).map((o) => o.id))
    const others = left.filter((e) => !shared.has(e.offering.id))
    for (let i = 0; i < others.length; i += MAX_STUDENTS) await release(`release ${i / MAX_STUDENTS + 2}, nobody complete`, 3 * S, others.slice(i, i + MAX_STUDENTS))
    // The last subject of everybody else, so all of them get a result and move
    await release('release of the last subject', 10 * S, left.filter((e) => shared.has(e.offering.id)))
  })

  it('results by hand, the waiting lists and the placement of a class', async () => {
    await measure('list: students that wait, after the releases', S, again(5), () => oneState((tx) => waitingForResult(tx, now)), (l) => l.length)
    await measure('page: students that wait, after the releases', S, again(5), () => oneState((tx) => decisionsPage(tx, 1, now)))
    await measure('admin: waiting list', 300, again(5), async () => {
      const data = await getWaitingPage({})
      return { data, stopped: await stoppedMoves(db, data.students.map((s) => s.studentId), hebronDay(now)) }
    }, ({ data }) => `${data.pages} pages`)

    const [one, ...others] = unconnected()
    const next = a.classes.find((c) => c.year === 2027 && c.studyYear === 2)!
    const inNext = () => db.classMembership.count({ where: { classId: next.id } })
    const waitIn = (classIds: string[]) => db.classMembership.findMany({ where: { classId: { in: classIds }, kind: 'MAIN', endedOn: null, result: 'PASSED' }, select: { id: true } })
    const before = await inNext()
    good(await once('next class: set, and its students move', S, [next.id], (nextClassId) => setNextClass(ctx(), { id: one.id, nextClassId })))
    rows.at(-1)!.note = `${(await inNext()) - before} moves`
    // Those with a subject of the class from before are refused, each with the own name
    const membershipIds = (await waitIn(others.map((c) => c.id))).map((m) => m.id)
    const place = (ok: string[]) => placeStudents(ctx(), { membershipIds, classId: next.id, confirmed: ok })
    const asked = await once('placement of two classes: dialog', S, [[]], place, () => `${membershipIds.length} students`)
    if (!asked.success) good(await once('placement of two classes: save', S, [warned(asked)], place))

    // Results of the next year by the hand of admin, before its end
    const waiting = await db.classMembership.findMany({ where: { kind: 'MAIN', result: null, endedOn: null, class: { academicYearId: a.years.get(2027) } }, select: { id: true } })
    const results = waiting.slice(0, 250).map(({ id }) => ({ id, shown: null }))
    const record = (confirmed: string[]) => recordYearResult(adminNow(), { memberships: results, result: 'PASSED', confirmed })
    const confirmed = warned(await once('results by hand: dialog', S, [[]], record, () => `${results.length} students`))
    good(await once('results by hand: save', S, [confirmed], record))
  })

  it('stays below the limits', () => {
    const slow = rows.filter(({ times, limit }) => middle(times) > limit).map(({ what, times, limit }) => `${what}: ${Math.round(middle(times))} ms, limit ${limit}`)
    expect(slow).toEqual([])
  })
})
