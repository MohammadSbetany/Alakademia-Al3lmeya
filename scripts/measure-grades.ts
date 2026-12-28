// How fast are the grades in an academy with 1,000 students after four years? (grades 13.7, design §15).
// How to run it and to read the result: docs/deployment.md
import { randomBytes } from 'node:crypto'
import { availableParallelism, loadavg } from 'node:os'
import { mock } from 'node:test'
import { parseArgs } from 'node:util'
import { getResultsPage, getStudentRecord, getWaitingCount, getWaitingPage, hebronDay, hebronNow, placeStudents, type Outcome } from '@/lib/academics'
import { recordYearResult, setNextClass } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { oneState } from '@/lib/db/one-state'
import { readyEnrollments, waitingForResult, waitingResults } from '@/lib/db/queries/grade-lists'
import {
  activitiesPage, adminGrades, adminRecitations, decisionsPage, enrollmentPage, percentagesPage, recordGrades, releasePage, resultGrades, teacherGrades,
  teacherRecitations, waitingResultsPage,
} from '@/lib/db/queries/grade-pages'
import { currentExams } from '@/lib/db/queries/own-exams'
import { openReportCount } from '@/lib/db/queries/question-reports'
import { gradesInClass, myGrades } from '@/lib/db/queries/student-grades'
import { yearOutcome } from '@/lib/db/queries/year-outcome'
import { getFollowUpCount, getRequestCount, getTeacherWork } from '@/lib/exams'
import { saveActivities } from '@/lib/grades/activities'
import { stoppedMoves } from '@/lib/grades/automatic'
import { changePassMark, changePercentages, MAX_OFFERINGS, MAX_STUDENTS, releaseGrades, type Shares } from '@/lib/grades/operations'
import { getMissingCount, getStudentToday, getTeacherToday } from '@/lib/lectures'
import { getMarks, getReadyExam, getReadyResults } from '@/lib/ready-results'
import { as, SeedError } from './dev-seed/tools'
import { migrate, refusedContent, refusedMeasureDatabase } from './measure-exam-data'
import { largeAcademy, NOW, type Academy } from './measure-grades-data'
import { runScript } from './run-script'

const now = NOW
const S = 1000

// ---- What is measured ----

const problems: string[] = []
const time = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`)

/** P2028: Prisma ended the transaction, because it took longer than the site allows. A user would get an error, and nothing would be saved */
async function stoppable<T>(what: string, run: () => Promise<T>): Promise<T> {
  const from = performance.now()
  try {
    return await run()
  } catch (error) {
    if ((error as { code?: string }).code === 'P2028') console.log(`WRONG ${what}: stopped after ${time(performance.now() - from)}`)
    throw error
  }
}

type Note<T> = (last: T) => string | number | Promise<string>
/** Runs once for each item, after one run that fills the caches as on a site in use. `allowed`: for the middle time */
async function measure<I, T>(what: string, allowed: number, items: I[], run: (item: I) => Promise<T>, note: Note<T> = () => ''): Promise<T> {
  await stoppable(what, () => run(items[0]))
  return once(what, allowed, items, run, note)
}
/** For changes: every run counts */
async function once<I, T>(what: string, allowed: number, items: I[], run: (item: I) => Promise<T>, note: Note<T> = () => ''): Promise<T> {
  let last: T
  const times: number[] = []
  for (const item of items) {
    const from = performance.now()
    last = await stoppable(what, () => run(item))
    times.push(performance.now() - from)
  }
  times.sort((a, b) => a - b)
  const middle = times[Math.floor(times.length / 2)]
  const isGood = middle <= allowed
  const text = await note(last!)
  const slowest = times.length > 1 ? `Half in ${time(middle)}, slowest ${time(times.at(-1)!)}` : time(middle)
  console.log(`${isGood ? 'ok   ' : 'WRONG'} ${what}${text === '' ? '' : ` (${text})`}: ${slowest} (allowed: ${time(allowed)})`)
  if (!isGood) problems.push(what)
  return last!
}
const again = (times: number) => Array.from({ length: times }, () => null)
const warned = <T>(outcome: Outcome<T>): string[] => {
  if (outcome.success || 'error' in outcome) throw new SeedError('error' in outcome ? outcome.error : 'no warnings')
  return outcome.warnings.map((w) => w.fingerprint)
}
const good = <T>(outcome: Outcome<T>): T => {
  if (!outcome.success) throw new SeedError('error' in outcome ? outcome.error : 'warnings')
  return outcome.data
}

async function measureAll(a: Academy): Promise<void> {
  const ctx = () => as({ id: a.admin, role: 'ADMIN' }, now)
  const current = () => a.offerings.filter((o) => o.year === 2026)
  /** Of the first semester, so its grades are released */
  const large = () => current().find((o) => o.shared && o.semester === 'FIRST' && o.studyYear === 2)!
  const small = () => current().find((o) => !o.shared && o.semester === 'FIRST' && o.studyYear === 2)!
  const inOffering = (offeringId: string) => a.enrollments.filter((e) => e.offeringId === offeringId && !e.endedOn)

  const pages = async () => {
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
  }

  const lists = async () => {
    const lists = {
      ready: () => oneState((tx) => readyEnrollments(tx, now)), waiting: () => oneState((tx) => waitingResults(tx, now)), decisions: () => oneState((tx) => waitingForResult(tx, now)),
    }
    await measure('list: ready for the release', S, again(5), lists.ready, (l) => l.length)
    await measure('list: results that wait', S, again(5), lists.waiting, (l) => l.length)
    await measure('list: students that wait', S, again(5), lists.decisions, (l) => l.length)
    await measure('page: results that wait', S, again(5), () => oneState((tx) => waitingResultsPage(tx, 1, now)))
    await measure('page: students that wait', S, again(5), () => oneState((tx) => decisionsPage(tx, 1, now)))
    await measure('dashboard: the three numbers', 1.7 * S, again(5), () => Promise.all([lists.ready(), lists.waiting(), lists.decisions()]))
    // All that the page counts, each number once, also when it stands at the top and on a card
    const admin = { id: a.admin, role: 'ADMIN' as const }
    await measure('main page of admin: all its numbers', 1.7 * S, again(5), () => Promise.all([
      lists.ready(), lists.waiting(), lists.decisions(), getWaitingCount(), getFollowUpCount(admin), getRequestCount(admin), getMissingCount(), openReportCount(db),
    ]), ([, , , ...others]) => `the others: ${others.join(', ')}`)
  }

  const mainPages = async () => {
    // Six days before the midterms of the second semester, with lectures on this day
    const day = new Date('2027-04-04T06:00:00Z')
    const old = [...new Set(inOffering(current().find((o) => o.studyYear === 4 && o.shared)!.id).map((e) => e.studentId))].slice(0, 25)
    await measure('main page of a student', 100, old, (id) => Promise.all([currentExams(db, id, day), getStudentToday(id, hebronNow(day))]),
      ([exams, lectures]) => `${exams.next ? 'with' : 'without'} a next exam, ${lectures.today.length} lectures`)
    await measure('main page of a teacher', 100, a.teachers.slice(0, 25), (id) => Promise.all([getTeacherToday(id, hebronNow(day)), getTeacherWork(id)]),
      ([lectures, work]) => `${lectures.today.length} lectures, ${work.length} rows that wait`)
  }

  const readyResults = async () => {
    const [large] = current().filter((o) => o.shared && o.semester === 'SECOND')
    const page = await measure('ready results: page of 20 exams', S, again(5), () => getReadyResults({}, now), (p) => `${p.pages} pages`)
    await measure('ready results: marks of 20 exams', S, again(5), () => getMarks(page.exams.map((e) => e.id), null, now))
    const view = await measure('ready results: one exam, all classes', 100, again(9), () => getReadyExam(large.exams[1].id, undefined, now), (v) => (typeof v === 'string' ? v : `${v.classes.length} classes`))
    if (typeof view === 'string' || view.classes.length !== 7) throw new SeedError('not all classes')
  }

  const sharesAndPassMark = async () => {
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
  }

  const activities = async () => {
    const o = current().find((x) => x.shared && x.semester === 'SECOND' && x.studyYear === 1)!
    const page = (await oneState((tx) => activitiesPage(tx, { id: a.admin, role: 'ADMIN' }, o.id, now)))!
    await once('activities: save a large form', S, [page], (p) => saveActivities(ctx(), {
      offeringId: o.id, percentage: p.percentage, grades: p.rows.map((r) => ({ id: r.id, value: r.text === '8.5' ? '8' : '8.5', seen: [r.value] })),
    }).then(good), () => `${page.rows.length} students`)
  }

  /** Classes whose students passed, but have no next class yet */
  const unconnected = () => a.classes.filter((c) => c.year === 2026 && c.studyYear === 1).slice(0, 3)
  const releases = async () => {
    await db.class.updateMany({ where: { id: { in: unconnected().map((c) => c.id) } }, data: { nextClassId: null } })
    const all = await readyEnrollments(db, now)
    const byStudent = Map.groupBy(all, (e) => e.studentId)
    const release = async (what: string, allowed: number, chosen: typeof all) => {
      const offerings = [...Map.groupBy(chosen, (e) => e.offering.id)].map(([offeringId, list]) => ({ offeringId, ready: list.map((e) => e.id) }))
      if (offerings.length > MAX_OFFERINGS || chosen.length > MAX_STUDENTS) throw new SeedError('more than one release')
      const run = (confirmed: string[]) => releaseGrades(ctx(), { offerings, confirmed })
      const size = `${offerings.length} offerings, ${chosen.length} grades`
      const asked = await once(`${what}: dialog`, S, [[]], run, () => size)
      const count = async () => ({
        results: await db.classMembership.count({ where: { result: { not: null } } }), moved: await db.classMembership.count({ where: { class: { academicYearId: a.years.get(2027) } } }),
      })
      const before = await count()
      if (asked.success) throw new SeedError('no warnings')
      good(await once(`${what}: save`, allowed, [warned(asked)], run, async () => {
        const after = await count()
        return `${after.results - before.results} year results, ${after.moved - before.moved} moves`
      }))
    }
    // Both limits at once: every subject of a third of the students
    const third = [...byStudent.values()].flat().slice(0, Math.min(MAX_STUDENTS, all.length / 3))
    await release('release at both limits', 3 * S, third)
    const left = all.filter((e) => !third.includes(e))
    const shared = new Set(a.offerings.filter((o) => o.shared).map((o) => o.id))
    const others = left.filter((e) => !shared.has(e.offering.id))
    for (let i = 0; i < others.length; i += MAX_STUDENTS) await release(`release ${i / MAX_STUDENTS + 2}, nobody complete`, 3 * S, others.slice(i, i + MAX_STUDENTS))
    // The last subject of everybody else, so all of them get a result and move
    const last = left.filter((e) => shared.has(e.offering.id))
    await release('release of the last subject', 10 * S, last)
    await measure('then the summary of the year', S, again(5), () => oneState((tx) => yearOutcome(tx, last.map((e) => e.id), now, now)), (y) => `${y?.moved.length} classes`)
  }

  const classes = async () => {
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
    good(await once('next class: set, and its students move', S, [next.id], (nextClassId) => setNextClass(ctx(), { id: one.id, nextClassId }), async () => `${(await inNext()) - before} moves`))
    // Those with a subject of the class from before are refused, each with the own name
    const membershipIds = (await waitIn(others.map((c) => c.id))).map((m) => m.id)
    const place = (ok: string[]) => placeStudents(ctx(), { membershipIds, classId: next.id, confirmed: ok })
    const asked = await once('placement of two classes', S, [[]], place, () => `${membershipIds.length} students`)
    if (!asked.success) good(await once('placement of two classes: after the warnings', S, [warned(asked)], place))

    // Results of the next year by the hand of admin, before its end
    const waiting = await db.classMembership.findMany({ where: { kind: 'MAIN', result: null, endedOn: null, class: { academicYearId: a.years.get(2027) } }, select: { id: true } })
    const results = waiting.slice(0, 250).map(({ id }) => ({ id, shown: null }))
    const record = (confirmed: string[]) => recordYearResult(ctx(), { memberships: results, result: 'PASSED', confirmed })
    const confirmed = warned(await once('results by hand: dialog', S, [[]], record, () => `${results.length} students`))
    good(await once('results by hand: save', S, [confirmed], record))
  }

  for (const [title, run] of [
    ['Pages', pages],
    ['The three lists and the dashboard', lists],
    ['The main pages of students and teachers', mainPages],
    ['Ready results', readyResults],
    ['Percentages and pass mark', sharesAndPassMark],
    ['Activities', activities],
    ['Large releases, with the year results and the moves to the next year', releases],
    ['Results by hand, the waiting lists and the placement of a class', classes],
  ] as const) {
    console.log(`\n${title}`)
    await run()
  }
}

// ---- The command ----

const USAGE = `Usage: npm run measure:grades -- [--students=1000]
  --students  how many students the academy has, 100 to 1000. A quarter of them shows whether a time grows faster than the academy`

function readStudents(): number | null {
  try {
    const { values } = parseArgs({ options: { students: { type: 'string', default: '1000' } } })
    const students = Number(values.students)
    return Number.isInteger(students) && students >= 100 && students <= 1000 ? students : null
  } catch {
    return null
  }
}

async function runAll(students: number): Promise<string | void> {
  const notEmpty = await refusedContent()
  if (notEmpty) return notEmpty
  console.log(`Making an academy with ${students} students and four years of grades…`)
  mock.timers.enable({ apis: ['Date'], now }) // Some pages read the clock themselves
  const academy = await largeAcademy(students)
  const [cores, load] = [availableParallelism(), loadavg()[0]]
  console.log(`      ${Object.entries(academy.rows).map(([name, count]) => `${count} ${name}`).join(', ')}`)
  console.log(`      ${cores} cores, load ${load.toFixed(1)}`)
  if (load > cores / 2) console.log('      NOTE: the computer was busy before the start, so the times can be too long.')
  await measureAll(academy)
  console.log('')
  if (problems.length > 0) return `Not good enough: ${problems.length} of the lines above are WRONG. What to do: docs/deployment.md, "The speed of the grades"`
  console.log('Everything is good.')
}

process.noDeprecation = true
const students = readStudents()
const address = process.env.MEASURE_DATABASE_URL
const refused = students ? refusedMeasureDatabase(address) : USAGE
if (refused) {
  console.error(refused)
  process.exitCode = 1
} else {
  // Never the values of the real site: this command does not read .env, and the secret is only for this run
  Object.assign(process.env, {
    DATABASE_URL: address, HMAC_SECRET: randomBytes(32).toString('hex'), HMAC_SECRET_EXTRA: '', NODE_ENV: 'development', STORAGE_DRIVER: '',
  })
  await runScript(async () => {
    migrate(address!)
    return runAll(students!)
  })
}
