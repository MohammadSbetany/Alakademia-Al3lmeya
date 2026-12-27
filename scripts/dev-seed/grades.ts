import { saveActivities } from '@/lib/grades/activities'
import { changePercentages, releaseGrades, saveAdminGrade } from '@/lib/grades/operations'
import { recordRecitations, setRequiredHizb } from '@/lib/grades/recitations'
import { entryKey } from '@/lib/grades/staff-view'
import { isReady } from '@/lib/grades'
import { db } from '@/lib/db'
import { percentagesOf } from '@/lib/db/queries/grade-changes'
import { loadFacts } from '@/lib/db/queries/grade-facts'
import * as recitations from '@/lib/db/queries/semester-recitations'
import type { Person } from './people'
import { addDays, as, done, earlier, pastMoment, type World } from './tools'

// Grades and semester recitations. A grade that somebody has entered or cleared, and an enrollment that was released once,
// are left alone

/** Which part of its percentage the student got */
type Shares = { activities?: number; midterm?: number; final?: number }

/** Out of the percentage, in halves */
const points = (max: string, share: number) => String(Math.round(Number(max) * share * 2) / 2)

const enrollmentOf = (student: Person, offeringId: string) =>
  db.enrollment.findFirst({
    where: { studentId: student.id, offeringId, endedOn: null, membership: { mistakeActionId: null }, gradeReleases: { none: {} } },
    select: { id: true, enteredGrades: { select: { examId: true } } },
  })

/** Admin enters what is given here, with the operations of the two forms */
async function enter(world: World, offeringId: string, student: Person, shares: Shares, moment?: Date): Promise<void> {
  const ctx = as(world.people.admin, moment ?? pastMoment(world.now, world.begin, '13:00'))
  const enrollment = await enrollmentOf(student, offeringId)
  if (!enrollment) return
  const percentages = (await percentagesOf(db, offeringId))!
  const had = new Set(enrollment.enteredGrades.map(({ examId }) => examId))

  const activities = percentages.get('activities')!
  if (shares.activities !== undefined && !had.has(null) && Number(activities) > 0) {
    const grades = [{ id: enrollment.id, value: points(activities, shares.activities), seen: [null] }]
    await done(() => saveActivities(ctx, { offeringId, percentage: String(Number(activities)), grades }))
  }
  for (const type of ['MIDTERM', 'FINAL'] as const) {
    const share = type === 'MIDTERM' ? shares.midterm : shares.final
    if (share === undefined) continue
    const exam = await db.exam.findFirst({ where: { offeringId, type, cancelledAt: null }, select: { id: true } })
    if (!exam || had.has(exam.id) || !(Number(percentages.get(exam.id)) > 0)) continue
    const [facts] = await loadFacts(db, [enrollment.id], ctx.clock())
    const input = { enrollmentId: enrollment.id, part: exam.id, seen: entryKey(facts, exam.id), seenResult: null }
    const value = points(percentages.get(exam.id)!, share)
    await done((confirmed) => saveAdminGrade(ctx, { ...input, value, confirmed }))
  }
}

/** The subjects of the year before: two are released, with one failed subject for two of the students */
async function lastYear(world: World): Promise<void> {
  const { people: { admin, waiting, repeating, undecided, notRecited }, lastYear: { hadith, aqida, sira }, now, begin } = world
  const all = (share: number): Shares => ({ activities: share, midterm: share, final: share })
  const released: [string, [Person, number][]][] = [
    [hadith, [[waiting, 0.9], [repeating, 0.45], [undecided, 0.8]]],
    [aqida, [[waiting, 0.7], [repeating, 0.85], [undecided, 0.4]]],
  ]
  const offerings: { offeringId: string; ready: string[] }[] = []
  for (const [offeringId, students] of released) {
    const ready: string[] = []
    for (const [student, share] of students) {
      await enter(world, offeringId, student, all(share))
      const enrollment = await enrollmentOf(student, offeringId)
      const [facts] = enrollment ? await loadFacts(db, [enrollment.id], now) : []
      if (facts && isReady(facts)) ready.push(facts.id)
    }
    if (ready.length > 0) offerings.push({ offeringId, ready })
  }
  if (offerings.length > 0) {
    const ctx = as(admin, pastMoment(now, begin, '14:00'))
    await done((confirmed) => releaseGrades(ctx, { offerings, confirmed }))
  }
  // Complete, and not released: ready on the release page
  await enter(world, sira, notRecited, all(0.75))
}

/** الحديث of now: the activities get 10 in place of 20, so the percentages add up to 90 */
async function ninetyPercent(world: World): Promise<void> {
  const { now, begin, people: { admin, first, second, repeating }, hadithOfferingId: offeringId } = world
  const percentages = (await percentagesOf(db, offeringId))!
  const { activities, ...exams } = Object.fromEntries(percentages)
  const changedBefore = await db.auditLog.count({
    where: { action: 'grade_percentages_changed', details: { path: ['offeringId'], equals: offeringId } },
  })
  if (changedBefore === 0 && Number(activities) === 20) {
    const seen = { activities, exams }
    const ctx = as(admin, pastMoment(now, begin, '12:30'))
    await done((confirmed) => changePercentages(ctx, { offeringId, seen, wanted: { activities: '10', exams }, confirmed }))
  }
  await enter(world, offeringId, first, { activities: 0.8 })
  await enter(world, offeringId, second, { activities: 0.9 })
  await enter(world, offeringId, repeating, { activities: 0.75 })
}

/** التفسير: partial grades. In the evening class the midterm has ended and its results are still hidden */
async function partial(world: World): Promise<void> {
  const { now, today, people: { first, second, third, fourth, transferred }, tafsir } = world
  for (const [student, share] of [[first, 0.9], [second, 0.95], [fourth, 0.6]] as const) {
    await enter(world, tafsir.offeringId, student, { activities: share })
  }
  for (const [student, share] of [[third, 0.7], [transferred, 0.85]] as const) {
    await enter(world, tafsir.eveningOfferingId, student, { activities: share })
  }
  // Admin entered a midterm grade before the results came out, so the result waits for a decision
  const enrollment = await enrollmentOf(fourth, tafsir.offeringId)
  const attempts = await db.examAttempt.count({
    where: { studentId: fourth.id, exam: { offeringId: tafsir.offeringId, type: 'MIDTERM' } },
  })
  if (enrollment && attempts > 0) {
    await enter(world, tafsir.offeringId, fourth, { midterm: 0.75 }, pastMoment(now, addDays(today, -13), '10:00'))
  }
}

/** The first semester of the first study year. The second one gets no required hizb */
async function semesterRecitation({ now, today, people: { admin, first, second }, mainClassId: classId }: World): Promise<void> {
  const semester = 'FIRST' as const
  const place = await recitations.findClassSemester(db, classId, semester)
  if (!place || place.startsOn > today) return
  const ctx = as(admin, now)
  if (!(await recitations.findRequiredHizb(db, 1, semester))) {
    await done(() => setRequiredHizb(ctx, { studyYear: 1, semester, seen: [], numbers: [59, 60] }))
  }
  const hizb = (await recitations.findRequiredHizb(db, 1, semester))!
  const period = { academicYearId: place.academicYearId, semester }
  const ids = [first.id, second.id]
  // A cancelled one counts too: somebody has decided about it
  const had = new Set((await db.semesterRecitation.findMany({ where: { ...period, studentId: { in: ids } } })).map((r) => r.studentId))
  const here = new Set(
    (await recitations.mainClassesIn(db, ids, period)).filter((m) => m.classId === classId).map((m) => m.studentId)
  )
  const results = [{ studentId: first.id, result: 'PASSED' as const }, { studentId: second.id, result: 'NOT_PASSED' as const }]
    .filter(({ studentId }) => here.has(studentId) && !had.has(studentId))
  if (results.length === 0) return
  const recitedOn = earlier(addDays(place.startsOn, 14), today)
  await done(() => recordRecitations(ctx, { classId, semester, recitedOn, hizb, results }))
}

/** After the exams: the midterm of التفسير has its results then */
export async function seedGrades(world: World): Promise<void> {
  await lastYear(world)
  await ninetyPercent(world)
  await partial(world)
  await semesterRecitation(world)
}
