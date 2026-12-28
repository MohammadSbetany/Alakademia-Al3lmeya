// The made-up academy of `npm run measure:grades`, as it can really be after four years. Nobody can log in to its accounts
import { randomUUID as id } from 'node:crypto'
import type { Prisma } from '@/generated/prisma/client'
import type { EndKind, Semester, YearResult } from '@/generated/prisma/enums'
import { toColumn } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { computeIdNumberHmac } from '@/lib/security'
import { questionKeys } from '@/lib/question-bank'

/** The same seed gives the same world, except for the IDs */
export function random(seed: number) {
  let a = seed
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    chance: (p: number) => next() < p,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(l: T[]) => l[Math.floor(next() * l.length)],
  }
}

/** All exams of the fourth year are over. The grades of its second semester are not released yet */
export const NOW = new Date('2027-07-05T10:00:00Z')
export const TODAY = '2026-12-28'
const past = (d: Date | string) => +new Date(d) <= Date.parse('2026-12-28T00:00:00Z')
const FIRST = 2022
const LAST = 2026
const CLASSES = 2
const QUESTIONS = 40
const BANK = 800
const TEACHERS = 60
const ADMINS = 3
const TRANSFER = '12-01'

const at = (day: string, hour = 8) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00Z`)
async function inPieces<T>(all: T[], save: (piece: T[]) => Promise<unknown>, size = 1500) {
  for (let i = 0; i < all.length; i += size) await save(all.slice(i, i + size))
}

type Exam = { id: string; type: 'MIDTERM' | 'FINAL' | 'ADDITIONAL' | 'DEMO'; percentage: number; day: string; released: Date; corrected: Date | null }
type Offering = {
  id: string; subjectId: string; year: number; semester: Semester; studyYear: number
  /** All classes of the study year take it together */
  shared: boolean
  activities: number; exams: Exam[]
}
type Class = { id: string; year: number; studyYear: number; offerings: Offering[] }
type Attempt = { id: string; examId: string; studentId: string; makeupId: string | null; enrollmentId: string; startedAt: Date; right: number }
type Enrollment = Prisma.EnrollmentCreateManyInput & { id: string }

/** With 1,000 students: 28 classes and 60 offerings in each semester, 4 of them with 250 students */
  const FIRST_NAMES = ['أحمد', 'إبراهيم', 'عبد الله', 'عمر', 'خالد', 'يوسف', 'مريم', 'عائشة', 'فاطمة', 'سارة', 'هدى', 'آمنة', 'حمزة', 'بلال']
  const FAMILIES = ['التميمي', 'الجعبري', 'القواسمي', 'أبو سنينة', 'النتشة', 'الشريف', 'الحموري', 'سلهب', 'دويك', 'عمرو', 'الأطرش', 'زاهدة']

export async function largeAcademy(students: number) {
  const r = random(7)
  const admins = Array.from({ length: ADMINS }, () => id())
  const admin = admins[0]
  const teachers = Array.from({ length: TEACHERS }, () => id())
  let people = 0
  const person = (userId: string, fullName: string, role: 'ADMIN' | 'TEACHER' | 'STUDENT', createdAt = at('2022-08-01')) => {
    const n = ++people
    const idNumber = '000' + String(100000 + n)
    return { id: userId, fullName, phoneNumber: '0599' + String(100000 + (r.chance(0.2) ? n - 1 : n)), idNumberHmac: computeIdNumberHmac(idNumber), idNumberLast4: idNumber.slice(-4), role, createdAt } as Prisma.UserCreateManyInput
  }
  const users: Prisma.UserCreateManyInput[] = [...admins.map((a, i) => person(a, `المدير ${['سليم', 'نادر', 'رائد'][i]}`, 'ADMIN')), ...teachers.map((t, i) => { const p = person(t, `${FIRST_NAMES[i % 14]} ${FIRST_NAMES[(i * 5 + 3) % 14]} ${FAMILIES[i % 12]}`, 'TEACHER'); if (i >= 50) p.deactivatedAt = at('2025-08-01'); return p })]

  // ---- Years, subjects, questions, classes, offerings and exams. The year after the last one has classes and no students yet ----

  const years = new Map<number, string>()
  for (let y = FIRST; y <= LAST; y++) years.set(y, id())
  const subjects = [1, 2, 3, 4].flatMap((studyYear) => (['FIRST', 'SECOND'] as const).flatMap((semester) =>
    [1, 2, 3].map((k) => ({ id: id(), studyYear, semester, k, questions: Array.from({ length: BANK }, () => id()) }))
  ))
  const classes: Class[] = []
  const offerings: Offering[] = []
  const lectures: Prisma.LectureCreateManyInput[] = []
  const examQuestions: Prisma.ExamQuestionCreateManyInput[] = []
  for (let year = FIRST; year <= LAST; year++) {
    for (const studyYear of [1, 2, 3, 4]) {
      const own = Array.from({ length: CLASSES }, (): Class => ({ id: id(), year, studyYear, offerings: [] }))
      classes.push(...own)
      for (const s of subjects.filter((x) => x.studyYear === studyYear)) {
        const newOffering = (): Offering => {
          const [middle, end] = s.semester === 'FIRST' ? [`${year}-11-10`, year === LAST && studyYear === 2 && s.k === 3 ? '2026-12-27' : `${year + 1}-01-10`] : [`${year + 1}-04-10`, `${year + 1}-06-10`]
          const extra = r.chance(0.1)
          const exam = (type: Exam['type'], percentage: number, day: string): Exam => {
            // Two days after the end the makeup exams are over too. A correction comes after the release of the grades
            const released = new Date(at(day).getTime() + 8 * 86_400_000)
            const corrected = year < LAST && r.chance(0.05) ? at(s.semester === 'FIRST' ? `${year + 1}-02-15` : `${year + 1}-07-04`) : null
            return { id: id(), type, percentage, day, released, corrected }
          }
          const o: Offering = {
            id: id(), subjectId: s.id, year, semester: s.semester, studyYear, shared: s.k === 3, activities: extra ? 10 : 20,
            exams: [
              exam('MIDTERM', 40, middle), exam('FINAL', 40, end), ...(extra ? [exam('ADDITIONAL', 10, middle)] : []),
              ...(r.chance(0.5) ? [exam('DEMO', 0, middle)] : []),
            ],
          }
          for (const x of o.exams) {
            const from = r.int(0, s.questions.length - QUESTIONS)
            for (let i = 0; i < QUESTIONS; i++) {
              examQuestions.push({ id: id(), examId: x.id, questionId: s.questions[from + i], version: 1, position: i + 1, points: 1, addedAt: at(`${FIRST}-09-01`) })
            }
          }
          // Each subject of a class has its own days, so nothing overlaps
          const start = Date.parse(s.semester === 'FIRST' ? `${year}-09-06` : `${year + 1}-02-07`)
          for (let week = 0; week < 14; week++) {
            for (const day of [s.k - 1, s.k + 2]) {
              lectures.push({
                offeringId: o.id, day: new Date(start + (week * 7 + day) * 86_400_000), startTime: new Date('1970-01-01T16:00:00Z'),
                endTime: new Date('1970-01-01T17:30:00Z'), createdAt: at(`${year}-09-01`),
              })
            }
          }
          offerings.push(o)
          return o
        }
        const together = s.k === 3 ? newOffering() : null
        for (const c of own) c.offerings.push(together ?? newOffering())
      }
    }
  }
  const classAt = (year: number, studyYear: number, k: number) => classes.filter((c) => c.year === year && c.studyYear === studyYear)[k % CLASSES]

  // ---- Students. Every year a quarter of them starts, and those of the years before the first one start in years 2 to 4 ----

  const actions: Prisma.StudentActionCreateManyInput[] = []
  const memberships: (Prisma.ClassMembershipCreateManyInput & { id: string })[] = []
  const enrollments: Enrollment[] = []
  const moves: Prisma.EnrollmentMoveCreateManyInput[] = []
  const makeups: Prisma.ExamMakeupCreateManyInput[] = []
  const attempts: Attempt[] = []
  const entered: Prisma.EnteredGradeCreateManyInput[] = []
  const decisions: Prisma.ExamResultDecisionCreateManyInput[] = []
  const releases: Prisma.GradeReleaseCreateManyInput[] = []
  const recitations: Prisma.Year3RecitationCreateManyInput[] = []
  const semesterRecitations: Prisma.SemesterRecitationCreateManyInput[] = []
  const quality = { FULL: [40, 40], GOOD: [24, 39], BAD: [4, 14] } as const

  let student = 0
  const addStudent = (intake: number) => {
    const studentId = id()
    const k = student++
    users.push(person(studentId, `${r.pick(FIRST_NAMES)} ${r.pick(FIRST_NAMES)} ${r.pick(FIRST_NAMES)} ${r.pick(FAMILIES)}`, 'STUDENT', at(`${Math.max(FIRST, intake)}-08-20`)))
    if (intake < LAST - 3 && r.chance(0.4)) users.at(-1)!.deactivatedAt = at('2026-08-01')
    const act = (when: Date, byAdmin = true) => {
      const actionId = id()
      actions.push({ id: actionId, studentId, recordedById: byAdmin ? admin : null, createdAt: when })
      return actionId
    }
    const join = (c: Class, kind: 'MAIN' | 'SUBJECT_ONLY', day: string, startActionId: string = act(at(day))) => {
      const m = { id: id(), studentId, classId: c.id, kind, startedOn: toColumn(day), startActionId, openedAt: at(day), createdAt: at(day) }
      memberships.push(m)
      return memberships.at(-1)!
    }
    const enroll = (m: { id: string }, o: Offering, day: string, source: 'CLASS' | 'REPEAT', startActionId: string, transferredFromId?: string) => {
      const e: Enrollment = {
        id: id(), studentId, membershipId: m.id, offeringId: o.id, countedStudyYear: o.studyYear, countedYearSource: source,
        startedOn: toColumn(day), startActionId, transferredFromId, createdAt: at(day),
      }
      enrollments.push(e)
      return e
    }
    const end = (row: Enrollment | (typeof memberships)[number], kind: EndKind, day: string, actionId: string) =>
      Object.assign(row, { endedOn: toColumn(day), endKind: kind, endActionId: actionId })

    /** Sits the exams from `from` until `until`, and returns the points of each */
    const sit = (e: Enrollment, o: Offering, fails: boolean, from: string, until: string) => {
      const results = new Map<string, { attemptId: string | null; points: number; before?: { attemptId: string | null; points: number } }>()
      for (const x of o.exams.filter((exam) => exam.day >= from && exam.day <= until)) {
        const right = () => { const [lo, hi] = quality[fails ? 'BAD' : r.chance(0.06) ? 'FULL' : 'GOOD']; return r.int(lo, hi) }
        const attempt = (startedAt: Date, makeupId: string | null) => {
          const a = { id: id(), examId: x.id, studentId, makeupId, enrollmentId: e.id, startedAt, right: right() }
          attempts.push(a)
          return { attemptId: a.id, points: a.right }
        }
        const makeup = (from: Date) => {
          const makeupId = id()
          makeups.push({ id: makeupId, examId: x.id, studentId, startsAt: from, endsAt: new Date(from.getTime() + 3 * 3_600_000), createdById: admin, createdAt: from })
          return attempt(from, makeupId)
        }
        if (r.chance(0.03)) results.set(x.id, r.chance(0.75) ? makeup(new Date(at(x.day).getTime() + 5 * 86_400_000)) : { attemptId: null, points: 0 })
        else {
          const first = attempt(new Date(at(x.day).getTime() + r.int(0, 5400) * 1000), null)
          // After the release of the grades, so the new result waits for a decision of admin
          const late = o.year === LAST && o.semester === 'FIRST' && x.type !== 'DEMO' && r.chance(0.01)
          results.set(x.id, late ? { ...makeup(at(`${LAST + 1}-06-20`)), before: first } : first)
        }
      }
      return results
    }

    /** Everything about one subject until its release. Returns whether it is passed, and null without a final grade */
    const grade = (e: Enrollment, o: Offering, fails: boolean, from = '', moved?: { id: string; results: ReturnType<typeof sit>; exams: Exam[] }): boolean | null => {
      const results = sit(e, o, fails, from, '9999')
      const complete = !r.chance(o.year === LAST && o.semester === 'SECOND' ? 0.03 : 0.003)
      const released = at(o.semester === 'FIRST' ? `${o.year + 1}-01-25` : `${o.year + 1}-07-02`)
      const activities = fails ? r.int(0, 20) / 20 : r.int(12, 20) / 20
      if (complete) {
        const times = r.chance(0.1) ? 2 : 1
        for (let number = 1; number <= times; number++) {
          entered.push({
            enrollmentId: e.id, offeringId: o.id, examId: null, number, value: number < times ? 0 : activities * o.activities, outOf: o.activities,
            savedById: teachers[k % 30], savedAt: new Date(released.getTime() - (4 - number) * 86_400_000),
          })
        }
      }
      let total = activities * o.activities
      const used: Prisma.ExamResultDecisionCreateManyInput[] = []
      for (const x of o.exams.filter((exam) => exam.type !== 'DEMO')) {
        const old = x.day < from ? moved?.results.get(moved.exams.find((y) => y.type === x.type)?.id ?? '') : undefined
        const result = old ?? results.get(x.id) ?? { attemptId: null, points: 0 }
        const byAdmin = r.chance(0.005)
        const points = byAdmin ? Math.max(24, result.points) : result.points
        total += (points / QUESTIONS) * x.percentage
        if (byAdmin) {
          entered.push({
            enrollmentId: e.id, offeringId: o.id, examId: x.id, number: 1, value: (points / QUESTIONS) * x.percentage, outOf: x.percentage,
            savedById: admin, savedAt: new Date(released.getTime() - 86_400_000),
          })
          continue
        }
        const decide = (number: number, { attemptId, points: decided }: { attemptId: string | null; points: number }, decidedAt: Date) => used.push({
          enrollmentId: e.id, offeringId: o.id, examId: x.id, number, kind: 'USED', attemptId: old ? null : attemptId,
          movedFromId: old && old.attemptId ? moved!.id : null, points: old && !old.attemptId ? 0 : decided, total: QUESTIONS, decidedById: admin, decidedAt,
        })
        const live = ('before' in result && result.before) || result
        // The correction gave everybody who took the exam one more point
        const wasLess = x.corrected && live.attemptId && live.points > 0 && !old
        decide(1, wasLess ? { ...live, points: live.points - 1 } : live, released)
        if (wasLess) decide(2, live, x.corrected!)
      }
      if (!complete || (o.year === LAST && o.semester === 'SECOND')) return null
      decisions.push(...used)
      releases.push({ enrollmentId: e.id, releasedAt: released, releasedById: admin })
      return total >= 60
    }

    let studyYear = Math.max(1, FIRST - intake + 1)
    let repeats: Offering[] = []
    let stayed = false
    for (let year = Math.max(FIRST, intake); year <= LAST && studyYear <= 4; year++) {
      const start = `${year}-09-01`
      const c = classAt(year, studyYear, k)
      let main = join(c, 'MAIN', start)
      const source = stayed ? 'REPEAT' : 'CLASS'
      // In December: one student changes the class, another one leaves
      const change = r.chance(0.03) ? 'TRANSFERRED' : r.chance(0.01) ? 'LEFT' : null
      const day = `${year}-${TRANSFER}`
      const failed: Offering[] = []
      const count = (o: Offering, passed: boolean | null) => { if (passed === false) failed.push(o) }
      const fails = () => r.chance(0.02)
      if (change === null) {
        const startAction = main.startActionId
        for (const o of c.offerings) count(o, grade(enroll(main, o, start, source, startAction), o, fails()))
      } else {
        const actionId = act(at(day))
        const own = c.offerings.map((o) => ({ o, e: enroll(main, o, start, source, main.startActionId) }))
        end(main, change, day, actionId)
        if (change === 'LEFT') {
          for (const { o, e } of own) { end(e, 'LEFT', day, actionId); sit(e, o, false, '', day) }
          return
        }
        const target = classAt(year, studyYear, k + 1)
        const old = main
        main = join(target, 'MAIN', day, actionId)
        for (const [i, { o, e }] of own.entries()) {
          const twin = target.offerings[i]
          if (twin === o) {
            Object.assign(e, { membershipId: main.id })
            moves.push({ enrollmentId: e.id, fromMembershipId: old.id, toMembershipId: main.id, movedOn: toColumn(day), actionId, createdAt: at(day) })
            count(o, grade(e, o, fails()))
          } else {
            end(e, 'TRANSFERRED', day, actionId)
            const results = sit(e, o, false, '', day)
            count(twin, grade(enroll(main, twin, day, source, actionId, e.id), twin, fails(), day, { id: e.id, results, exams: o.exams }))
          }
        }
      }
      // The failed subjects of the year before, with the class that has them now
      for (const o of repeats) {
        const other = classAt(year, o.studyYear, k)
        const again = other.offerings.find((x) => x.subjectId === o.subjectId)!
        const single = join(other, 'SUBJECT_ONLY', start)
        const passed = grade(enroll(single, again, start, 'REPEAT', single.startActionId), again, false)
        if (passed !== null && year < LAST) finish(single, passed ? 'PASSED' : 'STAYED', year, false)
      }
      for (const semester of ['FIRST', 'SECOND'] as const) {
        semesterRecitations.push({
          studentId, academicYearId: years.get(year)!, semester, classId: main.classId, studyYear, hizbNumbers: [studyYear * 2 - (semester === 'FIRST' ? 1 : 0)],
          result: r.chance(0.9) ? 'PASSED' : 'NOT_PASSED', recitedOn: toColumn(semester === 'FIRST' ? `${year + 1}-01-12` : `${year + 1}-06-12`),
          recordedById: teachers[k % 30], createdAt: at(semester === 'FIRST' ? `${year + 1}-01-12` : `${year + 1}-06-12`),
        })
      }
      if (studyYear === 2) {
        recitations.push({
          id: id(), studentId, result: r.chance(0.95) ? 'PASSED' : 'NOT_PASSED', recitedOn: toColumn(`${year + 1}-06-15`), recordedById: admin,
          createdAt: at(`${year + 1}-06-15`),
        })
      }
      if (year === LAST) return
      stayed = failed.length > 1
      repeats = stayed ? [] : failed
      finish(main, stayed ? 'STAYED' : 'PASSED', year, failed.length > 0)
      if (!stayed) studyYear++
    }

    function finish(m: (typeof memberships)[number], result: YearResult, year: number, byAdmin: boolean) {
      const when = at(`${year + 1}-07-03`)
      Object.assign(m, { result, resultAt: when, resultActionId: act(when, byAdmin) })
    }
  }
  for (let intake = FIRST - 3; intake <= LAST; intake++) for (let i = 0; i < students / 4; i++) addStudent(intake)

  // ---- Save. In the order of time, as the rows of a real site lie on the disk ----

  const byTime = <T>(rows: T[], time: (row: T) => Date | string | undefined) => rows.sort((a, b) => Number(time(a)) - Number(time(b)))
  await inPieces(users, (data) => db.user.createMany({ data }))
  await db.academicYear.createMany({
    data: [...years].map(([y, yearId]) => ({
      id: yearId, startDate: toColumn(`${y}-09-01`), endDate: toColumn(`${y + 1}-06-30`), semester1Start: toColumn(`${y}-09-01`),
      semester1End: toColumn(`${y + 1}-01-15`), semester2Start: toColumn(`${y + 1}-02-01`), semester2End: toColumn(`${y + 1}-06-30`),
    })),
  })
  await db.subject.createMany({ data: subjects.map((s) => ({ id: s.id, name: SUBJECTS[(s.studyYear - 1) * 6 + (s.semester === 'FIRST' ? 0 : 3) + s.k - 1] })) })
  await db.$transaction(async (tx) => {
    const created = at(`${FIRST}-08-01`)
    const all = subjects.flatMap((s) => s.questions.map((q, i) => ({ id: q, subjectId: s.id, ...questionText(i) })))
    await inPieces(all, (piece) => tx.question.createMany({
      data: piece.map((q) => ({ id: q.id, subjectId: q.subjectId, version: 1, ...questionKeys(q), addedById: admin, createdAt: created })),
    }))
    await inPieces(all, (piece) => tx.questionVersion.createMany({
      data: piece.map((q) => ({
        questionId: q.id, number: 1, text: q.text, options: q.options,
        optionKeys: [1, 2, 3, 4], exactKey: questionKeys(q).exactKey, similarKey: questionKeys(q).similarKey, savedById: admin, createdAt: created,
      })),
    }))
    await inPieces(all, (piece) => tx.answerKey.createMany({
      data: piece.map((q) => ({ questionId: q.id, number: 1, correctKey: r.int(1, 4), difficulty: r.pick(['EASY', 'MEDIUM', 'MEDIUM', 'HARD'] as const) })),
    }))
  }, { timeout: 300_000 })
  const next = (c: Class) => (c.studyYear < 4 && c.year < LAST ? classAt(c.year + 1, c.studyYear + 1, classes.indexOf(c) % CLASSES).id : null)
  await db.class.createMany({
    data: classes.toReversed().map((c) => ({
      id: c.id, name: `${['رجال', 'نساء'][classes.indexOf(c) % CLASSES]} - السنة ${c.studyYear}`, academicYearId: years.get(c.year)!, studyYear: c.studyYear,
      nextClassId: next(c), createdAt: at(`${c.year}-08-15`),
    })),
  })
  await db.offering.createMany({
    data: offerings.map((o) => ({
      id: o.id, subjectId: o.subjectId, academicYearId: years.get(o.year)!, semester: o.semester, activitiesPercentage: o.activities, createdAt: at(`${o.year}-08-15`),
    })),
  })
  await db.classSubject.createMany({
    data: classes.flatMap((c) => c.offerings.map((o) => ({
      classId: c.id, offeringId: o.id, subjectId: o.subjectId, semester: o.semester, createdAt: at(`${c.year}-08-15`),
    }))),
  })
  await db.teacherAssignment.createMany({
    data: offerings.map((o, i) => ({ offeringId: o.id, teacherId: teachers[i % 30], startedOn: toColumn(`${o.year}-09-01`), startedById: admin })),
  })
  await db.teacherAssignment.createMany({
    data: offerings.flatMap((o, i) => [
      ...(i % 5 === 1 ? [{ offeringId: o.id, teacherId: teachers[0], startedOn: toColumn(`${o.year}-09-01`), startedById: admin }].filter(() => i % 30 !== 0) : []),
      { offeringId: o.id, teacherId: teachers[30 + (i % 20)], startedOn: toColumn(`${o.year}-09-01`), startedById: admin },
      ...(o.year < 2025 ? [{ offeringId: o.id, teacherId: teachers[50 + (i % 10)], startedOn: toColumn(`${o.year}-09-01`), startedById: admin, endedOn: toColumn(`${o.year + 1}-06-30`), endedById: admin }] : []),
    ]),
  })
  await inPieces(lectures, (data) => db.lecture.createMany({ data }))
  await db.exam.createMany({
    data: offerings.flatMap((o) => o.exams.map((x) => ({
      id: x.id, offeringId: o.id, type: x.type, percentage: x.percentage, name: { MIDTERM: null, FINAL: null, ADDITIONAL: 'اختبار قصير', DEMO: 'تجريبي' }[x.type],
      createdAt: at(`${o.year}-08-15`),
      ...(x.day < '2027-02-01' && {
        startsAt: at(x.day), endsAt: x.day === '2026-12-27' ? new Date('2026-12-31T20:00:00Z') : at(x.day, 12), durationMinutes: 60, publishedAt: at(`${o.year}-09-15`), createdById: admin,
        correctedAt: x.corrected, releasedAt: x.corrected ? x.released : null, // Only a change of the exam writes it down
      }),
    }))),
  })
  const taken = new Set(offerings.flatMap((o) => o.exams.filter((x) => x.day < '2027-02-01').map((x) => x.id)))
  await inPieces(examQuestions.filter((q) => taken.has(q.examId)), (data) => db.examQuestion.createMany({ data }), 3000)
  await inPieces(byTime(actions, (x) => x.createdAt), (data) => db.studentAction.createMany({ data }))
  await inPieces(byTime(memberships, (x) => x.createdAt), (data) => db.classMembership.createMany({ data }))
  // An old enrollment before the one that continues it
  await inPieces(byTime(enrollments, (x) => x.createdAt), (data) => db.enrollment.createMany({ data }))
  await inPieces(moves, (data) => db.enrollmentMove.createMany({ data }))
  await inPieces(makeups.filter((x) => past(x.createdAt as Date)), (data) => db.examMakeup.createMany({ data }))
  await saveAttempts(byTime(attempts.filter((x) => past(x.startedAt)), (x) => x.startedAt))
  await inPieces(byTime(entered.filter((x) => past(x.savedAt as Date)), (x) => x.savedAt), (data) => db.enteredGrade.createMany({ data }))
  await inPieces(byTime(decisions.filter((x) => past(x.decidedAt as Date)), (x) => x.decidedAt), (data) => db.examResultDecision.createMany({ data }))
  await inPieces(byTime(releases.filter((x) => past(x.releasedAt as Date)), (x) => x.releasedAt), (data) => db.gradeRelease.createMany({ data }))
  await db.year3Recitation.createMany({ data: recitations.filter((x) => past(x.createdAt as Date)) })
  await inPieces(semesterRecitations.filter((x) => past(x.createdAt as Date)), (data) => db.semesterRecitation.createMany({ data }))
  await db.requiredHizb.createMany({
    data: [1, 2, 3, 4].flatMap((studyYear) => (['FIRST', 'SECOND'] as const).map((semester) => ({
      studyYear, semester, numbers: [studyYear * 2 - (semester === 'FIRST' ? 1 : 0)], updatedById: admin, updatedAt: at(`${FIRST}-09-01`),
    }))),
  })
  await db.$executeRaw`ANALYZE`

  return {
    admin, admins, teachers, years, subjects, users, classes, offerings, enrollments, memberships,
    students: users.slice(ADMINS + TEACHERS).map((u) => u.id!),
    rows: {
      students: student, enrollments: enrollments.length, attempts: attempts.length, answers: attempts.length * QUESTIONS, entered: entered.length,
      decisions: decisions.length, releases: releases.length, transfers: enrollments.filter((e) => e.transferredFromId).length + moves.length,
      makeups: makeups.length, corrections: offerings.flatMap((o) => o.exams).filter((x) => x.corrected).length,
    },
  }
}
export type Academy = Awaited<ReturnType<typeof largeAcademy>>

/** SQL makes the answers: 40 for each attempt. The trigger that refuses late answers would take longer than all the rest */
async function saveAttempts(attempts: Attempt[]) {
  await db.$executeRaw`ALTER TABLE exam_answers DISABLE TRIGGER refuse_late_answer`
  await inPieces(attempts, async (piece) => {
    const list = <K extends keyof Attempt>(key: K) => piece.map((a) => a[key])
    await db.$executeRaw`
      INSERT INTO exam_attempts (id, exam_id, student_id, makeup_id, enrollment_id, started_at, ends_at, ends_set_at, end_kind, question_order, page_number)
      SELECT a.id, a.exam_id, a.student_id, a.makeup_id, a.enrollment_id, a.started_at, a.started_at + interval '40 minutes',
        a.started_at + interval '40 minutes', 'SUBMITTED', ARRAY(SELECT q.id FROM exam_questions q WHERE q.exam_id = a.exam_id ORDER BY q.position), 1
      FROM unnest(${list('id')}::uuid[], ${list('examId')}::uuid[], ${list('studentId')}::uuid[], ${list('makeupId')}::uuid[],
        ${list('enrollmentId')}::uuid[], ${list('startedAt')}::timestamptz[]) a (id, exam_id, student_id, makeup_id, enrollment_id, started_at)`
    await db.$executeRaw`
      INSERT INTO exam_answers (attempt_id, exam_question_id, exam_id, option_key, page, place, saved_at)
      SELECT a.id, q.id, q.exam_id, CASE WHEN q.position <= a.points THEN k.correct_key ELSE k.correct_key % 4 + 1 END, 1, q.position,
        a.started_at + q.position * interval '50 seconds'
      FROM unnest(${list('id')}::uuid[], ${list('examId')}::uuid[], ${list('startedAt')}::timestamptz[], ${list('right')}::int[]) a (id, exam_id, started_at, points)
      JOIN exam_questions q ON q.exam_id = a.exam_id JOIN answer_keys k ON k.question_id = q.question_id AND k.number = q.version`
  }, 1000)
  await db.$executeRaw`ALTER TABLE exam_answers ENABLE TRIGGER refuse_late_answer`
}

const SUBJECTS = ['فقه الطهارة', 'التجويد 1', 'العقيدة 1', 'فقه الصلاة', 'السيرة النبوية', 'علوم القرآن', 'فقه الزكاة', 'التجويد 2', 'مصطلح الحديث', 'فقه الصيام والحج', 'التفسير 1', 'النحو 1',
  'فقه المعاملات', 'أصول الفقه 1', 'العقيدة 2', 'فقه الأسرة', 'التفسير 2', 'النحو 2', 'فقه القضاء', 'أصول الفقه 2', 'تخريج الحديث', 'فقه المواريث', 'مقاصد الشريعة', 'التفسير 3']
const ACTS = ['المسح على الخفين', 'تأخير الصلاة عن وقتها', 'بيع الثمر قبل نضجه', 'صيام المسافر', 'إخراج الزكاة قبل الحول', 'الوكالة في النكاح', 'قراءة الفاتحة خلف الإمام', 'الجمع بين الصلاتين', 'البيع بالتقسيط', 'الوصية للوارث']
const WHO = ['الحنفية', 'المالكية', 'الشافعية', 'الحنابلة', 'جمهور الفقهاء']
const WHEN = ['في السفر', 'عند العذر', 'مع القدرة', 'عند الشك', 'لغير حاجة', 'في المرض', 'عند الاختلاف', 'بعد العلم بالحكم']
const questionText = (i: number) => ({
  text: `ما حكم ${ACTS[i % 10]} عند ${WHO[Math.floor(i / 10) % 5]} ${WHEN[Math.floor(i / 50) % 8]} في الصورة رقم ${i + 1} من المسائل المذكورة في الكتاب المقرر، وما القيد الذي ذكره المؤلف؟`,
  options: ['جائز بلا قيد في جميع الأحوال', 'جائز بشرط وجود العذر المعتبر', 'مكروه إلا إذا دعت إليه الحاجة', 'لا يجوز على الصحيح من المذهب'],
})
