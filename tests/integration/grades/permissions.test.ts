import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { globSync, existsSync } from 'node:fs'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as gradeRelease from '@/app/actions/grade-release'
import * as grades from '@/app/actions/grades'
import * as semesterRecitations from '@/app/actions/semester-recitations'
import { POST as recitationsRoute } from '@/app/api/classes/[id]/semester-recitations/route'
import { POST as activitiesRoute } from '@/app/api/offerings/[id]/activities/route'
import StudentGradesPage from '@/app/student/grades/page'
import { endAssignment, hebronDay, type Outcome } from '@/lib/academics'
import { db } from '@/lib/db'
import { ACTIVITIES, pendingResults } from '@/lib/grades'
import { adminRow, resultKey } from '@/lib/grades/staff-view'
import { fingerprints, saved, unchanged, user } from '../academics/world'
import { root } from '../setup/built-server'
import { logIn } from '../setup/log-in'
import { HOST } from './staff-pages'
import { asAdmin, enter, factOf, fill, gradeSchool, past, release, type School, type Student } from './world'

// The table of design §12 for every page, action and route of this spec, with the real session. A new one without a row fails.
// The pages of other specs that show grades too are in ../academics/permission-matrix.test.ts

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
}))

const A = 'a@1'
const HIZB = [7]
/** `left` had this offering. `former` is a deactivated teacher of it, and `former admin` a deactivated admin; both still have a session */
type Who = 'admin' | 'teacher' | 'other teacher' | 'left' | 'student' | 'visitor' | 'former' | 'former admin'
const EVERYBODY: Who[] = ['admin', 'teacher', 'other teacher', 'left', 'student', 'visitor', 'former', 'former admin']
const LOGIN: Partial<Record<Who, string>> = { visitor: '/login', former: '/login?expired=1', 'former admin': '/login?expired=1' }

type World = School & {
  /** Nobody of `people` teaches here. The same subject and academic year */
  other: School; people: Partial<Record<Who, string>>
  /** Everything is graded and nothing released, the same with a release, and a student who left */
  ready: Student; released: Student; gone: Student
}

async function world(): Promise<World> {
  const s = await gradeSchool(3)
  const other = await gradeSchool(1, [A], s)
  const { teacher: otherTeacher } = await gradeSchool(0)
  await past(s)
  await past(other)
  const [ready, released, gone] = s.students
  for (const student of s.students) await fill(s, student, A, 10, 20, '15')
  await fill(other, other.students[0], A, 10, 20, '15')
  await release(s, released.e[A], new Date())
  const assign = async (ended: boolean) => {
    const id = await user('TEACHER')
    const end = ended ? { endedOn: new Date('2026-10-01'), endedById: s.admin } : {}
    await db.teacherAssignment.create({ data: { offeringId: s.c.o[A], teacherId: id, startedOn: new Date('2026-09-01'), startedById: s.admin, ...end } })
    return id
  }
  const [left, former, formerAdmin] = [await assign(true), await assign(false), await user('ADMIN')]
  const { startActionId } = await db.classMembership.findUniqueOrThrow({ where: { id: gone.membershipId } })
  const end = { endedOn: new Date('2026-10-01'), endKind: 'LEFT' as const, endActionId: startActionId }
  await db.enrollment.update({ where: { id: gone.e[A] }, data: end })
  await db.classMembership.update({ where: { id: gone.membershipId }, data: end })
  await db.requiredHizb.upsert({
    where: { studyYear_semester: { studyYear: 1, semester: 'FIRST' } }, update: {},
    create: { studyYear: 1, semester: 'FIRST', numbers: HIZB, updatedById: s.admin, updatedAt: new Date() },
  })
  await db.user.updateMany({ where: { id: { in: [former, formerAdmin] } }, data: { deactivatedAt: new Date() } })
  const people = { admin: s.admin, teacher: s.teacher, 'other teacher': otherTeacher, left, student: ready.id, former, 'former admin': formerAdmin }
  return { ...s, other, people, ready, released, gone }
}

async function become(who: Who, { people }: Pick<World, 'people'>) {
  clearCookies()
  if (who !== 'visitor') await logIn(people[who]!)
}
beforeEach(clearCookies)

// ---- Actions and routes ----

type Answer = Outcome<unknown>
type Ask = (input: object) => Promise<Answer>
type Row = {
  may: Who[]
  ask: (w: World) => Ask
  input: (w: World) => object | Promise<object>
  /** IDs of others, by what they are. An unknown ID is always tried. A teacher gets `teacher`, or no answer that differs from admin */
  wrong: (w: World, valid: never) => Record<string, object>
}
type Action = (raw: unknown) => Promise<Answer>
const row = <T extends object>(action: Action, input: (w: World) => T | Promise<T>, wrong: (w: World, valid: T) => Record<string, object>): Row =>
  ({ may: ['admin'], ask: () => action, input, wrong: wrong as Row['wrong'] })

/** The routes take the ID from the address. `id` in the input is only for this file */
const post = (route: typeof activitiesRoute): Ask => async (input) => {
  const { id, ...body } = input as { id: string }
  const text = JSON.stringify(body)
  const headers = { host: HOST, origin: `https://${HOST}`, 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(text)) }
  const response = await route(new Request(`https://${HOST}/x`, { method: 'POST', headers, body: text }), { params: Promise.resolve({ id }) })
  return response.json()
}

const unknown = randomUUID()
const confirmed: string[] = []
const recitationOf = async (w: World) => (await db.semesterRecitation.create({
  data: {
    studentId: w.ready.id, academicYearId: w.yearId, semester: 'FIRST', classId: w.c.id, studyYear: 1, hizbNumbers: HIZB, result: 'PASSED',
    recitedOn: new Date('2026-10-05'), recordedById: w.admin, createdAt: new Date(),
  },
})).id
const adminGrade = async (enrollmentId: string, part: string) => {
  const { entry: seen, result: seenResult } = adminRow(await factOf(enrollmentId, new Date())).parts.find((p) => p.key === part)!
  return { enrollmentId, part, seen, seenResult, value: '12', confirmed }
}
const recitations = (w: World, ...ids: string[]) =>
  ({ id: w.c.id, semester: 'FIRST', recitedOn: '2026-10-05', hizb: HIZB, results: ids.map((studentId) => ({ studentId, result: 'PASSED' })) })
const activities = (offeringId: string, ...ids: string[]) =>
  ({ id: offeringId, percentage: '20', grades: ids.map((id) => ({ id, value: '9', seen: ['15/1'] })) })

const ROWS: Record<string, Row> = {
  changePercentagesAction: row(grades.changePercentagesAction, (w) => {
    const { midterm, final } = w.exams[A]
    const seen = { activities: '20', exams: { [midterm]: '40', [final]: '40' } }
    return { offeringId: w.c.o[A], seen, wanted: { ...seen, activities: '10' }, confirmed }
  }, (w, valid) => ({ 'another offering': { ...valid, offeringId: w.other.c.o[A] }, 'no offering': { ...valid, offeringId: unknown } })),
  changePassMarkAction: row(grades.changePassMarkAction, async (w) => {
    const { passMark } = await db.academicYear.findUniqueOrThrow({ where: { id: w.yearId } })
    return { academicYearId: w.yearId, seen: passMark, passMark: String(passMark === 60 ? 61 : 60), confirmed }
  }, (w, valid) => ({ 'no year': { ...valid, academicYearId: unknown }, 'the ID of an offering': { ...valid, academicYearId: w.c.o[A] } })),
  saveAdminGradeAction: row(grades.saveAdminGradeAction, (w) => adminGrade(w.ready.e[A], w.exams[A].midterm), (w, valid) => ({
    'an exam of another offering': { ...valid, part: w.other.exams[A].midterm }, 'an enrollment in another offering': { ...valid, enrollmentId: w.other.students[0].e[A] },
    'no enrollment': { ...valid, enrollmentId: unknown }, 'the ID of a student': { ...valid, enrollmentId: w.ready.id }, 'no exam': { ...valid, part: unknown },
  })),
  endReleaseAction: row(grades.endReleaseAction, (w) => ({ enrollmentIds: [w.released.e[A]], confirmed }), (w, valid) => ({
    'one ID that does not exist': { ...valid, enrollmentIds: [w.released.e[A], unknown] }, 'the ID of a student': { ...valid, enrollmentIds: [w.released.id] },
  })),
  decideResultAction: row(grades.decideResultAction, async (w) => {
    // Admin entered a grade before the result was there, so the result waits
    await enter(w, w.ready.e[A], w.exams[A].midterm, '33')
    const [{ part, result }] = pendingResults(await factOf(w.ready.e[A], new Date()))
    return { enrollmentId: w.ready.e[A], examId: part.key, use: true, result: resultKey(result), confirmed }
  }, (w, valid) => ({
    'an exam of another offering': { ...valid, examId: w.other.exams[A].midterm }, 'the enrollment of another student': { ...valid, enrollmentId: w.other.students[0].e[A] },
    'no enrollment': { ...valid, enrollmentId: unknown },
  })),
  tryAgainAction: row(grades.tryAgainAction, (w) => ({ studentId: w.ready.id }), () => ({})),
  releaseGradesAction: row(gradeRelease.releaseGradesAction, (w) => ({ offerings: [{ offeringId: w.c.o[A], ready: [w.ready.e[A]] }], confirmed }), (w, valid) => {
    const ready = (offeringId: string, ...ids: string[]) => ({ ...valid, offerings: [{ offeringId, ready: ids }] })
    return {
      'a student of another offering': ready(w.c.o[A], w.ready.e[A], w.other.students[0].e[A]), 'another offering': ready(w.other.c.o[A], w.ready.e[A]),
      'a student who left': ready(w.c.o[A], w.gone.e[A]), 'no offering': ready(unknown, w.ready.e[A]), 'no enrollment': ready(w.c.o[A], unknown),
    }
  }),
  fillWithZeroAction: row(gradeRelease.fillWithZeroAction, async (w) => {
    await enter(w, w.ready.e[A], ACTIVITIES, null)
    return { offeringId: w.c.o[A], missing: { [w.ready.e[A]]: [ACTIVITIES] }, confirmed }
  }, (w, valid) => ({
    'a student of another offering': { ...valid, missing: { [w.other.students[0].e[A]]: [ACTIVITIES] } }, 'another offering': { ...valid, offeringId: w.other.c.o[A] },
    'a student who left': { ...valid, missing: { [w.gone.e[A]]: [ACTIVITIES] } }, 'no enrollment': { ...valid, missing: { [unknown]: [ACTIVITIES] } },
    'an exam of another offering': { ...valid, missing: { [w.ready.e[A]]: [w.other.exams[A].midterm] } },
  })),
  setRequiredHizbAction: row(semesterRecitations.setRequiredHizbAction, async () => {
    const seen = (await db.requiredHizb.findUnique({ where: { studyYear_semester: { studyYear: 4, semester: 'SECOND' } } }))?.numbers ?? []
    return { studyYear: 4, semester: 'SECOND', seen, numbers: [(seen[0] ?? 0) + 1] }
  }, (_w, valid) => ({ 'no study year': { ...valid, studyYear: 5 } })),
  changeSemesterRecitationAction: row(semesterRecitations.changeSemesterRecitationAction, async (w) => ({
    id: await recitationOf(w), seen: { result: 'PASSED', recitedOn: '2026-10-05' }, result: 'NOT_PASSED', recitedOn: '2026-10-05',
  }), (w, valid) => ({ 'no entry': { ...valid, id: unknown }, 'the ID of a student': { ...valid, id: w.ready.id } })),
  'POST activities': {
    may: ['admin', 'teacher'], ask: () => post(activitiesRoute), input: (w) => activities(w.c.o[A], w.ready.e[A]), wrong: (w) => ({
      'a student of another offering': activities(w.c.o[A], w.ready.e[A], w.other.students[0].e[A]), 'a student who left': activities(w.c.o[A], w.gone.e[A]),
      'no enrollment': activities(w.c.o[A], unknown), 'another offering': activities(w.other.c.o[A], w.ready.e[A]),
      'no offering': activities(unknown, w.ready.e[A]), 'no ID': activities('x', w.ready.e[A]),
    }),
  },
  'POST semester-recitations': {
    may: ['admin', 'teacher'], ask: () => post(recitationsRoute), input: (w) => recitations(w, w.ready.id), wrong: (w) => ({
      'a student of another class': recitations(w, w.ready.id, w.other.students[0].id), 'the ID of a teacher': recitations(w, w.teacher),
      'no student': recitations(w, unknown), 'another class': { ...recitations(w, w.ready.id), id: w.other.c.id }, 'no class': { ...recitations(w, w.ready.id), id: unknown },
      'no ID': { ...recitations(w, w.ready.id), id: 'x' },
    }),
  },
}

const FORBIDDEN = { success: false, error: 'auth.actionForbidden' }
const STALE = { success: false, error: 'academics.staleData' }
/**
 * An old page of the teacher: a wrong row in the own offering, always with the same answer, or an own student who is in
 * another class now. Everything else is forbidden and looks like an ID that does not exist
 */
const STALE_FOR_TEACHER = ['a student of another offering', 'a student who left', 'no enrollment', 'another class']

/** Where the request leads, or its answer */
async function answerTo(run: () => Promise<unknown>): Promise<unknown> {
  let answer: unknown
  return (await redirectOf(async () => { answer = await run() })) ?? answer
}
/** As the page does it: the same request again with the warnings that came back */
async function insist(ask: Ask, input: object): Promise<Answer> {
  const first = await ask(input)
  return !first.success && 'warnings' in first ? ask({ ...input, confirmed: fingerprints(first) }) : first
}

describe('the actions and the routes', () => {
  it.each(Object.entries(ROWS))('%s', async (_name, { may, ask, input, wrong }) => {
    const w = await world()
    const valid = await input(w)
    const others = Object.entries(wrong(w, valid as never))
    for (const who of EVERYBODY.filter((x) => !may.includes(x))) {
      await become(who, w)
      // The same answer for every ID, so nobody learns which ones exist
      for (const [name, bad] of [['valid', valid], ...others] as const) {
        expect([who, name, await unchanged(() => answerTo(() => ask(w)(bad)))]).toEqual([who, name, LOGIN[who] ?? FORBIDDEN])
      }
    }
    for (const who of may) {
      const own = await world()
      const [asOwn, ownInput] = [ask(own), await input(own)]
      await become(who, own)
      for (const [name, bad] of Object.entries(wrong(own, ownInput as never))) {
        const refused = who === 'admin' || STALE_FOR_TEACHER.includes(name) ? STALE : FORBIDDEN
        expect([who, name, await unchanged(() => insist(asOwn, bad))]).toEqual([who, name, refused])
      }
      // The user is only the one of the session (14.7)
      for (const extra of [{ actorId: own.admin }, { role: 'ADMIN' }, { userId: own.admin }, { teacherId: own.teacher }]) {
        expect(await unchanged(() => asOwn({ ...ownInput, ...extra }))).toEqual(STALE)
      }
      expect([who, await insist(asOwn, ownInput)]).toEqual([who, expect.objectContaining({ success: true })])
      const actor = (await db.auditLog.findFirst({ orderBy: { createdAt: 'desc' }, where: { userId: { not: null } } }))?.userId
      // tryAgain changes nothing here
      if ('studentId' in ownInput) expect(actor).not.toBe(own.people.student)
      else expect(actor).toBe(own.people[who])
    }
  }, 60_000)

  it('tryAgain changes nothing for an ID that is no student', async () => {
    const w = await world()
    await become('admin', w)
    for (const studentId of [unknown, w.teacher, w.c.id]) await unchanged(() => grades.tryAgainAction({ studentId }))
  })

  it('a teacher gets the names of 4.11 and 11.8 only for own students', async () => {
    const w = await world()
    await recitationOf(w)
    const name = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id } })).fullName
    const [released, recited] = [activities(w.c.o[A], w.released.e[A]), { ...recitations(w, w.ready.id), recitedOn: '2026-10-06' }]
    await become('teacher', w)
    expect(await unchanged(() => post(activitiesRoute)(released))).toMatchObject({
      success: true, data: { values: {}, released: [{ id: w.released.e[A], name: await name(w.released.id) }] },
    })
    expect(await unchanged(() => post(recitationsRoute)(recited))).toEqual({
      success: true, data: { saved: [], refused: [{ id: w.ready.id, name: await name(w.ready.id) }] },
    })
    for (const who of ['other teacher', 'left', 'student'] as const) {
      await become(who, w)
      expect(await unchanged(() => post(activitiesRoute)(released))).toEqual(FORBIDDEN)
      expect(await unchanged(() => post(recitationsRoute)(recited))).toEqual(FORBIDDEN)
    }
  })

  it('has a row for every action and route', () => {
    const names = [grades, gradeRelease, semesterRecitations].flatMap((file) => Object.keys(file))
    expect(Object.keys(ROWS).filter((name) => !name.startsWith('POST ')).sort()).toEqual(names.sort())
    expect(globSync('src/app/actions/*.ts').filter((path) => /grade|semester/.test(path)).length).toBe(3)
    expect(globSync('src/app/api/**/route.ts').filter((path) => /grade|activities|recitation/.test(path)).sort())
      .toEqual(['src/app/api/classes/[id]/semester-recitations/route.ts', 'src/app/api/offerings/[id]/activities/route.ts'])
  })
})

// ---- Pages ----

type Page = (props: { params: Promise<never>; searchParams: Promise<Record<string, string>> }) => Promise<ReactNode>
const open = async (path: string, id?: string, query: Record<string, string> = {}) => {
  const { default: page } = (await import(/* @vite-ignore */ `${root}/src/app/${path}/page.tsx`)) as { default: Page }
  return page({ params: Promise.resolve({ id } as never), searchParams: Promise.resolve(query) })
}
type PageRow = { may: Who[]; /** IDs of others. An unknown ID is always tried */ id?: (w: World) => string; wrong?: (w: World) => string[] }
const ofOffering = { id: (w: World) => w.c.o[A] }
const PAGES: Record<string, PageRow> = {
  'admin/grades/release': { may: ['admin'] },
  'admin/grades/release/last': { may: ['admin'] },
  'admin/grades/results': { may: ['admin'] },
  'admin/grades/decisions': { may: ['admin'] },
  'admin/grades/enrollments/[id]': { may: ['admin'], id: (w) => w.ready.e[A], wrong: (w) => [w.ready.id, w.c.o[A]] },
  'admin/recitations': { may: ['admin'] },
  'admin/offerings/[id]/percentages': { may: ['admin'], ...ofOffering, wrong: (w) => [w.c.id] },
  'admin/offerings/[id]/activities': { may: ['admin'], ...ofOffering, wrong: (w) => [w.c.id] },
  'teacher/offerings/[id]/activities': { may: ['teacher'], ...ofOffering, wrong: (w) => [w.other.c.o[A], w.c.id] },
  'teacher/offerings/[id]/recitations': { may: ['teacher'], ...ofOffering, wrong: (w) => [w.other.c.o[A], w.c.id] },
  'student/grades': { may: ['student'] },
}

describe('the pages', () => {
  let w: World
  beforeAll(async () => { w = await world() })

  it.each(Object.entries(PAGES))('%s', async (path, { may, id, wrong = () => [] }) => {
    for (const who of EVERYBODY) {
      await become(who, w)
      const allowed = may.includes(who)
      expect([who, await redirectOf(() => open(path, id?.(w)))]).toEqual([who, allowed ? null : (LOGIN[who] ?? '/403')])
      for (const bad of id ? [...wrong(w), unknown, 'x'] : []) {
        if (who === 'admin' && allowed) await expect(open(path, bad)).rejects.toMatchObject({ digest: expect.stringContaining('404') })
        else expect([who, bad, await redirectOf(() => open(path, bad))]).toEqual([who, bad, LOGIN[who] ?? '/403'])
      }
    }
  }, 30_000)

  it('the filters of admin take any value', async () => {
    await become('admin', w)
    for (const path of ['admin/grades/release', 'admin/grades/results', 'admin/grades/decisions', 'admin/recitations']) {
      for (const value of [unknown, 'x', '-1', '\u0000']) {
        await open(path, undefined, { year: value, semester: value, class: value, page: value, ready: value })
      }
    }
  })

  it('a student sees only the own grades, whatever the address says (14.7)', async () => {
    const [mine, theirs] = [w.ready, w.released]
    const shown = async (student: Student, query = {}) => {
      clearCookies()
      await logIn(student.id)
      return renderToStaticMarkup(await open('student/grades', undefined, query))
    }
    const [own, other] = [await shown(mine), await shown(theirs)]
    expect(own).not.toBe(other)
    expect(await shown(mine, { id: theirs.id, student: theirs.id, studentId: theirs.id, enrollment: theirs.e[A] })).toBe(own)
    expect(StudentGradesPage).toHaveLength(0) // It does not take the address at all
    for (const id of [mine.id, theirs.id, theirs.e[A]]) expect(own).not.toContain(id)
  })

  it('has a row for every page of this spec', () => {
    const found = globSync('src/app/{admin,teacher,student}/**/page.tsx')
      .map((path) => path.replace(/^src\/app\//, '').replace(/\/page\.tsx$/, ''))
      // The year 3 recitation is on the student record, and attendance is no page of grades
      .filter((path) => /grades|activities|percentages|recitations/.test(path))
    expect(found.sort()).toEqual(Object.keys(PAGES).sort())
    // A layout, a template or a loading page would show something before the check
    for (const path of found) for (const name of ['layout', 'template', 'loading', 'default']) expect(existsSync(`src/app/${path}/${name}.tsx`)).toBe(false)
  })
})

it('the end of an assignment counts from the next request, also with the page still open (14.4)', async () => {
  const w = await world()
  await become('teacher', w)
  const pages = ['teacher/offerings/[id]', 'teacher/offerings/[id]/activities', 'teacher/offerings/[id]/recitations']
  for (const path of pages) expect(await redirectOf(() => open(path, w.c.o[A]))).toBeNull()
  expect(await post(activitiesRoute)(activities(w.c.o[A], w.ready.e[A]))).toMatchObject({ success: true, data: { saved: true } })

  const { id: assignmentId } = await db.teacherAssignment.findFirstOrThrow({ where: { teacherId: w.teacher } })
  await saved(endAssignment({ ...asAdmin(w.admin, new Date()) }, { assignmentId }))
  for (const path of pages) expect(await redirectOf(() => open(path, w.c.o[A]))).toBe('/403')
  const again = { ...activities(w.c.o[A], w.ready.e[A]), grades: [{ id: w.ready.e[A], value: '8', seen: ['9/1'] }] }
  expect(await unchanged(() => post(activitiesRoute)(again))).toEqual(FORBIDDEN)
  expect(await unchanged(() => post(recitationsRoute)(recitations(w, w.ready.id)))).toEqual(FORBIDDEN)
  expect(hebronDay(new Date())).toBe((await db.teacherAssignment.findUniqueOrThrow({ where: { id: assignmentId } })).endedOn!.toISOString().slice(0, 10))
})
