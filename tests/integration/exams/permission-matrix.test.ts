import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { existsSync, globSync, readdirSync } from 'node:fs'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as examIntro from '@/app/actions/exam-intro'
import * as examPicks from '@/app/actions/exam-picks'
import * as examQuestions from '@/app/actions/exam-questions'
import * as exams from '@/app/actions/exams'
import * as makeupRequest from '@/app/actions/makeup-request'
import * as makeups from '@/app/actions/makeups'
import * as questionBank from '@/app/actions/question-bank'
import * as questionImport from '@/app/actions/question-import'
import { POST as uploadRoute } from '@/app/api/subjects/[id]/question-imports/route'
import { db } from '@/lib/db'
import { importQuestions, prepareImport } from '@/lib/question-import'
import { lines, makeDocx, Q } from '../../unit/question-import/make-docx'
import { unchanged, user } from '../academics/world'
import { bankUnchanged, dataOf } from '../question-bank/bank'
import { root } from '../setup/built-server'
import { logIn } from '../setup/log-in'
import { content, newAttempt, newExam, newMakeup, newQuestion, newRequest, newVersion, published, putIn, school, type School } from './world'

// The table of §12 for every page, action and route, with the real session. A new one without a row fails

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ push: () => {} }),
}))

/** `colleague` has another offering of the same subject. `left` had this offering */
type Who = 'admin' | 'teacher' | 'colleague' | 'other teacher' | 'left' | 'student' | 'visitor' | 'deactivated'
const EVERYBODY: Who[] = ['admin', 'teacher', 'colleague', 'other teacher', 'left', 'student', 'visitor', 'deactivated']
type World = School & { people: Partial<Record<Who, string>> }

const assign = (offeringId: string, teacherId: string, by: string, ended = false) => db.teacherAssignment.create({
  data: {
    offeringId, teacherId, startedOn: new Date('2026-09-01'), startedById: by,
    ...(ended && { endedOn: new Date('2026-10-01'), endedById: by }),
  },
})

async function world(): Promise<World> {
  const [s, other] = [await school(1), await school(0)]
  const [colleague, left, deactivated] = [await user('TEACHER'), await user('TEACHER'), await user('TEACHER')]
  const { academicYearId } = await db.offering.findUniqueOrThrow({ where: { id: s.offeringId } })
  const second = await db.offering.create({ data: { subjectId: s.subjectId, academicYearId, semester: 'SECOND' } })
  await assign(second.id, colleague, s.admin)
  await assign(s.offeringId, left, s.admin, true)
  await assign(s.offeringId, deactivated, s.admin)
  const people = { admin: s.admin, teacher: s.teacher, colleague, 'other teacher': other.teacher, left, student: s.students[0], deactivated }
  return { ...s, people }
}

async function become(who: Who, { people }: World) {
  clearCookies()
  if (who === 'visitor') return
  await logIn(people[who]!)
  // The session is still there
  if (who === 'deactivated') await db.user.update({ where: { id: people[who] }, data: { deactivatedAt: new Date() } })
}
const LOGIN: Partial<Record<Who, string>> = { visitor: '/login', deactivated: '/login?expired=1' }

beforeEach(clearCookies)

// ---- Actions and the route ----

type Row = { may: Who[]; run: (s: World) => Promise<() => Promise<unknown>> }
const row = (may: Who[], action: (raw: never) => Promise<unknown>, input: (s: World) => object | Promise<object>): Row => ({
  may, run: async (s) => { const raw = await input(s); return () => action(raw as never) },
})
const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

const ADMIN: Who[] = ['admin']
const EXAM: Who[] = ['admin', 'teacher']
const BANK: Who[] = ['admin', 'teacher', 'colleague']
const EMPTY = { day: '', time: '' }
const settings = { name: null, start: EMPTY, end: EMPTY, duration: '', shuffleQuestions: false, shuffleOptions: false }
const day = (date: string) => ({ start: { day: date, time: '09:00' }, end: { day: date, time: '12:00' } })
const inExam = async (s: World) => putIn(s.midterm, await newQuestion(s))
const preview = async (s: World) => {
  const made = await prepareImport({ id: s.admin }, { subjectId: s.subjectId, fileName: 'x.docx', file: makeDocx(lines(Q)) }, new Date())
  if (!made.success) throw new Error('no preview')
  return made.data.previewId
}
const withMakeup = async (s: World) => {
  await published(s, 1)
  return newMakeup(s, s.students[0], new Date('2098-01-10T07:00Z'), new Date('2098-01-10T10:00Z'))
}

const ACTIONS: Record<string, Row> = {
  createExamAction: row(EXAM, exams.createExamAction, (s) => ({ id: randomUUID(), offeringId: s.offeringId, name: 'تجريبي', type: 'DEMO', percentage: null, confirmed: [] })),
  'createExamAction, with a percentage': row(ADMIN, exams.createExamAction, (s) =>
    ({ id: randomUUID(), offeringId: s.offeringId, name: 'شهري', type: 'ADDITIONAL', percentage: '5', confirmed: [] })),
  updateExamAction: row(EXAM, exams.updateExamAction, (s) => ({ examId: s.midterm, seen: settings, wanted: { ...settings, duration: '45' }, confirmed: [] })),
  'updateExamAction, the dates': row(ADMIN, exams.updateExamAction, (s) =>
    ({ examId: s.midterm, seen: settings, wanted: { ...settings, ...day('2098-01-10') }, confirmed: [] })),
  publishExamAction: row(EXAM, exams.publishExamAction, (s) => ({ examId: s.midterm })),
  unpublishExamAction: row(EXAM, exams.unpublishExamAction, async (s) => {
    await published(s, 1)
    await db.exam.update({ where: { id: s.midterm }, data: { startsAt: new Date('2098-01-10T07:00Z'), endsAt: new Date('2098-01-10T10:00Z') } })
    return { examId: s.midterm, confirmed: [] }
  }),
  cancelExamAction: row(EXAM, exams.cancelExamAction, async (s) => ({ examId: await newExam(s.offeringId), confirmed: [] })),
  'cancelExamAction, with a percentage': row(ADMIN, exams.cancelExamAction, (s) => ({ examId: s.midterm, confirmed: [] })),
  restoreExamAction: row(ADMIN, exams.restoreExamAction, async (s) => ({ examId: await newExam(s.offeringId, { cancelledAt: new Date() }), confirmed: [] })),
  introSourcesAction: row(ADMIN, exams.introSourcesAction, (s) => ({ examId: s.midterm, allSubjects: true, page: 1 })),
  introOfAction: row(ADMIN, exams.introOfAction, (s) => ({ examId: s.midterm })),
  addQuestionsAction: row(EXAM, examQuestions.addQuestionsAction, async (s) => ({ examId: s.midterm, questionIds: [await newQuestion(s)], confirmed: [] })),
  copyQuestionsAction: row(EXAM, examQuestions.copyQuestionsAction, async (s) => {
    await putIn(s.final, await newQuestion(s))
    return { examId: s.midterm, fromExamId: s.final, confirmed: [] }
  }),
  removeQuestionAction: row(EXAM, examQuestions.removeQuestionAction, async (s) => ({ examId: s.midterm, examQuestionId: await inExam(s), take: true, confirmed: [] })),
  moveQuestionAction: row(EXAM, examQuestions.moveQuestionAction, async (s) => {
    const [neighbourId, examQuestionId] = [await inExam(s), await inExam(s)]
    return { examId: s.midterm, examQuestionId, neighbourId, up: true, confirmed: [] }
  }),
  setPointsAction: row(EXAM, examQuestions.setPointsAction, async (s) => ({ examId: s.midterm, seen: { [await inExam(s)]: '1' }, points: '2', confirmed: [] })),
  addNewQuestionAction: row(EXAM, examQuestions.addNewQuestionAction, (s) =>
    ({ examId: s.midterm, id: randomUUID(), content: content(), addAnyway: false, confirmed: [] })),
  refreshQuestionAction: row(EXAM, examQuestions.refreshQuestionAction, async (s) => {
    const id = await newQuestion(s)
    const examQuestionId = await putIn(s.midterm, id)
    await newVersion(s, id, content())
    return { examId: s.midterm, examQuestionId, seenVersion: 1, confirmed: [] }
  }),
  correctQuestionAction: row(EXAM, examQuestions.correctQuestionAction, async (s) =>
    ({ examId: s.midterm, examQuestionId: await inExam(s), seenVersion: 1, bankVersion: 1, content: content(), addAnyway: false, confirmed: [] })),
  randomQuestionsAction: row(EXAM, examPicks.randomQuestionsAction, async (s) => {
    await newQuestion(s)
    return { examId: s.midterm, easy: '', medium: '1', hard: '', includeUsed: false }
  }),
  // The page behind the redirect decides again
  searchExamQuestionsAction: row([...EXAM, 'colleague', 'other teacher', 'left'], examPicks.searchExamQuestionsAction, (s) => form({ examId: s.midterm, search: 'x' })),
  searchAttemptsAction: row([...EXAM, 'colleague', 'other teacher', 'left'], exams.searchAttemptsAction, (s) => form({ examId: s.midterm, search: 'x' })),
  saveIntroAction: row(ADMIN, examIntro.saveIntroAction, (s) => ({ examId: s.midterm, seen: [], questions: [{ id: null, type: 'OPEN', text: 'سؤال', boxes: [], required: false }] })),
  giveMakeupsAction: row(ADMIN, makeups.giveMakeupsAction, async (s) => {
    await published(s, 1)
    return { examId: s.midterm, studentIds: s.students, period: day('2098-01-10'), confirmed: [] }
  }),
  changeMakeupAction: row(ADMIN, makeups.changeMakeupAction, async (s) =>
    ({ makeupId: await withMakeup(s), seen: day('2098-01-10'), period: day('2098-01-11'), confirmed: [] })),
  withdrawMakeupAction: row(ADMIN, makeups.withdrawMakeupAction, async (s) => ({ makeupId: await withMakeup(s), confirmed: [] })),
  rejectRequestAction: row(ADMIN, makeups.rejectRequestAction, async (s) => {
    await published(s, 1)
    return { requestId: await newRequest(s, s.students[0]), note: '' }
  }),
  requestMakeupAction: row(['student'], makeupRequest.requestMakeupAction, async (s) => {
    await published(s, 1)
    await db.exam.update({ where: { id: s.midterm }, data: { endsAt: new Date(Date.now() + 3_600_000) } })
    return { examId: s.midterm, reason: 'مرض' }
  }),
  createQuestionAction: row(BANK, questionBank.createQuestionAction, (s) => ({ id: randomUUID(), subjectId: s.subjectId, content: content(), addAnyway: false })),
  editQuestionAction: row(BANK, questionBank.editQuestionAction, async (s) => ({ id: await newQuestion(s), seenVersion: 1, content: content(), addAnyway: false })),
  setHiddenAction: row(ADMIN, questionBank.setHiddenAction, async (s) => ({ id: await newQuestion(s), hidden: true })),
  'setHiddenAction, a question of the teacher': row(EXAM, questionBank.setHiddenAction, async (s) =>
    ({ id: await newQuestion({ subjectId: s.subjectId, admin: s.teacher }), hidden: true })),
  searchQuestionsAction: row([...BANK, 'other teacher', 'left'], questionBank.searchQuestionsAction, (s) => form({ subjectId: s.subjectId, search: 'x' })),
  importQuestionsAction: row(ADMIN, questionImport.importQuestionsAction, async (s) => ({ previewId: await preview(s), changed: [] })),
  hideImportAction: row(ADMIN, questionImport.hideImportAction, async (s) => {
    const importId = await preview(s)
    dataOf(await importQuestions({ actor: { id: s.admin, role: 'ADMIN' }, ipAddress: null, clock: () => new Date() }, { previewId: importId, changed: [] }))
    return { importId }
  }),
  'POST question-imports': {
    may: ADMIN,
    run: async (s) => async () => {
      const headers = { host: 'site.example', origin: 'https://site.example', 'content-type': 'application/octet-stream', 'x-file-name': 'x.docx' }
      const request = new Request('https://site.example/x', { method: 'POST', body: new Uint8Array(makeDocx(lines(Q))), headers })
      return (await uploadRoute(request, { params: Promise.resolve({ id: s.subjectId }) })).json()
    },
  },
}

/** Where the action leads, or its error */
async function answerTo(run: () => Promise<unknown>): Promise<unknown> {
  let answer: { success?: boolean; error?: string } | undefined
  const path = await redirectOf(async () => { answer = (await run()) as typeof answer })
  return path ?? answer
}
const FORBIDDEN = { success: false, error: 'auth.actionForbidden' }

describe('the actions and the route', () => {
  it.each(Object.entries(ACTIONS))('%s', async (name, { may, run }) => {
    const s = await world()
    const ask = await run(s)
    for (const who of EVERYBODY.filter((x) => !may.includes(x))) {
      await become(who, s)
      const answer = await unchanged(() => bankUnchanged(() => answerTo(ask)))
      const refused = LOGIN[who] ?? (name.startsWith('search') ? '/403' : FORBIDDEN)
      expect([who, answer]).toEqual([who, refused])
    }
    for (const who of may) {
      const own = await world()
      const allowed = await run(own)
      await become(who, own)
      const answer = await answerTo(allowed)
      if (name.startsWith('search')) expect(answer).toMatch(who === 'admin' ? /^\/admin\// : /^\/teacher\//)
      else {
        expect([who, answer]).not.toEqual([who, expect.objectContaining({ error: 'auth.actionForbidden' })])
        expect([who, answer]).not.toEqual([who, expect.objectContaining({ error: 'academics.staleData' })])
        expect([who, answer]).toEqual([who, expect.objectContaining({ success: expect.any(Boolean) })])
      }
    }
  }, 60_000)

  it('has a row for every action and route of this spec', () => {
    const files = { 'exam-intro': examIntro, 'exam-picks': examPicks, 'exam-questions': examQuestions, exams, 'makeup-request': makeupRequest, makeups, 'question-bank': questionBank, 'question-import': questionImport }
    // Those of practice exams (spec 10) have their own table
    const known = readdirSync('src/app/actions').map((file) => file.replace(/\.ts$/, ''))
      .filter((name) => /exam|question|makeup/.test(name) && !['practice-exams', 'question-reports', 'report-question'].includes(name))
    expect(Object.keys(files).sort()).toEqual(known.sort())
    const names = Object.values(files).flatMap((file) => Object.keys(file))
    expect(names.filter((name) => !ACTIONS[name])).toEqual([])
    expect(globSync('src/app/api/**/route.ts').filter((path) => /question|makeup/.test(path))).toEqual(['src/app/api/subjects/[id]/question-imports/route.ts'])
  })
})

// ---- Pages ----

type Page = (props: { params: Promise<never>; searchParams: Promise<Record<string, string>> }) => Promise<unknown>
type Ids = Record<string, string>
/** `wrong` are other values for the parameters: IDs of other subjects and exams. An unknown ID is always tried */
type PageRow = { may: Who[]; ids?: (w: PageWorld) => Ids; wrong?: (w: PageWorld) => Ids[] }
type PageWorld = World & { other: School; question: string; otherQuestion: string; previewId: string; otherPreview: string }

const TEACHERS: Who[] = ['teacher', 'colleague', 'other teacher', 'left']
const ofExam = (w: PageWorld) => ({ id: w.midterm })
const ofSubject = (w: PageWorld) => ({ subjectId: w.subjectId })
const ofStudent = (w: PageWorld) => ({ id: w.midterm, studentId: w.students[0] })
const question = { ids: (w: PageWorld) => ({ subjectId: w.subjectId, id: w.question }), wrong: (w: PageWorld) => [
  { subjectId: w.subjectId, id: w.otherQuestion }, { subjectId: w.other.subjectId, id: w.question },
] }
const notOwnExam = { ids: ofExam, wrong: (w: PageWorld) => [{ id: w.other.midterm }] }
const PAGES: Record<string, PageRow> = {
  'admin/question-bank': { may: ADMIN },
  'admin/question-bank/[subjectId]': { may: ADMIN, ids: ofSubject },
  'admin/question-bank/[subjectId]/import': { may: ADMIN, ids: ofSubject },
  'admin/question-bank/[subjectId]/import/[previewId]': {
    may: ADMIN, ids: (w) => ({ subjectId: w.subjectId, previewId: w.previewId }),
    // Also the preview of another admin
    wrong: (w) => [{ subjectId: w.other.subjectId, previewId: w.previewId }, { subjectId: w.subjectId, previewId: w.otherPreview }],
  },
  'admin/question-bank/[subjectId]/imports': { may: ADMIN, ids: ofSubject },
  'admin/question-bank/[subjectId]/questions/[id]': { may: ADMIN, ...question },
  'admin/exams': { may: ADMIN },
  'admin/exams/[id]': { may: ADMIN, ids: ofExam },
  'admin/exams/[id]/questions/add': { may: ADMIN, ids: ofExam },
  'admin/exams/[id]/preview': { may: ADMIN, ids: ofExam },
  'admin/exams/[id]/intro-answers': { may: ADMIN, ids: ofExam },
  'admin/exams/[id]/students/[studentId]': { may: ADMIN, ids: ofStudent },
  'admin/makeup-requests': { may: ADMIN },
  'teacher/question-bank': { may: TEACHERS },
  'teacher/question-bank/[subjectId]': { may: ['teacher', 'colleague'], ids: ofSubject, wrong: (w) => [{ subjectId: w.other.subjectId }] },
  'teacher/question-bank/[subjectId]/questions/[id]': { may: ['teacher', 'colleague'], ...question },
  'teacher/exams': { may: TEACHERS },
  'teacher/exams/[id]': { may: ['teacher'], ...notOwnExam },
  // Not after the first start
  'teacher/exams/[id]/questions/add': { may: ['teacher'], ids: (w) => ({ id: w.final }), wrong: (w) => [{ id: w.other.final }] },
  'teacher/exams/[id]/preview': { may: ['teacher'], ...notOwnExam },
  'teacher/exams/[id]/students/[studentId]': {
    may: ['teacher'], ids: ofStudent, wrong: (w) => [{ id: w.other.midterm, studentId: w.students[0] }],
  },
}

describe('the pages', () => {
  let w: PageWorld
  beforeAll(async () => {
    const [s, other] = [await world(), await school(1)]
    const [questionId] = await published(s, 2)
    await newAttempt(s.midterm, s.students[0])
    const previewOf = async (x: School) => {
      const made = await prepareImport({ id: x.admin }, { subjectId: s.subjectId, fileName: 'x.docx', file: makeDocx(lines(Q)) }, new Date())
      if (!made.success) throw new Error('no preview')
      return made.data.previewId
    }
    w = {
      ...s, other, question: questionId, otherQuestion: await newQuestion(other),
      previewId: await previewOf(s), otherPreview: await previewOf(other),
    }
  })
  const open = async (path: string, ids: Ids) => {
    const { default: page } = (await import(/* @vite-ignore */ `${root}/src/app/${path}/page.tsx`)) as { default: Page }
    return page({ params: Promise.resolve(ids as never), searchParams: Promise.resolve({}) })
  }

  it.each(Object.entries(PAGES))('%s', async (path, { may, ids = () => ({}), wrong = () => [] }) => {
    const valid = ids(w)
    for (const who of EVERYBODY) {
      await db.user.updateMany({ where: { id: w.people.deactivated }, data: { deactivatedAt: null } })
      await become(who, w)
      const allowed = may.includes(who)
      expect([who, await redirectOf(() => open(path, valid))]).toEqual([who, allowed ? null : (LOGIN[who] ?? '/403')])
      const unknown = Object.keys(valid).flatMap((name) => [{ ...valid, [name]: randomUUID() }, { ...valid, [name]: 'x' }])
      for (const bad of [...unknown, ...wrong(w)]) {
        if (who === 'admin' && allowed) await expect(open(path, bad)).rejects.toMatchObject({ digest: expect.stringContaining('404') })
        else expect([who, bad, await redirectOf(() => open(path, bad))]).toEqual([who, bad, LOGIN[who] ?? '/403'])
      }
    }
  }, 30_000)

  it('has a row for every page', () => {
    const found = globSync('src/app/{admin,teacher}/{question-bank,exams,makeup-requests}/**/page.tsx')
      .map((path) => path.replace(/^src\/app\//, '').replace(/\/page\.tsx$/, ''))
    expect(found.sort()).toEqual(Object.keys(PAGES).sort())
    // A layout, a template or a loading page would show something before the check
    for (const path of found) for (const name of ['layout', 'template', 'loading', 'default']) expect(existsSync(`src/app/${path}/${name}.tsx`)).toBe(false)
  })
})
