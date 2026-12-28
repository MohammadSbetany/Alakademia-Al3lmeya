import { randomUUID } from 'node:crypto'
import { it } from 'vitest'
import { db } from '@/lib/db'
import {
  addNewQuestion, addQuestions, cancelExam, changeMakeup, copyQuestions, correctQuestion, createExam, giveMakeups, moveQuestion, publishExam,
  refreshQuestion, rejectRequest, removeQuestion, restoreExam, saveIntro, setPoints, unpublishExam, updateExam, withdrawMakeup,
} from '@/lib/exams'
import { openAttempt, startAttempt } from '@/lib/exams/attempts'
import { requestMakeup } from '@/lib/exams/request-makeup'
import { createPractice } from '@/lib/practice'
import { reportQuestion } from '@/lib/practice/report-question'
import { setReportsClosed } from '@/lib/practice/reports'
import { createQuestion, editQuestion, setHidden } from '@/lib/question-bank'
import { hideImport, importQuestions, prepareImport } from '@/lib/question-import'
import { lines, makeDocx, Q } from '../../unit/question-import/make-docx'
import { saved } from '../academics/world'
import { at, begin, student } from '../exam-taking/world'
import {
  as, content, newExam, newMakeup, newQuestion, newRequest, newVersion, NOVEMBER, publish, published, putIn, school, T, type School,
} from '../exams/world'
import { banks, made, NOW as PRACTICE, questionsOf, save, student as learner } from '../practice/world'
import { sendTwice, type Row } from './twice'

const STALE = 'academics.staleData'
/** The exam of publish() is on November 10 */
const [BEFORE, DURING, OVER] = [T('11-05T09:00'), at('09:10'), T('11-15T09:00')]

type Ask = (s: School, now: Date) => object | Promise<object>
/** Admin of a new school sends the input to the operation */
const admin = (
  run: (ctx: ReturnType<typeof as>, input: never) => Promise<unknown>, ask: Ask, again?: string, now = BEFORE
): Row => ({
  again,
  prepare: async () => {
    const s = await school(1)
    const input = await ask(s, now)
    return (confirmed) => run(as(s.admin, 'ADMIN', now), { ...input, confirmed } as never)
  },
})

const settings = { name: null, startsAt: null, endsAt: null, durationMinutes: null, shuffleQuestions: false, shuffleOptions: false }
const inExam = async (s: School) => putIn(s.midterm, await newQuestion(s))
const period = (day: string) => ({ startsAt: T(`${day}T09:00`), endsAt: T(`${day}T12:00`) })
const withMakeup = async (s: School) => {
  await published(s, 1)
  return newMakeup(s, s.students[0], T('11-20T09:00'), T('11-20T12:00'))
}
const preview = async (s: School, now: Date) => (await saved(
  prepareImport({ id: s.admin }, { subjectId: s.subjectId, fileName: 'x.docx', file: await makeDocx(lines(Q)) }, now)
)).previewId

const EXAMS: Record<string, Row> = {
  createExam: admin(createExam, (s) => ({ id: randomUUID(), offeringId: s.offeringId, name: 'تجريبي', type: 'DEMO', percentage: null })),
  updateExam: admin(updateExam, (s) => ({ examId: s.midterm, seen: settings, wanted: { ...settings, durationMinutes: 45 } })),
  'updateExam, the dates of a published exam': admin(updateExam, async (s) => {
    await published(s, 1)
    const seen = { ...settings, ...NOVEMBER }
    return { examId: s.midterm, seen, wanted: { ...seen, endsAt: at('13:00') } }
  }),
  publishExam: admin(publishExam, async (s) => {
    await inExam(s)
    await publish(s.midterm, { publishedAt: null })
    return { examId: s.midterm }
  }),
  unpublishExam: admin(unpublishExam, async (s) => { await published(s, 1); return { examId: s.midterm } }),
  cancelExam: admin(cancelExam, (s) => ({ examId: s.midterm }), STALE),
  'cancelExam, a demo exam': admin(cancelExam, async (s) => ({ examId: await newExam(s.offeringId) }), STALE),
  restoreExam: admin(restoreExam, async (s) => ({ examId: await newExam(s.offeringId, { cancelledAt: T('11-02T08:00') }) }), STALE),
  addQuestions: admin(addQuestions, async (s) => ({ examId: s.midterm, questionIds: await Promise.all([1, 2].map(() => newQuestion(s))) })),
  copyQuestions: admin(copyQuestions, async (s) => {
    await putIn(s.final, await newQuestion(s))
    return { examId: s.midterm, fromExamId: s.final }
  }),
  removeQuestion: admin(removeQuestion, async (s) => ({ examId: s.midterm, examQuestionId: await inExam(s), take: true })),
  moveQuestion: admin(moveQuestion, async (s) => {
    const [neighbourId, examQuestionId] = [await inExam(s), await inExam(s)]
    return { examId: s.midterm, examQuestionId, neighbourId, up: true }
  }),
  setPoints: admin(setPoints, async (s) => ({ examId: s.midterm, seen: { [await inExam(s)]: '1' }, points: '2' })),
  addNewQuestion: admin(addNewQuestion, (s) => ({ examId: s.midterm, id: randomUUID(), content: content(), addAnyway: false })),
  refreshQuestion: admin(refreshQuestion, async (s) => {
    const id = await newQuestion(s)
    const examQuestionId = await putIn(s.midterm, id)
    await newVersion(s, id, content())
    return { examId: s.midterm, examQuestionId, seenVersion: 1 }
  }),
  correctQuestion: admin(correctQuestion, async (s) =>
    ({ examId: s.midterm, examQuestionId: await inExam(s), seenVersion: 1, bankVersion: 1, content: content(), addAnyway: false })),
  saveIntro: admin(saveIntro, (s) =>
    ({ examId: s.midterm, seen: [], questions: [{ id: null, type: 'OPEN', text: 'سؤال', boxes: [], required: false }] }), STALE),
  giveMakeups: admin(giveMakeups, async (s) => {
    await published(s, 1)
    return { examId: s.midterm, studentIds: s.students, ...period('11-20') }
  }, 'makeups.stillOpen', OVER),
  'giveMakeups, for a request': admin(giveMakeups, async (s) => {
    await published(s, 1)
    await newRequest(s, s.students[0])
    return { examId: s.midterm, studentIds: s.students, ...period('11-20') }
  }, 'makeups.stillOpen', OVER),
  changeMakeup: admin(changeMakeup, async (s) => ({ makeupId: await withMakeup(s), seen: period('11-20'), ...period('11-21') }), undefined, OVER),
  withdrawMakeup: admin(withdrawMakeup, async (s) => ({ makeupId: await withMakeup(s) }), undefined, OVER),
  rejectRequest: admin(rejectRequest, async (s) => {
    await published(s, 1)
    return { requestId: await newRequest(s, s.students[0]), note: 'لا' }
  }, undefined, OVER),
  createQuestion: admin(createQuestion, (s) => ({ id: randomUUID(), subjectId: s.subjectId, content: content(), addAnyway: false })),
  editQuestion: admin(editQuestion, async (s) => ({ id: await newQuestion(s), seenVersion: 1, content: content(), addAnyway: false })),
  setHidden: admin(setHidden, async (s) => ({ id: await newQuestion(s), hidden: true })),
  importQuestions: admin(importQuestions, async (s, now) => ({ previewId: await preview(s, now), changed: [] })),
  hideImport: admin(hideImport, async (s, now) => {
    const importId = await preview(s, now)
    await saved(importQuestions(as(s.admin, 'ADMIN', now), { previewId: importId, changed: [] }))
    return { importId }
  }),
}

const taking = (run: (s: School) => Promise<() => Promise<unknown>>, again?: string): Row => ({
  again,
  prepare: async () => {
    const s = await school(1)
    await published(s, 3)
    return run(s)
  },
})
const running = async (s: School) => begin(s.students[0], s.midterm, DURING)
const STUDENT: Record<string, Row> = {
  startAttempt: taking(async (s) => () => startAttempt(student(s.students[0], DURING), { examId: s.midterm, arrivedAt: DURING, intro: [] })),
  'startAttempt, a makeup exam': taking(async (s) => {
    const now = T('11-20T09:10')
    await newMakeup(s, s.students[0], T('11-20T09:00'), T('11-20T12:00'))
    return () => startAttempt(student(s.students[0], now), { examId: s.midterm, arrivedAt: now, intro: [] })
  }),
  openAttempt: taking(async (s) => {
    const { attemptId } = await running(s)
    return () => openAttempt(student(s.students[0], DURING), { attemptId, arrivedAt: DURING })
  }),
  saveAnswers: taking(async (s) => {
    const { page } = await running(s)
    const choices = page.ids.map((id) => page.choice(id, 2))
    return () => page.send(student(s.students[0], DURING), choices)
  }),
  'saveAnswers, with the hand-in': taking(async (s) => {
    const { page } = await running(s)
    const choices = page.ids.map((id) => page.choice(id, 2))
    return () => page.send(student(s.students[0], DURING), choices, { submit: true })
  }),
  requestMakeup: taking(async (s) => () => requestMakeup(student(s.students[0], DURING), { examId: s.midterm, reason: 'مرض' }), 'makeups.alreadySent'),
  createPractice: {
    prepare: async () => {
      const s = await banks(1, 6)
      const input = { id: randomUUID(), subjectId: s.subjects[0], count: 5, ends: null }
      return () => createPractice(learner(s.student), 50, input)
    },
  },
  'createPractice, instead of an open one': {
    prepare: async () => {
      const s = await banks(1, 6)
      const input = { id: randomUUID(), subjectId: s.subjects[0], count: 5, ends: await made(s.student, s.subjects[0]) }
      return () => createPractice(learner(s.student), 50, input)
    },
  },
  ...Object.fromEntries([false, true].map((submit): [string, Row] => [`savePractice, submit: ${submit}`, {
    prepare: async () => {
      const s = await banks(1, 6)
      const id = await made(s.student, s.subjects[0])
      return () => save(s.student, id, [[1, 1], [2, 3]], submit)
    },
  }])),
  reportQuestion: {
    again: 'questionReports.already',
    prepare: async () => {
      const s = await banks(1, 6)
      const practiceExamId = await made(s.student, s.subjects[0])
      await saved(save(s.student, practiceExamId, [], true))
      return () => reportQuestion(learner(s.student), { practiceExamId, place: 1, text: 'خطأ' })
    },
  },
  setReportsClosed: {
    prepare: async () => {
      const s = await banks(1, 6)
      const practiceExamId = await made(s.student, s.subjects[0])
      await saved(save(s.student, practiceExamId, [], true))
      await saved(reportQuestion(learner(s.student), { practiceExamId, place: 1, text: 'خطأ' }))
      const [{ id }] = await db.questionReport.findMany({ where: { studentId: s.student } })
      const [questionId] = await questionsOf(practiceExamId)
      return () => setReportsClosed(as(s.admin, 'ADMIN', PRACTICE), { questionId, reportIds: [id], closed: true })
    },
  },
}

it.each(Object.entries({ ...EXAMS, ...STUDENT }))('%s', (_, row) => sendTwice(row), 60_000)
