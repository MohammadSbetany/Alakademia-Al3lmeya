import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { runChange, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { db } from '@/lib/db'
import { introQuestions } from '@/lib/db/queries/exam-intro'
import { examReleases, resultsVisible } from '@/lib/db/queries/exam-release'
import { attemptList, studentResult } from '@/lib/db/queries/exam-results'
import { studentQuestions } from '@/lib/db/queries/exam-view'
import { ownRequest } from '@/lib/db/queries/makeups'
import { openExams, ownExam, ownExamPage } from '@/lib/db/queries/own-exams'
import { pickForPractice } from '@/lib/db/queries/practice-questions'
import { bankPage, findBankQuestion, findBanks, findVersions, randomQuestions, type Viewer } from '@/lib/db/queries/question-bank'
import {
  addNewQuestion, addQuestions, cancelExam, changeMakeup, copyQuestions, correctQuestion, giveMakeups, moveQuestion,
  publishExam, refreshQuestion, rejectRequest, removeQuestion, restoreExam, saveIntro, setPoints, unpublishExam,
  updateExam, withdrawMakeup, type Settings,
} from '@/lib/exams'
import { shareExam } from '@/lib/exams/access'
import { openAttempt, saveAnswers, startAttempt, type AttemptState } from '@/lib/exams/attempts'
import { requestMakeup } from '@/lib/exams/request-makeup'
import { createQuestion, editQuestion, setHidden, type SaveOutcome } from '@/lib/question-bank'
import { answersOf, at, attempt, begin, newIntro } from '../exam-taking/world'
import { saved, unchanged } from '../academics/world'
import { waitingForLocks } from '../setup/locks'
import {
  as, content, newExam, newMakeup, newQuestions, NOVEMBER, publish, published, putIn, result, school, T, type School,
} from './world'

// Changes at the same moment (§6.2 of the design), with the real start of an exam. Two requests of the same operation
// are tested beside the operation. In exam-taking/parallel.test.ts: a start beside cancelling, a draft, a new duration
// and a withdrawal, that a save waits for a change, and many saves beside the changes of admin.

type Answer = SaveOutcome<unknown>
const pick = <X>(list: X[]): X => list[Math.floor(Math.random() * list.length)]
const settingsOf = async (examId: string): Promise<Settings> => {
  const { name, startsAt, endsAt, durationMinutes, shuffleQuestions, shuffleOptions } =
    await db.exam.findUniqueOrThrow({ where: { id: examId } })
  return { name, startsAt, endsAt, durationMinutes, shuffleQuestions, shuffleOptions }
}
const rowsOf = (examId: string) => db.examQuestion.findMany({ where: { examId }, orderBy: { position: 'asc' } })
const start = (ctx: ChangeContext, examId: string, intro: { id: string; text: string; boxes: [] }[] = []) =>
  startAttempt(ctx, { examId, arrivedAt: ctx.clock(), intro })

/** Sees the warnings and confirms them, like a person */
async function sure(run: (confirmed: string[]) => Promise<Answer>): Promise<Answer> {
  const first = await run([])
  return 'warnings' in first ? run(first.warnings.map((group) => group.fingerprint)) : first
}

/** Every look at the clock is a millisecond later, so the times say what was first. `last`: the look after the last lock */
let ticks = 0
function ticking(id: string, role: 'ADMIN' | 'TEACHER' | 'STUDENT', from = at('09:30')) {
  const who = { ...as(id, role, from), last: 0 }
  who.clock = () => new Date((who.last = from.getTime() + (ticks += 1)))
  return who
}

/** Both at once. In every second round one of them gets a small head start, so that both orders happen */
async function race<A, B>(round: number, a: () => Promise<A>, b: () => Promise<B>): Promise<[A, B]> {
  const later = async <X>(waits: boolean, run: () => Promise<X>) => {
    if (waits) await sleep(Math.random() * 15)
    return run()
  }
  return Promise.all([later(round % 2 === 1, a), later(round % 2 === 0, b)])
}

// One school, and a new demo exam with new attempts for every round, because creating people is slow
let s: School
let bank: string[]
beforeAll(async () => {
  s = await school(5)
  bank = await newQuestions(s, 6)
}, 60_000)

/** Runs on November 10 from 09:00 to 12:00 with the first three questions of the bank */
async function exam(): Promise<string> {
  const examId = await newExam(s.offeringId)
  for (const id of bank.slice(0, 3)) await putIn(examId, id)
  await publish(examId)
  return examId
}

type Rows = Awaited<ReturnType<typeof rowsOf>>
type ContentChange = (ctx: ChangeContext, examId: string, rows: Rows, confirmed: string[]) => Promise<Answer>
const correct: ContentChange = (ctx, examId, [row], confirmed) =>
  correctQuestion(ctx, {
    examId, examQuestionId: row.id, seenVersion: row.version, bankVersion: null, content: content(), addAnyway: true, confirmed,
  })
const remove: ContentChange = (ctx, examId, [row], confirmed) =>
  removeQuestion(ctx, { examId, examQuestionId: row.id, take: true, confirmed })

describe('the first start and a change of the exam', () => {
  const changes: ContentChange[] = [
    correct,
    remove,
    (ctx, examId, _, confirmed) => addQuestions(ctx, { examId, questionIds: [bank[3], bank[4]], confirmed }),
    (ctx, examId, [a, b], confirmed) => moveQuestion(ctx, { examId, examQuestionId: b.id, neighbourId: a.id, up: true, confirmed }),
    (ctx, examId, rows, confirmed) =>
      setPoints(ctx, { examId, seen: Object.fromEntries(rows.map(({ id }) => [id, '1'])), points: '2.5', confirmed }),
  ]

  it('all of 5 students start after the content changed, or the change needs W28: 40 rounds (10.2)', async () => {
    const orders = { before: 0, after: 0 }
    for (let round = 0; round < 40; round++) {
      const change = changes[Math.floor(round / 2) % changes.length]
      const examId = await exam()
      const rows = await rowsOf(examId)
      const admin = ticking(s.admin, 'ADMIN')
      const [, changed] = await race(
        round,
        () => Promise.all(s.students.map((id) => saved(start(ticking(id, 'STUDENT'), examId)))),
        () => change(admin, examId, rows, [])
      )
      const attempts = await db.examAttempt.findMany({ where: { examId }, orderBy: { startedAt: 'asc' } })
      const { correctedAt } = await db.exam.findUniqueOrThrow({ where: { id: examId } })
      expect([attempts.length, correctedAt]).toEqual([5, null])
      if (changed.success) {
        orders.before += 1
        expect(attempts[0].startedAt.getTime()).toBeGreaterThan(admin.last)
        const order = (await rowsOf(examId)).filter(({ state }) => state === 'IN').map(({ id }) => id)
        expect(attempts.map((a) => a.questionOrder)).toEqual(Array(5).fill(order))
      } else {
        orders.after += 1
        expect(result(changed)).toBe('W28')
        expect(attempts[0].startedAt.getTime()).toBeLessThan(admin.last)
        expect(await rowsOf(examId)).toEqual(rows)
      }
    }
    expect(Math.min(orders.before, orders.after)).toBeGreaterThan(0)
  })

  it('new questions before the exam: the student answered the old ones, or gets the new ones (16.7)', async () => {
    for (let round = 0; round < 8; round++) {
      const examId = await exam()
      const old = await newIntro(examId, 0)
      const question = { id: null, type: 'OPEN' as const, text: 'ما رقم مجموعتك؟', boxes: [], required: true }
      const [started] = await race(
        round,
        () => start(ticking(s.students[0], 'STUDENT'), examId, [{ id: old, text: 'نعم', boxes: [] }]),
        () => saved(saveIntro(ticking(s.admin, 'ADMIN'), { examId, seen: [old], questions: [question] }))
      )
      const kept = await db.examIntroQuestion.findUnique({ where: { id: old }, include: { answers: true } })
      if (started.success) {
        expect(kept).toMatchObject({ retiredAt: expect.any(Date), answers: [{ attemptId: started.data.attemptId, text: 'نعم' }] })
      } else expect([result(started), kept]).toEqual(['academics.staleData', null])
    }
  })

  it('a makeup exam for this student: started before it with W33, or only in the new period (11.3)', async () => {
    for (let round = 0; round < 8; round++) {
      const [examId, studentId] = [await exam(), s.students[0]]
      const period = { startsAt: T('11-12T09:00'), endsAt: T('11-12T12:00') }
      const [started, given] = await race(
        round,
        () => start(ticking(studentId, 'STUDENT'), examId),
        () => giveMakeups(ticking(s.admin, 'ADMIN'), { examId, studentIds: [studentId], ...period, confirmed: [] })
      )
      expect([result(started), result(given)]).toEqual(started.success ? ['saved', 'W33'] : ['examTaking.notStarted', 'saved'])
    }
  })
})

describe('saving and submitting beside a change (exam-taking 3.7, 8.2, 8.7, 9.5)', () => {
  const NOW = at('09:30')
  type Way = {
    makeup?: true
    change: (admin: ChangeContext, examId: string, makeups: string[]) => Promise<Answer>
    /** What a student gets who was too late */
    late?: Partial<AttemptState>
    /** An attempt that was not submitted, after the change */
    open?: { endKind?: 'WITHDRAWN'; endsAt: Date }
  }
  const both = async (run: (id: string) => Promise<Answer>, ids: string[]) => (await Promise.all(ids.map(run)))[0]
  const cases: Record<string, Way> = {
    'a correction': { change: async (admin, examId) => { const rows = await rowsOf(examId); return sure((c) => correct(admin, examId, rows, c)) } },
    'a removed question': { change: async (admin, examId) => { const rows = await rowsOf(examId); return sure((c) => remove(admin, examId, rows, c)) } },
    cancelling: { change: (admin, examId) => sure((confirmed) => cancelExam(admin, { examId, confirmed })), late: { state: 'CANCELLED' } },
    'a duration that is over': {
      change: async (admin, examId) => {
        const seen = await settingsOf(examId)
        return sure((confirmed) => updateExam(admin, { examId, seen, wanted: { ...seen, durationMinutes: 20 }, confirmed }))
      },
      late: { state: 'ENDED', by: 'TIME', lost: 1 },
      open: { endsAt: NOW },
    },
    'a withdrawn makeup exam': {
      makeup: true,
      change: (admin, _, makeups) => both((makeupId) => sure((confirmed) => withdrawMakeup(admin, { makeupId, confirmed })), makeups),
      late: { state: 'ENDED', by: 'WITHDRAWN', lost: 1 },
      open: { endKind: 'WITHDRAWN', endsAt: NOW },
    },
    'an earlier end of the makeup exam': {
      makeup: true,
      change: (admin, _, makeups) => both((makeupId) => sure((confirmed) => changeMakeup(admin, {
        makeupId, seen: { startsAt: at('08:00'), endsAt: at('12:00') }, startsAt: at('08:00'), endsAt: at('09:31'), confirmed,
      })), makeups),
      open: { endsAt: at('09:31') },
    },
  }

  it.each(Object.entries(cases))('%s: a choice that the answer confirms is saved, and no other', async (_name, { makeup, change, late, open }) => {
    for (let round = 0; round < 6; round++) {
      const examId = await exam()
      const two = s.students.slice(0, 2)
      const makeups = makeup ? await Promise.all(two.map((id) => newMakeup(s, id, at('08:00'), at('12:00'), { examId }))) : []
      const pages = await Promise.all(two.map((id) => begin(id, examId, at('09:00'))))
      const [states, changed] = await race(
        round,
        () => Promise.all(pages.map(({ page }, i) =>
          page.save(as(two[i], 'STUDENT', NOW), [page.choice(page.ids[0], 2)], { submit: i === 1 }))),
        () => change(as(s.admin, 'ADMIN', NOW), examId, makeups)
      )
      expect(result(changed)).toBe('saved')
      for (const [i, { attemptId, page }] of pages.entries()) {
        const [state, isSaved] = [states[i], page.ids[0] in (await answersOf(attemptId))]
        const row = await attempt(attemptId)
        const submitted = state.state === 'ENDED' && state.by === 'SUBMITTED'
        expect(row).toMatchObject(submitted ? { endKind: 'SUBMITTED', endsAt: NOW } : { endKind: null, endsAt: at('10:00'), ...open })
        if (submitted) {
          expect(i).toBe(1)
          if (late) expect(isSaved).toBe(true)
        } else if (state.state === 'RUNNING') {
          // After the removal the student gets the new list, and the choice is left out without an error
          expect([i, isSaved]).toEqual([0, state.questions?.every(({ id }) => id !== page.ids[0]) ? false : true])
        } else {
          expect(state).toMatchObject(late!)
          expect(isSaved).toBe(false)
        }
      }
    }
  })
})

it('a start waits for no other start, but it does not pass a change that waits (6.1 of the design)', async () => {
  const examId = await exam()
  const rows = await rowsOf(examId)
  const log: string[] = []
  let release = () => {}
  const reached = new Promise<void>((isHeld) => {
    const held = runChange(ticking(s.students[0], 'STUDENT'), async (c) => {
      await shareExam(c, examId)
      await new Promise<void>((done) => {
        release = done
        isHeld()
      })
      return { success: true, data: null }
    }, null)
    void held.then((answer) => log.push(`held ${result(answer)}`))
  })
  await reached
  // If it waited, it would get auth.busy, because the other one ends only after it
  await saved(start(ticking(s.students[1], 'STUDENT'), examId))
  const change = remove(ticking(s.admin, 'ADMIN'), examId, rows, []).then((answer) => log.push(`change ${result(answer)}`))
  await waitingForLocks(1)
  const next = saved(start(ticking(s.students[2], 'STUDENT'), examId)).then(() => log.push('next start'))
  await waitingForLocks(2) // The change, and behind it the next start
  expect(log).toEqual([])
  release()
  await Promise.all([change, next])
  expect(log).toHaveLength(3)
  expect((await rowsOf(examId)).map(({ state }) => state)).toEqual(['IN', 'IN', 'IN'])
  expect(log).toContain('change W28')
})

it('cancelling and publishing at once: the exam is always cancelled (10.8, 10.9)', async () => {
  for (let round = 0; round < 8; round++) {
    const examId = await newExam(s.offeringId, NOVEMBER)
    await putIn(examId, bank[0])
    const admin = as(s.admin, 'ADMIN', T('11-01T08:00'))
    const [published, cancelled] = await race(
      round, () => publishExam(admin, { examId }), () => cancelExam(admin, { examId, confirmed: [] })
    )
    expect(result(cancelled)).toBe('saved')
    const { publishedAt, cancelledAt } = await db.exam.findUniqueOrThrow({ where: { id: examId } })
    expect(cancelledAt).not.toBeNull()
    expect([result(published), publishedAt !== null]).toEqual(published.success ? ['saved', true] : ['academics.staleData', false])
  }
})

/** The rows of many students at once */
async function newStudents(count: number): Promise<string[]> {
  const people = Array.from({ length: count }, () => ({ id: randomUUID(), action: randomUUID(), membership: randomUUID() }))
  const [startedOn, createdAt] = [new Date('2026-09-01'), T('09-01T08:00')]
  await db.$transaction([
    db.user.createMany({
      data: people.map(({ id }) => ({ id, fullName: 'طالب', phoneNumber: '0599000000', idNumberHmac: id, idNumberLast4: '0000', role: 'STUDENT' as const })),
    }),
    db.studentAction.createMany({ data: people.map(({ id, action }) => ({ id: action, studentId: id, createdAt })) }),
    db.classMembership.createMany({
      data: people.map(({ id, action, membership }) => ({
        id: membership, studentId: id, classId: s.classId, kind: 'MAIN' as const, startedOn, startActionId: action, openedAt: createdAt,
      })),
    }),
    db.enrollment.createMany({
      data: people.map(({ id, action, membership }) => ({
        studentId: id, membershipId: membership, offeringId: s.offeringId, startedOn, startActionId: action,
        countedStudyYear: 1, countedYearSource: 'CLASS' as const,
      })),
    }),
  ])
  return people.map(({ id }) => id)
}

it('500 starts with a correction in between: nobody is refused, and the correction does not wait for the last one', async () => {
  const [examId, students] = [await exam(), await newStudents(500)]
  const [waiting, answers] = [[...students], [] as Outcome<unknown>[]]
  const rows = await rowsOf(examId)
  // More at once would only wait for one of the 10 connections
  const starts = Promise.all(Array.from({ length: 40 }, async () => {
    for (let id = waiting.pop(); id; id = waiting.pop()) answers.push(await start(ticking(id, 'STUDENT'), examId))
  }))
  while (answers.length < 50) await sleep(1)
  const corrected = await sure((confirmed) => correct(ticking(s.admin, 'ADMIN'), examId, rows, confirmed))
  const startedBefore = answers.length
  await starts
  expect(result(corrected)).toBe('saved')
  expect(answers.map(result)).toEqual(Array(500).fill('saved'))
  expect(await db.examAttempt.count({ where: { examId, studentId: { in: students } } })).toBe(500)
  expect(startedBefore).toBeLessThan(500) // Without a queue, every new start passed the change
}, 60_000)

describe('the moment of the release (12.1)', () => {
  const RELEASE = T('11-11T12:00')

  it('a new end is saved before it, and needs W30 from this millisecond on', async () => {
    const examId = await newExam(s.offeringId, { type: 'ADDITIONAL' })
    await putIn(examId, bank[0])
    await publish(examId)
    const seen = await settingsOf(examId)
    const change = (now: Date, minutes: number) => updateExam(as(s.admin, 'ADMIN', now), {
      examId, seen, wanted: { ...seen, endsAt: new Date(RELEASE.getTime() + minutes * 60_000) }, confirmed: [],
    })
    expect(result(await change(RELEASE, 60))).toBe('W30')
    expect(result(await change(new Date(RELEASE.getTime() - 1), 60))).toBe('saved')
    expect((await examReleases(db, [examId], RELEASE)).get(examId)!.released).toBe(false)
  })

  it('opening a page never changes data, also when the exam is released and nobody wrote it down (15.4)', async () => {
    const own = await school(1)
    const [questionId] = await published(own, 2)
    const [examId, studentId] = [own.midterm, own.students[0]]
    const { attemptId } = await begin(studentId, examId, at('09:00'))
    const admin: Viewer = { id: own.admin, role: 'ADMIN' }
    const visible = await unchanged(() => db.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`
      for (const viewer of [admin, { id: own.teacher, role: 'TEACHER' } as const]) {
        await findBanks(tx, viewer)
        await bankPage(tx, own.subjectId, {}, viewer, { page: 1, now: RELEASE, examId })
        await findBankQuestion(tx, questionId, viewer, RELEASE)
        await randomQuestions(tx, viewer, { examId, includeUsed: true, counts: { EASY: 0, MEDIUM: 1, HARD: 0 } })
      }
      await findVersions(tx, questionId, admin)
      await attemptList(tx, examId, { teacherId: null, page: 1 }, RELEASE)
      await studentResult(tx, examId, studentId, RELEASE)
      await introQuestions(tx, examId)
      await studentQuestions(tx, examId)
      await pickForPractice(tx, own.subjectId, 2)
      await ownRequest(tx, studentId, examId)
      await openExams(tx, studentId, RELEASE)
      for (const group of ['NOW', 'NEXT', 'PAST'] as const) await ownExamPage(tx, studentId, group, 1, RELEASE)
      const released = (await examReleases(tx, [examId], RELEASE)).get(examId)!.released
      return [released, await resultsVisible(tx, examId, studentId, RELEASE), (await ownExam(tx, studentId, examId, RELEASE))?.state]
    }))
    expect(visible).toEqual([true, true, 'VISIBLE'])
    expect(await attempt(attemptId)).toMatchObject({ endKind: null })
    expect((await db.exam.findUniqueOrThrow({ where: { id: examId } })).releasedAt).toBeNull()
  })
})

const deadlocks = async () => {
  const [row] = await db.$queryRaw<{ n: number }[]>`SELECT deadlocks::int AS n FROM pg_stat_database WHERE datname = current_database()`
  return row.n
}

it('1,200 mixed changes by 30 people: no deadlock, nobody waits too long, and no broken exam', async () => {
  const own = await school(8)
  const exams = [own.midterm, own.final]
  const questions = [...(await published(own, 5)), ...(await published(own, 5, own.final))]
  const NOW = at('10:00')
  const [admin, teacher] = [ticking(own.admin, 'ADMIN', NOW), ticking(own.teacher, 'TEACHER', NOW)]
  const student = () => ticking(pick(own.students), 'STUDENT', NOW)
  const row = async (examId: string) => pick(await rowsOf(examId))
  const makeup = { startsAt: at('09:00'), endsAt: at('12:00') }
  const NOTHING = 'nothing to do'

  const staff: (() => Promise<Answer | typeof NOTHING>)[] = [
    () => createQuestion(teacher, { id: randomUUID(), subjectId: own.subjectId, content: content(`ما معنى كلمة رقم ${pick([1, 2, 3])}؟`), addAnyway: false }),
    async () => {
      const id = pick(questions)
      const { version } = await db.question.findUniqueOrThrow({ where: { id } })
      return editQuestion(admin, { id, seenVersion: version, content: content(), addAnyway: true })
    },
    () => setHidden(admin, { id: pick(questions), hidden: Math.random() < 0.3 }),
    () => { const input = { examId: pick(exams), questionIds: [...new Set([pick(questions), pick(questions)])] }; return sure((confirmed) => addQuestions(admin, { ...input, confirmed })) },
    () => { const [examId, fromExamId] = pick([exams, [...exams].reverse()]); return sure((confirmed) => copyQuestions(admin, { examId, fromExamId, confirmed })) },
    () => { const input = { examId: pick(exams), id: randomUUID(), content: content(), addAnyway: true }; return sure((confirmed) => addNewQuestion(admin, { ...input, confirmed })) },
    async () => { const { id, examId, state } = await row(pick(exams)); return sure((confirmed) => removeQuestion(admin, { examId, examQuestionId: id, take: state === 'IN', confirmed })) },
    async () => {
      const rows = (await rowsOf(pick(exams))).filter(({ state }) => state === 'IN')
      const place = Math.floor(Math.random() * (rows.length - 1))
      if (rows.length < 2) return NOTHING
      const input = { examId: rows[0].examId, examQuestionId: rows[place + 1].id, neighbourId: rows[place].id, up: true }
      return sure((confirmed) => moveQuestion(admin, { ...input, confirmed }))
    },
    async () => { const { id, examId, points } = await row(pick(exams)); return sure((confirmed) => setPoints(admin, { examId, seen: { [id]: points.toString() }, points: pick(['1', '2', '3']), confirmed })) },
    async () => { const { id, examId, version } = await row(pick(exams)); return refreshQuestion(teacher, { examId, examQuestionId: id, seenVersion: version, confirmed: [] }) },
    async () => {
      const { id, examId, version, questionId } = await row(pick(exams))
      const inBank = Math.random() < 0.5 ? (await db.question.findUniqueOrThrow({ where: { id: questionId } })).version : null
      const input = { examId, examQuestionId: id, seenVersion: version, bankVersion: inBank, content: content(), addAnyway: true }
      return sure((confirmed) => correctQuestion(admin, { ...input, confirmed }))
    },
    async () => {
      const examId = pick(exams)
      const seen = await settingsOf(examId)
      const input = { examId, seen, wanted: { ...seen, durationMinutes: pick([70, 80, 90]), shuffleOptions: Math.random() < 0.5 } }
      return sure((confirmed) => updateExam(admin, { ...input, confirmed }))
    },
    () => publishExam(admin, { examId: own.final }),
    () => unpublishExam(teacher, { examId: own.final, confirmed: [] }),
    async () => {
      const cancelled = await sure((confirmed) => cancelExam(admin, { examId: own.final, confirmed }))
      await restoreExam(admin, { examId: own.final, confirmed: [] })
      return cancelled
    },
    () => {
      const input = { examId: pick(exams), studentIds: [...new Set([pick(own.students), pick(own.students)])], ...makeup }
      return sure((confirmed) => giveMakeups(admin, { ...input, confirmed }))
    },
    async () => {
      const found = await db.examMakeup.findFirst({ where: { examId: { in: exams }, withdrawnAt: null } })
      return found ? sure((confirmed) => withdrawMakeup(admin, { makeupId: found.id, confirmed })) : NOTHING
    },
    async () => {
      const found = await db.makeupRequest.findFirst({ where: { examId: { in: exams }, decision: null } })
      return found ? rejectRequest(admin, { requestId: found.id, note: '' }) : NOTHING
    },
    async () => {
      const examId = pick(exams)
      const seen = (await introQuestions(db, examId)).map(({ id }) => id)
      return saveIntro(admin, { examId, seen, questions: [{ id: null, type: 'OPEN', text: 'ما رقم مجموعتك؟', boxes: [], required: false }] })
    },
  ]
  const students: typeof staff = [
    async () => {
      const examId = pick(exams)
      const intro = (await introQuestions(db, examId)).map(({ id }) => ({ id, text: 'الأولى', boxes: [] as [] }))
      return start(student(), examId, intro)
    },
    async () => {
      const found = pick(await db.examAttempt.findMany({ where: { examId: { in: exams } } }))
      if (!found) return NOTHING
      const ctx = ticking(found.studentId, 'STUDENT', NOW)
      const opened = await openAttempt(ctx, { attemptId: found.id, arrivedAt: ctx.clock() })
      if (!opened.success || opened.data.state !== 'RUNNING') return opened
      const { page, tag, questions: shown } = opened.data
      const choices = shown!.map(({ id }, i) => [id, pick([1, 2, 3, 4]), page!, i + 1] as [string, number, number, number])
      return saveAnswers(ctx, { attemptId: found.id, arrivedAt: ctx.clock(), page: page!, tag, choices, submit: Math.random() < 0.1 })
    },
    () => requestMakeup(student(), { examId: pick(exams), reason: 'مرض' }),
    () => runChange(student(), async (c) => ({ success: true, data: await pickForPractice(c.tx, own.subjectId, 5) }), null),
  ]

  const before = await deadlocks()
  const results: Record<string, number> = {}
  await Promise.all(Array.from({ length: 30 }, async (_, person) => {
    for (let i = 0; i < 40; i++) {
      const answer = await pick(person < 15 ? staff : students)()
      const name = answer === NOTHING ? NOTHING : result(answer)
      results[name] = (results[name] ?? 0) + 1
    }
  }))
  expect(results).not.toHaveProperty('auth.busy')
  expect(results.saved).toBeGreaterThan(400)
  await sleep(1200) // PostgreSQL counts with a delay
  expect((await deadlocks()) - before).toBe(0)
  const broken = await db.$queryRaw<unknown[]>`
    SELECT 'no question' AS problem, e.id FROM exams e
    WHERE e.published_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM exam_questions x WHERE x.exam_id = e.id AND x.state = 'IN')
    UNION ALL SELECT 'two at one place', x.exam_id FROM exam_questions x WHERE x.state = 'IN'
    GROUP BY x.exam_id, x.position HAVING count(*) > 1
    UNION ALL SELECT 'keys of another version', q.id FROM questions q
    JOIN question_versions v ON v.question_id = q.id AND v.number = q.version
    WHERE v.exact_key <> q.exact_key OR v.similar_key <> q.similar_key
    UNION ALL SELECT 'started as a draft', a.id FROM exam_attempts a JOIN exams e ON e.id = a.exam_id
    WHERE e.published_at IS NULL AND e.cancelled_at IS NULL
    UNION ALL SELECT 'runs in a withdrawn makeup exam', a.id FROM exam_attempts a JOIN exam_makeups m ON m.id = a.makeup_id
    WHERE m.withdrawn_at IS NOT NULL AND a.end_kind IS NULL AND a.ends_at > m.withdrawn_at`
  expect(broken).toEqual([])
  const started = { action: 'exam_attempt_started' as const, userId: { in: own.students } }
  expect(await db.auditLog.count({ where: started })).toBe(await db.examAttempt.count({ where: { examId: { in: exams } } }))
}, 60_000)
