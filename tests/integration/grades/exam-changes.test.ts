import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { endEnrollment, undoEnrollment, type ChangeContext, type Outcome } from '@/lib/academics'
import { markAddedByMistake, undoMembership } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import {
  addNewQuestion, addQuestions, cancelExam, copyQuestions, correctQuestion, createExam, removeQuestion, restoreExam, setPoints, unpublishExam, updateExam,
} from '@/lib/exams'
import { ACTIVITIES, exactText, hundredths, subjectGrade } from '@/lib/grades'
import { settleStudents } from '@/lib/grades/automatic'
import { changePassMark, changePercentages, saveAdminGrade, type Shares } from '@/lib/grades/operations'
import { adminRow } from '@/lib/grades/staff-view'
import { partsOf, resultNow, samePoints } from '@/lib/grades/subject'
import { codes, confirm, entriesOf, failsWithItsAuditEntry, fingerprints, insist, passed, saved, unchanged } from '../academics/world'
import { content, newQuestion, result } from '../exams/world'
import { asAdmin, asTeacher, enter, factOf, fill, gradeExam, gradeSchool, gradeStudent, parts, release, sit, transfer, type School, type Student } from './world'

vi.mock('@/lib/grades/automatic', () => ({ settleStudents: vi.fn(async () => {}) }))

const A = 'a@1'
type Run = (confirmed: string[]) => Promise<Outcome<unknown>>
const grade = async (student: Student) => {
  const g = subjectGrade(await factOf(student.e[A]))
  return `${g.final ? 'final' : 'partial'} ${exactText(hundredths(g.value))} من ${hundredths(g.of)}`
}
const isOpen = async (student: Student) => (await db.gradeRelease.count({ where: { enrollmentId: student.e[A], endedAt: null } })) === 1
const nameOf = async ({ id }: Student) => (await db.user.findUniqueOrThrow({ where: { id } })).fullName
const rowsOf = (examId: string) => db.examQuestion.findMany({ where: { examId }, orderBy: { position: 'asc' } })
const bankOf = async (s: School) =>
  ({ admin: s.admin, subjectId: (await db.offering.findUniqueOrThrow({ where: { id: s.c.o[A] } })).subjectId })

/** Two students took both exams: 10 and 20 of 20 points, 15 of 20 for the activities. Only the grade of the first one is final: 75 */
async function finals() {
  const s = await gradeSchool(2)
  const [a, b] = s.students
  for (const student of [a, b]) await fill(s, student, A, 10, 20, '15')
  await release(s, a.e[A])
  return { s, a, b, admin: asAdmin(s.admin), ...s.exams[A] }
}
type Finals = Awaited<ReturnType<typeof finals>>

/** The content of the midterm. The first question has the right answer of both students, the second one a wrong answer */
const contentChanges: [string, string, string, (x: Finals) => Promise<(ctx: ChangeContext) => Run>][] = [
  ['addQuestions', 'exam_corrected', '74.04', async ({ s, midterm }) => {
    const questionIds = [await newQuestion(await bankOf(s))]
    return (ctx) => (confirmed) => addQuestions(ctx, { examId: midterm, questionIds, confirmed }) // 10 of 21
  }],
  ['copyQuestions', 'exam_corrected', '65', async ({ midterm, final }) =>
    (ctx) => (confirmed) => copyQuestions(ctx, { examId: midterm, fromExamId: final, confirmed })], // 10 of 40
  ['addNewQuestion', 'exam_corrected', '74.04', async ({ midterm }) => {
    const input = { examId: midterm, id: randomUUID(), content: content(), addAnyway: false }
    return (ctx) => (confirmed) => addNewQuestion(ctx, { ...input, confirmed }) as Promise<Outcome<unknown>>
  }],
  ['removeQuestion', 'exam_corrected', '95', async ({ midterm }) => {
    const [, wrong] = await rowsOf(midterm)
    return (ctx) => (confirmed) => removeQuestion(ctx, { examId: midterm, examQuestionId: wrong.id, take: true, confirmed })
  }],
  ['setPoints', 'exam_corrected', '85', async ({ midterm }) => {
    const [right] = await rowsOf(midterm)
    return (ctx) => (confirmed) => setPoints(ctx, { examId: midterm, seen: { [right.id]: '10' }, points: '30', confirmed })
  }],
  ['correctQuestion', 'exam_corrected', '55', async ({ midterm }) => {
    const [right] = await rowsOf(midterm)
    const input = { examId: midterm, examQuestionId: right.id, seenVersion: 1, bankVersion: null, content: content(), addAnyway: false }
    const { text, options } = await db.questionVersion.findFirstOrThrow({ where: { questionId: right.questionId } })
    input.content = { ...input.content, text, options: options as typeof input.content.options, correct: 2 }
    return (ctx) => (confirmed) => correctQuestion(ctx, { ...input, confirmed }) as Promise<Outcome<unknown>>
  }],
]

describe('a change of the content after the release (7.4)', () => {
  it.each(contentChanges)('%s', async (name, action, now, prepare) => {
    const x = await finals()
    const { s, a, b, admin, midterm } = x
    const run = await prepare(x)
    const crosses = Number(now) < 60
    const expected = crosses ? 'W28 W35 W49 W50' : 'W28 W35 W49'

    // A teacher learns only what spec 6 says, and never a name or a grade
    const refused = await unchanged(() => run(asTeacher(s.teacher))([]))
    expect(result(refused)).toBe('W28 W35 admin only')
    expect(await unchanged(() => run(asTeacher(s.teacher))(fingerprints(refused)))).toEqual(refused)

    // One dialog. The first group has the warnings of the exam, and then those of the grades with both students (1.3)
    const first = await run(admin)([])
    if (first.success || !('warnings' in first)) throw new Error('no warnings')
    const w49 = first.warnings.flatMap((group) => group.warnings).find((w) => w.code === 'W49')
    expect(w49?.params).toMatchObject({ count: 2, students: expect.arrayContaining([expect.objectContaining({ name: await nameOf(a), old: '75' })]) })

    const { entries } = await entriesOf(() => confirm(expected, run(admin)))
    expect([name, await grade(a), await isOpen(a)]).toEqual([name, `final ${now} من 100`, true])
    // The final grade uses the same points as the student without a release
    expect((await parts(a.e[A])).split(', ')[0]).toBe((await parts(b.e[A])).split(', ')[0])
    expect((await db.exam.findUniqueOrThrow({ where: { id: midterm } })).correctedAt).toEqual(admin.clock())

    const warnings = expected.split(' ').map((code) => expect.objectContaining({ code }))
    const about = entries.filter((entry) => ['exam_corrected', 'subject_grade_recalculated'].includes((entry as { action: string }).action))
    expect(about).toHaveLength(2)
    expect(about).toContainEqual({ userId: s.admin, action, details: expect.objectContaining({ examId: midterm, warnings }) })
    expect(about).toContainEqual({ userId: s.admin, action: 'subject_grade_recalculated', details: expect.objectContaining({ studentId: a.id, old: '75', new: now === '74.04' ? '74' : now, warnings }) })
    for (const student of [a, b]) expect(JSON.stringify(entries)).not.toContain(await nameOf(student))
  })

  it('an entry that cannot be saved saves nothing', async () => {
    const { midterm, admin } = await finals()
    const [right] = await rowsOf(midterm)
    const run = (ctx: ChangeContext) => (confirmed: string[]) => setPoints(ctx, { examId: midterm, seen: { [right.id]: '10' }, points: '30', confirmed })
    const confirmed = fingerprints(await run(admin)([]))
    await failsWithItsAuditEntry(admin, (ctx) => run(ctx)(confirmed))
  })

  it('an admin grade stays, and the students of a transfer are asked for too', async () => {
    const { s, a, b, admin, midterm } = await finals()
    await enter(s, a.e[A], midterm, '33')
    const other = await gradeSchool(0, [A], { tag: s.tag })
    const moved = await transfer(s, b, other, '2027-01-12')
    await enter(other, moved.e[A], ACTIVITIES, '20')
    const before = await grade(moved)
    const [, wrong] = await rowsOf(midterm)
    await confirm('W28 W35 W49', (confirmed) => removeQuestion(admin, { examId: midterm, examQuestionId: wrong.id, take: true, confirmed }))
    expect((await parts(a.e[A])).split(', ')[0]).toBe('ADMIN 33/40')
    expect([before === (await grade(moved)), (await parts(moved.e[A])).split(', ')[0]]).toEqual([false, 'MOVED 10/10'])
  })
})

describe('exams that come and go (2.5, 2.10)', () => {
  it('cancelled: out of the grade and the total. Restored: back again', async () => {
    const { s, a, b, admin, midterm } = await finals()
    await passed(a.id, a.membershipId)
    const cancelled = await entriesOf(() => confirm('W31 W49 W50 W52', (confirmed) => cancelExam(admin, { examId: midterm, confirmed })))
    expect([await grade(a), await isOpen(a), await grade(b)]).toEqual(['final 55 من 60', true, 'partial 55 من 60'])
    const entry = (action: string) => cancelled.entries.find((found) => (found as { action: string }).action === action)
    const list = (...all: string[]) => all.map((code) => expect.objectContaining({ code }))
    // W52 is about one student, so it is only in the entry of that student
    expect(entry('exam_cancelled')).toMatchObject({ details: { warnings: list('W31', 'W49', 'W50') } })
    expect(entry('subject_grade_recalculated')).toMatchObject({ details: { studentId: a.id, old: '75', new: '55 من 60', warnings: list('W31', 'W49', 'W50', 'W52') } })
    expect(cancelled.entries).toHaveLength(2)

    const restore = (confirmed: string[]) => restoreExam(admin, { examId: midterm, confirmed })
    const { entries } = await entriesOf(() => confirm('W49 W50 W52', restore))
    expect(entries).toContainEqual({ userId: s.admin, action: 'exam_restored', details: {
      examId: midterm, offeringId: s.c.o[A], published: true, warnings: list('W49', 'W50'),
    } })
    expect([await grade(a), await isOpen(a)]).toEqual(['final 75 من 100', true])
  })

  it('a new exam with a percentage makes final grades partial, and is saved once', async () => {
    const { s, a, b, admin } = await finals()
    const input = { id: randomUUID(), offeringId: s.c.o[A], name: 'إضافي', type: 'ADDITIONAL' as const, percentage: '10' }
    const run = (confirmed: string[]) => createExam(admin, { ...input, confirmed })
    vi.mocked(settleStudents).mockClear()
    const { entries } = await entriesOf(() => confirm('W49 W51', run))
    expect(entries.map((entry) => (entry as { action: string }).action).sort()).toEqual(['exam_created', 'subject_grade_release_ended'])
    expect([await grade(a), await isOpen(a), await grade(b)]).toEqual(['partial 75 من 100', false, 'partial 75 من 100'])
    expect(settleStudents).toHaveBeenCalledWith([a.id], expect.any(Function))
    expect(codes(await unchanged(() => run([])))).toBe('saved') // Sent twice
    // The other percentages stay (2.5)
    const { exams, activitiesPercentage } = await db.offering.findUniqueOrThrow({ where: { id: s.c.o[A] }, include: { exams: true } })
    expect([...exams.map((exam) => Number(exam.percentage)), Number(activitiesPercentage)].sort()).toEqual([10, 20, 40, 40])
  })

  it('a later end after the release: a student who came after the old one gets a 0 (3.2)', async () => {
    const s = await gradeSchool(1)
    const late = await gradeStudent(s, [A], '2026-11-20')
    const { midterm, final } = s.exams[A]
    await sit(late.id, final, 20)
    const { name, startsAt, endsAt, durationMinutes, shuffleQuestions, shuffleOptions } = await db.exam.findUniqueOrThrow({ where: { id: midterm } })
    const seen = { name, startsAt, endsAt, durationMinutes, shuffleQuestions, shuffleOptions }
    const now = new Date('2027-01-20T09:00:00Z')
    const run = (wanted: object) => (confirmed: string[]) => updateExam(asAdmin(s.admin, now), { examId: midterm, seen, wanted: { ...seen, ...wanted }, confirmed })
    expect(await parts(late.e[A], now)).toBe('NO GRADE, RESULT 20/20, NO GRADE')
    await confirm('W27 W30 W49', run({ endsAt: new Date('2027-01-25T09:00:00Z') }))
    expect(await parts(late.e[A], now)).toBe('ZERO 0/20, RESULT 20/20, NO GRADE')
  })

  it('back to a draft: the 0 of everybody goes away', async () => {
    const s = await gradeSchool(2)
    const [a, b] = s.students
    const { midterm, final } = s.exams[A]
    for (const student of [a, b]) await sit(student.id, final, 20)
    await enter(s, a.e[A], ACTIVITIES, '20')
    await release(s, a.e[A])
    expect(await grade(a)).toBe('final 60 من 100')

    // The 0 is a part of a final grade, so a teacher may not take it away (7.1). The answer names nobody
    const teacher = (confirmed: string[] = []) => unpublishExam(asTeacher(s.teacher), { examId: midterm, confirmed })
    expect(await unchanged(() => teacher())).toEqual({ success: false, error: 'grades.alreadyReleased' })
    await confirm('W49 W51', (confirmed) => unpublishExam(asAdmin(s.admin), { examId: midterm, confirmed }))
    expect([await grade(a), await isOpen(a), await grade(b)]).toEqual(['partial 60 من 60', false, 'partial 40 من 40'])
  })
})

describe('what stays as it was', () => {
  it('a teacher works on exams without results, also while grades are final, and sees no warning', async () => {
    const { s, a, midterm } = await finals()
    const teacher = asTeacher(s.teacher)
    const extra = await gradeExam({ admin: s.admin, offeringId: s.c.o[A] }, 'ADDITIONAL', '5', '2027-06-19') // Its results are not out yet
    await enter(s, a.e[A], extra, '5', '5')
    const [first, second] = await rowsOf(extra)
    const input = { examId: extra, confirmed: [] }
    await saved(setPoints(teacher, { ...input, seen: { [first.id]: '10' }, points: '4' }))
    await saved(removeQuestion(teacher, { ...input, examQuestionId: second.id, take: true }))
    await saved(copyQuestions(teacher, { ...input, fromExamId: midterm }))
    await saved(unpublishExam(teacher, input))
    expect(await isOpen(a)).toBe(true)
  })

  it('a teacher takes back a released exam that is in no final grade (QE 9.8)', async () => {
    const s = await gradeSchool(1)
    await saved(unpublishExam(asTeacher(s.teacher), { examId: s.exams[A].midterm, confirmed: [] }))
    expect(await grade(s.students[0])).toBe('partial 0 من 40')
  })

  it('a demo exam has only its own warnings', async () => {
    const { s, a, admin } = await finals()
    const demo = await gradeExam({ admin: s.admin, offeringId: s.c.o[A] }, 'DEMO', '0', '2027-02-10')
    await sit(a.id, demo, 10)
    const [first] = await rowsOf(demo)
    await confirm('W28 W35', (confirmed) => setPoints(admin, { examId: demo, seen: { [first.id]: '10' }, points: '4', confirmed }))
    await confirm('W31', (confirmed) => cancelExam(admin, { examId: demo, confirmed }))
    await saved(restoreExam(admin, { examId: demo, confirmed: [] }))
    expect(await grade(a)).toBe('final 75 من 100')
  })

  it('no dialog before a student sees a grade (2.8)', async () => {
    const s = await gradeSchool(1)
    const early = asAdmin(s.admin, new Date('2026-10-01T09:00:00Z'))
    const { midterm } = s.exams[A]
    const [first] = await rowsOf(midterm)
    await saved(setPoints(early, { examId: midterm, seen: { [first.id]: '10' }, points: '4', confirmed: [] }))
    await saved(cancelExam(early, { examId: midterm, confirmed: [] }))
    await saved(restoreExam(early, { examId: midterm, confirmed: [] }))
  })
})

it('two corrections at once: one after the other, and the second one asks again', async () => {
  const { a, admin, midterm } = await finals()
  const [right, wrong] = await rowsOf(midterm)
  const remove: Run = (confirmed) => removeQuestion(admin, { examId: midterm, examQuestionId: wrong.id, take: true, confirmed })
  const points: Run = (confirmed) => setPoints(admin, { examId: midterm, seen: { [right.id]: '10' }, points: '30', confirmed })
  const seen = [fingerprints(await remove([])), fingerprints(await points([]))]
  const answers = (await Promise.all([remove(seen[0]), points(seen[1])])).map(codes)
  expect(answers).toContain('saved')
  // Whoever came second saw grades that are gone. Or nothing changes any more, because one question alone always counts fully
  await saved(insist(answers[0] === 'saved' ? points : remove))
  expect(await grade(a)).toBe('final 95 من 100')
})

const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)]
const deadlocks = async () => {
  const [row] = await db.$queryRaw<{ n: number }[]>`SELECT deadlocks::int AS n FROM pg_stat_database WHERE datname = current_database()`
  return row.n
}

describe('a release of a student who is out of the class', () => {
  const at = (by: string, day: string) => asAdmin(by, new Date(`${day}T09:00:00Z`))
  it.each<[string, (x: Finals) => Run, (x: Finals) => Run]>([
    ['left the subject',
      ({ s, a }) => (confirmed) => endEnrollment(at(s.admin, '2027-06-21'), { enrollmentId: a.e[A], kind: 'LEFT', endedOn: '2026-12-01', reason: 'x', confirmed }),
      ({ s, a }) => (confirmed) => undoEnrollment(at(s.admin, '2027-06-23'), { enrollmentId: a.e[A], confirmed })],
    ['was added by mistake',
      ({ s, a }) => (confirmed) => markAddedByMistake(at(s.admin, '2027-06-21'), { membershipId: a.membershipId, confirmed }),
      ({ s, a }) => (confirmed) => undoMembership(at(s.admin, '2027-06-23'), { membershipId: a.membershipId, confirmed })],
  ])('%s: a correction in that time has its entry too, so the final grade that comes back fits the audit log (15.1)', async (_, leave, undo) => {
    const x = await finals()
    const { s, a, midterm } = x
    await saved(insist(leave(x)))
    expect(await grade(a)).toMatch(/^partial/)
    const [right] = await rowsOf(midterm)
    const change: Run = (confirmed) =>
      setPoints(at(s.admin, '2027-06-22'), { examId: midterm, seen: { [right.id]: '10' }, points: '30', confirmed })
    const { entries } = await entriesOf(() => saved(insist(change)))
    const own = (entries as { details: { enrollmentId?: string } }[]).filter(({ details }) => details.enrollmentId === a.e[A])
    expect(own).toMatchObject([{ action: 'subject_grade_recalculated', details: { old: '75', new: '85' } }])
    await saved(insist(undo(x)))
    expect(await grade(a)).toBe('final 85 من 100')
  })
})

it('changes of exams, percentages, the pass mark and admin grades mixed: no deadlock, and every final grade fits', async () => {
  const s = await gradeSchool(3, ['a@1', 'b@1'])
  const admin = asAdmin(s.admin)
  const keys = Object.keys(s.c.o)
  for (const student of s.students) {
    for (const key of keys) {
      await fill(s, student, key, pick([0, 10, 20]), pick([10, 20]), '15')
      await release(s, student.e[key])
    }
  }
  const extra = [await newQuestion(await bankOf(s)), await newQuestion(await bankOf(s))]
  const anExam = () => pick([s.exams['a@1'].midterm, s.exams['b@1'].midterm])
  const operations: (() => Promise<Run>)[] = [
    async () => {
      const examId = anExam()
      const row = pick(await rowsOf(examId))
      return (confirmed) => removeQuestion(admin, { examId, examQuestionId: row.id, take: row.state === 'IN', confirmed })
    },
    async () => {
      const examId = anExam()
      const row = pick(await rowsOf(examId))
      const points = pick(['5', '7.5', '20'])
      return (confirmed) => setPoints(admin, { examId, seen: { [row.id]: row.points.toString() }, points, confirmed })
    },
    async () => (confirmed) => addQuestions(admin, { examId: s.exams['a@1'].midterm, questionIds: extra, confirmed }),
    async () => { const examId = anExam(); return (confirmed) => cancelExam(admin, { examId, confirmed }) },
    async () => { const examId = anExam(); return (confirmed) => restoreExam(admin, { examId, confirmed }) },
    async () => {
      const key = pick(keys)
      const seen = await sharesOf(s.c.o[key])
      return (confirmed) => changePercentages(admin, { offeringId: s.c.o[key], seen, wanted: { ...seen, activities: pick(['10', '20', '30']) }, confirmed })
    },
    async () => {
      const { passMark } = await db.academicYear.findUniqueOrThrow({ where: { id: s.yearId } })
      return (confirmed) => changePassMark(admin, { academicYearId: s.yearId, seen: passMark, passMark: pick(['55', '60', '65']), confirmed })
    },
    async () => {
      const [student, key] = [pick(s.students), pick(keys)]
      const { entry: seen, result: seenResult } = adminRow(await factOf(student.e[key])).parts.find((part) => part.key === ACTIVITIES)!
      return (confirmed) => saveAdminGrade(admin, { enrollmentId: student.e[key], part: ACTIVITIES, seen, seenResult, value: pick(['5', '8', '10']), confirmed })
    },
  ]

  const before = await deadlocks()
  const answers: string[] = []
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let i = 0; i < 25; i++) {
      const run = await pick(operations)()
      // Another change can come between the dialog and the confirmation, so the dialog comes again
      let answer = await run([])
      for (let tries = 0; tries < 5 && !answer.success && 'warnings' in answer; tries++) answer = await run(fingerprints(answer))
      answers.push(codes(answer))
    }
  }))
  expect(answers).toHaveLength(200)
  expect(answers).not.toContain('auth.busy')
  expect(answers.filter((answer) => answer === 'saved').length).toBeGreaterThan(50)
  await new Promise((resolve) => setTimeout(resolve, 1200)) // PostgreSQL counts with a delay
  expect((await deadlocks()) - before).toBe(0)

  for (const student of s.students) {
    for (const key of keys) {
      const fact = await factOf(student.e[key])
      expect(subjectGrade(fact).final).toBe(true)
      for (const part of partsOf(fact.offering).filter(({ exam }) => exam)) {
        expect(samePoints(fact.used.get(part.key), resultNow(fact, part)!)).toBe(true)
      }
    }
  }
})

const sharesOf = async (offeringId: string): Promise<Shares> => {
  const { activitiesPercentage, exams } = await db.offering.findUniqueOrThrow({
    where: { id: offeringId }, include: { exams: { where: { cancelledAt: null, type: { not: 'DEMO' } } } },
  })
  return { activities: activitiesPercentage.toString(), exams: Object.fromEntries(exams.map((exam) => [exam.id, exam.percentage.toString()])) }
}
