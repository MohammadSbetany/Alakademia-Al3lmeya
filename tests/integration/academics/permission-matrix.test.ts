import '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Role } from '@/generated/prisma/client'
import { endMembership, hebronDay, type Outcome } from '@/lib/academics'
import { markAddedByMistake } from '@/lib/academics/placing'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { fetchMany, root, startBuiltServer } from '../setup/built-server'
import { expectNoSecrets, UUID } from '../setup/no-secrets'
import { createUser, idNumbers, newPerson } from '../setup/people'
import {
  at, codes, entriesOf, fingerprints, klass, member, passed, saved, subject, unchanged, type TestClass,
} from './world'

// Every page and Server Action of this spec with every kind of visitor (design §11), as real requests to the
// production build. It needs `npm run build`. The server uses the real clock, so all days are relative to today.

const FORBIDDEN = 'auth.actionForbidden'
const STALE = 'academics.staleData'
const REASON = 'سبب مكتوب سري'

const day = (fromToday: number) => hebronDay(new Date(Date.now() + fromToday * 86_400_000))
const date = (fromToday: number) => new Date(`${day(fromToday)}T00:00:00Z`)

let server: Awaited<ReturnType<typeof startBuiltServer>>
const ADDRESS = '10.9.8.7' // Of all requests of this file

// ---- People and years ----

type Viewer = { id: string; name: string; phone: string; cookie: string }

async function person(role: Role, name: string, deactivated = false): Promise<Viewer> {
  const one = newPerson()
  const { id } = await createUser(one, { role })
  await db.user.update({ where: { id }, data: { fullName: name } })
  const { token } = await db.$transaction((tx) => createSession(tx, id, null, false))
  // The session was not deleted
  if (deactivated) await db.user.update({ where: { id }, data: { deactivatedAt: new Date() } })
  return { id, name, phone: one.phoneNumber, cookie: `session=${token}` }
}

/** The year starts this many days from today. Semester 1 ends after 90 days, and the year after 270 */
async function yearFrom(start: number): Promise<string> {
  const { id } = await db.academicYear.create({
    data: {
      startDate: date(start), semester1Start: date(start), semester1End: date(start + 90),
      semester2Start: date(start + 91), semester2End: date(start + 270), endDate: date(start + 270),
    },
  })
  return id
}

let lastYear: string
let thisYear: string
let nextYear: string
let admins: [Viewer, Viewer]
let teacher: Viewer
let student: Viewer
let refused: [name: string, viewer: Viewer, login: string | null][]

beforeAll(async () => {
  server = await startBuiltServer()
  lastYear = await yearFrom(-400)
  thisYear = await yearFrom(-60) // Now in semester 1
  nextYear = await yearFrom(300)
  admins = [await person('ADMIN', 'مدير أول'), await person('ADMIN', 'مدير ثان')]
  teacher = await person('TEACHER', 'معلم بلا مقرر')
  student = await person('STUDENT', 'طالب بلا صف')
  const visitor = { id: '', name: '', phone: '', cookie: '' }
  refused = [
    ['teacher', teacher, null],
    ['student', student, null],
    ['visitor', visitor, '/login'],
    ['deactivated admin', await person('ADMIN', 'مدير موقوف', true), '/login?expired=1'],
    ['deactivated teacher', await person('TEACHER', 'معلم موقوف', true), '/login?expired=1'],
    ['deactivated student', await person('STUDENT', 'طالب موقوف', true), '/login?expired=1'],
  ]
}, 60_000)

afterAll(() => server?.stop())

// ---- Requests ----

/** The answer with everything that a browser gets, so nothing hidden is missed */
async function get(path: string, { cookie }: Pick<Viewer, 'cookie'>, headers: Record<string, string> = {}) {
  const ask = (to: string) =>
    fetchMany(server.url + to, cookie, { headers: { 'x-real-ip': ADDRESS, ...headers }, redirect: 'manual' })
  let response = await ask(path)
  // Next.js first sends a request for the data alone to the address that is right for its headers
  const right = response.headers.get('location')
  if (headers.rsc && right?.match(/[?&]_rsc\b/)) response = await ask(right)
  const body = await response.text()
  // The parts of the HTML with the data for the browser code have their quotes escaped
  return { status: response.status, to: response.headers.get('location'), body: body.replaceAll('\\"', '"') }
}

type Known = { exportedName: string; filename: string; workers: Record<string, unknown> }
const builtActions = () =>
  Object.entries(
    JSON.parse(readFileSync(`${root}/.next/server/server-reference-manifest.json`, 'utf8')).node as Record<string, Known>
  )

type Answer = { outcome?: Outcome<unknown>; to: string | null; status: number; cookies: string[]; text: string }

/** Calls a Server Action like the browser code of React, from a page that has it */
async function send(name: string, input: unknown, { cookie }: Pick<Viewer, 'cookie'>, page?: string): Promise<Answer> {
  const [id, action] = builtActions().find(([, { exportedName }]) => exportedName === name)!
  const from = Object.keys(action.workers)[0].replace(/^app|\/page$/g, '').replace(/\[\w+\]/g, randomUUID())
  let body: string | FormData = JSON.stringify([input])
  if (input instanceof FormData) {
    body = new FormData()
    for (const [field, value] of input) body.append(`_1_${field}`, value)
    body.append('0', '["$K1"]')
  }
  const response = await fetchMany(server.url + (page ?? from), cookie, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'next-action': id, origin: server.url, 'x-real-ip': ADDRESS, accept: 'text/x-component',
      ...(typeof body === 'string' && { 'content-type': 'text/plain;charset=UTF-8' }),
    },
    body,
  })
  const text = await response.text()
  const result = text.match(/^1:(\{.*\}|\[.*\])$/m)?.[1]
  return {
    outcome: result && JSON.parse(result, (_key, value) => (value === '$undefined' ? undefined : value)), status: response.status, cookies: response.headers.getSetCookie(), text,
    to: response.headers.get('x-action-redirect')?.replace(/;(push|replace)$/, '') ?? null,
  }
}

/** The outcome of an action. A redirect to the page of the new row is a saved one */
const outcomeOf = ({ outcome, to, status, text }: Answer): Outcome<unknown> => {
  if (outcome) return outcome
  if (to?.startsWith('/admin/')) return { success: true, data: null }
  throw new Error(`No outcome: ${status} ${to} ${text.slice(0, 300)}`)
}

// ---- The table of the actions ----

/** The same input with other IDs */
function withIds(input: unknown, change: (id: string) => string): object {
  return JSON.parse(JSON.stringify(input).replace(UUID, change))
}

let number = 0
const unique = (text: string) => `${text} ${(number += 1)}`

const datesIn = (start: number) => ({
  startDate: `${start}-09-01`, endDate: `${start + 1}-06-30`, semester1Start: `${start}-09-01`,
  semester1End: `${start + 1}-01-15`, semester2Start: `${start + 1}-02-01`, semester2End: `${start + 1}-06-30`,
})

/** A student in a new class of this year with two subjects */
async function inClass({ leftOn, yearId = thisYear }: { leftOn?: string; yearId?: string } = {}) {
  const c = await klass(yearId, 1, ['فقه@1', 'حديث@2'])
  const s = await person('STUDENT', 'طالب')
  const start = yearId === thisYear ? day(-50) : day(-400)
  const { id, enrollments } = await member(s.id, c, c.all, start, { leftOn })
  const row = await db.classMembership.findUniqueOrThrow({ where: { id } })
  return { c, s, id, fiqh: enrollments[c.o['فقه@1']], undoes: row.endActionId }
}

async function waiting() {
  const one = await inClass({ yearId: lastYear })
  await passed(one.s.id, one.id)
  return one.id
}

const assign = (offeringId: string, { id: teacherId }: Viewer, ended = false) =>
  db.teacherAssignment.create({
    data: {
      offeringId, teacherId, startedById: admins[0].id, startedOn: date(-50),
      ...(ended && { endedOn: date(0), endedById: admins[0].id }),
    },
  })
const entry = (studentId: string, result: 'PASSED' | 'NOT_PASSED', daysAgo: number) =>
  db.year3Recitation.create({
    data: {
      id: randomUUID(), studentId, result, recitedOn: date(-daysAgo), recordedById: admins[1].id,
      createdAt: date(-daysAgo),
    },
  })

type Row = {
  /** A new input that admin can save */
  make: () => Promise<object>
  /** The warnings that admin must confirm. Undefined: the input has no `confirmed` */
  warns?: string
  /** The audit entries of one change */
  entries: string[]
}

const ACTIONS: Record<string, Record<string, Row>> = {
  'academic-years': {
    createAcademicYearAction: { make: async () => datesIn(2060 + number++), entries: ['academic_year_created'] },
    updateAcademicYearAction: {
      make: async () => {
        const shown = datesIn(2040)
        const days = Object.entries(shown).map(([name, value]) => [name, new Date(`${value}T00:00:00Z`)])
        const { id } = await db.academicYear.create({ data: Object.fromEntries(days) })
        return { id, ...shown, semester1End: '2041-01-20', shown }
      },
      warns: '', entries: ['academic_year_updated'],
    },
    deleteAcademicYearAction: {
      make: async () => {
        const shown = datesIn(2090 - number++)
        const days = Object.entries(shown).map(([name, value]) => [name, new Date(`${value}T00:00:00Z`)])
        return { id: (await db.academicYear.create({ data: Object.fromEntries(days) })).id, shown }
      },
      entries: ['academic_year_deleted'],
    },
  },
  subjects: {
    createSubjectAction: { make: async () => ({ name: unique('مادة') }), entries: ['subject_created'] },
    updateSubjectAction: {
      make: async () => {
        const name = unique('مادة')
        return { id: await subject(name), name: unique('اسم'), shown: { name, stopped: false } }
      },
      entries: ['subject_updated'],
    },
    deleteSubjectAction: {
      make: async () => {
        const name = unique('مادة')
        return { id: await subject(name), shown: { name, stopped: false } }
      },
      entries: ['subject_deleted'],
    },
  },
  classes: {
    createClassAction: {
      make: async () => ({ name: unique('جديد'), academicYearId: thisYear, studyYear: 1, subjects: [] }),
      warns: '', entries: ['class_created'],
    },
    updateClassAction: {
      make: async () => {
        const { c } = await inClass()
        const shown = { name: c.name, academicYearId: thisYear, studyYear: 1 }
        return { id: c.id, ...shown, studyYear: 2, shown }
      },
      warns: 'W6', entries: ['class_updated', 'enrollment_study_year_changed'],
    },
    deleteClassAction: {
      make: async () => {
        const { id, name } = await klass(thisYear, 1, [])
        return { id, shown: { name, academicYearId: thisYear, studyYear: 1 } }
      },
      entries: ['class_deleted'],
    },
    addClassSubjectAction: {
      make: async () => {
        const { c, s } = await inClass()
        const subjectId = await subject('نحو')
        return { classId: c.id, semester: 'FIRST', subjectId, offeringId: null, studentIds: [s.id] }
      },
      warns: '', entries: ['class_subject_added', 'enrollment_created', 'exam_created', 'exam_created'],
    },
    removeClassSubjectAction: {
      make: async () => {
        const { c } = await inClass()
        const link = await db.classSubject.findFirstOrThrow({ where: { classId: c.id, semester: 'FIRST' } })
        return { classSubjectId: link.id }
      },
      warns: 'W5', entries: ['class_subject_removed', 'enrollment_ended'],
    },
    setNextClassAction: {
      make: async () => {
        const [c, next] = [await klass(thisYear, 1, []), await klass(nextYear, 2, [])]
        return { id: c.id, nextClassId: next.id, shown: null }
      },
      entries: ['class_updated'],
    },
  },
  offerings: {
    assignTeacherAction: {
      make: async () => {
        const c = await klass(thisYear, 1, ['فقه@1'])
        const someone = await person('TEACHER', 'معلم', true)
        return { offeringId: c.all[0], teacherId: someone.id, startedOn: day(0) }
      },
      warns: 'W9', entries: ['teacher_assigned'],
    },
    endAssignmentAction: {
      make: async () => {
        const c = await klass(thisYear, 1, ['فقه@1'])
        return { assignmentId: (await assign(c.all[0], await person('TEACHER', 'معلم'))).id }
      },
      entries: ['teacher_unassigned'],
    },
  },
  'class-students': {
    addStudentsAction: {
      make: async () => {
        const c = await klass(thisYear, 1, ['فقه@1'])
        const people = [await person('STUDENT', 'طالب', true), await person('STUDENT', 'طالب')]
        return { classId: c.id, studentIds: people.map((s) => s.id), offeringIds: c.all, startedOn: day(0) }
      },
      warns: 'W9', entries: ['class_student_added', 'class_student_added'],
    },
    endMembershipAction: {
      make: async () => ({ membershipId: (await inClass()).id, kind: 'REMOVED', reason: REASON, endedOn: day(-1) }),
      entries: ['class_student_removed'],
    },
    markAddedByMistakeAction: {
      make: async () => ({ membershipId: (await inClass()).id }), warns: '', entries: ['class_student_added_by_mistake'],
    },
    undoMembershipAction: {
      make: async () => {
        const { id, undoes } = await inClass({ leftOn: day(-1) })
        return { membershipId: id, undoes }
      },
      warns: '', entries: ['class_student_restored'],
    },
    recordYearResultAction: {
      make: async () => ({ memberships: [{ id: (await inClass()).id, shown: null }], result: 'PASSED' }),
      warns: 'W13 W53', entries: ['year_result_recorded'],
    },
    withdrawYearResultAction: {
      make: async () => ({ membershipId: await waiting(), shown: 'PASSED' }), warns: '',
      entries: ['year_result_withdrawn'],
    },
  },
  recitations: {
    recordRecitationAction: {
      make: async () => ({
        id: randomUUID(), studentId: (await inClass()).s.id, result: 'NOT_PASSED', recitedOn: day(-1),
      }),
      entries: ['year3_recitation_recorded'],
    },
    changeRecitationAction: {
      make: async () => {
        const { id } = await entry((await inClass()).s.id, 'NOT_PASSED', 1)
        return { id, result: 'PASSED', recitedOn: day(-2), shown: { result: 'NOT_PASSED', recitedOn: day(-1) } }
      },
      entries: ['year3_recitation_changed'],
    },
    cancelRecitationAction: {
      make: async () => ({ id: (await entry((await inClass()).s.id, 'PASSED', 1)).id }),
      entries: ['year3_recitation_cancelled'],
    },
  },
  'student-record': {
    transferStudentAction: {
      make: async () => {
        const to = await klass(thisYear, 1, ['فقه@1'])
        return { membershipId: (await inClass()).id, classId: to.id, offeringIds: to.all, date: day(0) }
      },
      warns: '', entries: ['class_student_transferred'],
    },
    placeStudentAction: {
      make: async () => {
        const to = await klass(thisYear, 2, ['نحو@1'])
        return { membershipId: await waiting(), classId: to.id, offeringIds: to.all, singles: [] }
      },
      warns: '', entries: ['class_student_added'],
    },
    placeStudentsAction: {
      make: async () => {
        const to = await klass(thisYear, 2, ['نحو@1'])
        return { membershipIds: [await waiting(), await waiting()], classId: to.id }
      },
      warns: '', entries: ['class_student_added', 'class_student_added'],
    },
    enrollInSubjectAction: {
      make: async () => {
        const c = await klass(thisYear, 1, ['فقه@1'])
        const { id: studentId } = await person('STUDENT', 'طالب', true)
        return { studentId, classId: c.id, offeringId: c.all[0], countedStudyYear: 1 }
      },
      warns: 'W9', entries: ['enrollment_created'],
    },
    endEnrollmentAction: {
      make: async () => ({ enrollmentId: (await inClass()).fiqh, kind: 'LEFT', reason: REASON, endedOn: day(0) }),
      warns: '', entries: ['enrollment_ended'],
    },
    undoEnrollmentAction: {
      make: async () => {
        const { fiqh, s } = await inClass()
        const { id } = await db.studentAction.create({ data: { studentId: s.id, createdAt: new Date() } })
        await db.enrollment.update({ where: { id: fiqh }, data: { endedOn: date(0), endKind: 'LEFT', endActionId: id } })
        return { enrollmentId: fiqh, undoes: id }
      },
      warns: '', entries: ['enrollment_restored'],
    },
    replaceSubjectAction: {
      make: async () => {
        const c = await klass(thisYear, 1, ['نحو@1'])
        const { fiqh } = await inClass()
        return { enrollmentId: fiqh, reason: REASON, classId: c.id, offeringId: c.all[0], countedStudyYear: 1 }
      },
      warns: '', entries: ['enrollment_created', 'enrollment_ended'],
    },
    changeCountedYearAction: {
      make: async () => ({ enrollmentId: (await inClass()).fiqh, countedStudyYear: 2, was: 1 }),
      warns: 'W18', entries: ['enrollment_study_year_changed'],
    },
  },
}

/** These change no data. They have their own tests below */
const READING = ['searchOfferingStudentsAction', 'searchStudentsAction', 'searchTeachersAction', 'offeringChoicesAction']

/** The files of the other specs, which test them */
const OTHER_FILES = [
  'account-management', 'auth', 'books', 'exam-intro', 'exam-picks', 'exam-questions', 'exams', 'grade-release', 'grades', 'lectures',
  'makeup-request', 'makeups', 'practice-exams', 'question-bank', 'question-import', 'question-reports',
  'report-question',
  'semester-recitations',
]

const rowsOfActions = Object.values(ACTIONS).flatMap((rows) => Object.entries(rows))

describe('Server Actions', () => {
  it('are all in the table, and the build has no other one', () => {
    const files = readdirSync(`${root}/src/app/actions`).map((file) => file.replace('.ts', ''))
    // A new file belongs into ACTIONS, or into OTHER_FILES when another spec tests it
    expect(files.sort()).toEqual([...Object.keys(ACTIONS), ...OTHER_FILES].sort())
    const own = builtActions().filter(([, { filename }]) =>
      Object.keys(ACTIONS).some((file) => filename.endsWith(`src/app/actions/${file}.ts`))
    )
    const exported = Object.keys(ACTIONS).flatMap((file) =>
      [...readFileSync(`${root}/src/app/actions/${file}.ts`, 'utf8').matchAll(/^export (?:async function|const) (\w+)/gm)]
        .map(([, name]) => name)
    )
    const rows = [...rowsOfActions.map(([name]) => name), ...READING].sort()
    expect(exported.sort()).toEqual(rows)
    expect(own.map(([, { exportedName }]) => exportedName).sort()).toEqual(rows)
    // Not a function that somebody wrote inside a component
    const outside = builtActions().filter(([, { filename }]) => !filename.includes('src/app/actions/'))
    expect(outside).toEqual([])
  })

  it.each(rowsOfActions)('%s', async (name, { make, warns, entries }) => {
    const valid = await make()
    const input = (confirmed: string[] = []) => (warns === undefined ? valid : { ...valid, confirmed })
    const [admin, other] = admins

    const confirmed = await unchanged(async () => {
      const forbidden = input()
      for (const [who, viewer, login] of refused) {
        // Not even the check of the input answers them
        for (const sent of [forbidden, {}]) {
          const { outcome, to } = await send(name, sent, viewer)
          // Teachers have this action. Only the student of the input is not theirs
          const checked = name === 'recordRecitationAction' && who === 'teacher' && sent !== forbidden
          const error = checked ? STALE : FORBIDDEN
          expect([who, to, outcome]).toEqual([who, login, login ? undefined : { success: false, error }])
        }
      }
      // From a page that they may open, which does not have the action
      for (const [viewer, page] of [[teacher, '/teacher/offerings'], [student, '/student/classes']] as const) {
        expect((await send(name, forbidden, viewer, page)).outcome).toEqual({ success: false, error: FORBIDDEN })
      }

      const asAdmin = async (sent: unknown) => codes(outcomeOf(await send(name, sent, admin)))
      const extras = [{ automatic: true }, { actor: 'automatic' }, { role: 'ADMIN' }, { clock: 0 }]
      for (const extra of extras) expect([extra, await asAdmin({ ...input(), ...extra })]).toEqual([extra, STALE])
      for (const sent of [null, 'x', []]) expect(await asAdmin(sent)).toBe(STALE)
      if (JSON.stringify(valid).match(UUID)) {
        expect(await asAdmin(withIds(input(), () => 'x'))).toBe(STALE)
        expect(await asAdmin(withIds(input(), () => randomUUID()))).toMatch(/^academics\./)
      }

      if (!warns) return []
      const first = outcomeOf(await send(name, input(), admin))
      expect(codes(first)).toBe(warns)
      expect(outcomeOf(await send(name, input(['0'.repeat(64)]), admin))).toEqual(first)
      return fingerprints(first)
    })

    // Two admins send the same at once, one with the IDs in capital letters: one change (20.9)
    const before = new Date()
    const { data, entries: written } = await entriesOf(() =>
      Promise.all([
        send(name, input(confirmed), admin),
        send(name, withIds(input(confirmed), (id) => id.toUpperCase()), other),
      ])
    )
    const answers = data.map((answer) => codes(outcomeOf(answer)))
    expect(answers).toContain('saved')
    expect(answers).not.toContain('auth.busy')
    expect((written as { action: string }[]).map(({ action }) => action).sort()).toEqual(entries)
    const rows = await db.auditLog.findMany({ where: { createdAt: { gte: before } } })
    const authors = new Set(rows.map((row) => `${row.userId} ${row.ipAddress}`))
    expect([[`${admin.id} ${ADDRESS}`], [`${other.id} ${ADDRESS}`]]).toContainEqual([...authors])
  })

  it('recordRecitationAction as a teacher: only for the own students of today (16.5, 16.6)', async () => {
    const { c, s, id, fiqh } = await inClass()
    const [now, before] = [await person('TEACHER', 'معلم حالي'), await person('TEACHER', 'معلم سابق')]
    await assign(c.o['فقه@1'], now)
    const past = await assign(c.o['فقه@1'], before)
    const record = (viewer: Viewer, studentId: string) =>
      send('recordRecitationAction', { id: randomUUID(), studentId, result: 'NOT_PASSED', recitedOn: day(0) }, viewer)
    expect(codes(outcomeOf(await record(before, s.id)))).toBe('saved')
    await db.teacherAssignment.update({ where: { id: past.id }, data: { endedOn: date(0), endedById: admins[0].id } })

    const other = (await inClass()).s
    const cases = [[before, s.id], [now, other.id], [now, randomUUID()], [now, admins[0].id], [now, now.id]] as const
    for (const [viewer, studentId] of cases) {
      expect(outcomeOf(await unchanged(() => record(viewer, studentId)))).toEqual({ success: false, error: FORBIDDEN })
    }
    expect(codes(outcomeOf(await record(now, s.id)))).toBe('saved')

    // The student left this subject, and still has another one of the class
    const end = { enrollmentId: fiqh, kind: 'LEFT', reason: REASON, endedOn: day(0), confirmed: [] }
    expect(codes(outcomeOf(await send('endEnrollmentAction', end, admins[0])))).toBe('saved')
    expect(outcomeOf(await unchanged(() => record(now, s.id)))).toEqual({ success: false, error: FORBIDDEN })
    expect((await db.classMembership.findUniqueOrThrow({ where: { id } })).endedOn).toBeNull()
  })

  it('the search for students of an offering is only for teachers, and keeps the name out of the address', async () => {
    const offeringId = (await klass(thisYear, 1, ['فقه@1'])).all[0]
    const input = new FormData()
    for (const [name, value] of Object.entries({ offeringId, search: student.name, class: '' })) input.set(name, value)
    for (const [viewer, login] of [[admins[0], '/403'], [student, '/403'], [{ cookie: '' }, '/login']] as const) {
      const { to, cookies } = await unchanged(() => send('searchOfferingStudentsAction', input, viewer))
      expect([to, cookies]).toEqual([login, []])
    }
    const { to } = await unchanged(() => send('searchOfferingStudentsAction', input, teacher))
    expect(to).toBe(`/teacher/offerings/${offeringId}`)
  })

  it('the searches and the choices of an offering are only for admin, and change nothing', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const form = (fields: Record<string, string>) => {
      const data = new FormData()
      for (const [name, value] of Object.entries(fields)) data.set(name, value)
      return data
    }
    const inputs = {
      searchStudentsAction: form({ classId: c.id, search: student.phone }),
      searchTeachersAction: form({ offeringId: c.all[0], search: teacher.phone }),
      offeringChoicesAction: thisYear,
    }
    for (const [name, input] of Object.entries(inputs)) {
      for (const [who, viewer, login] of refused) {
        const { to, outcome, cookies, text } = await unchanged(() => send(name, input, viewer))
        expect([name, who, to, outcome, cookies]).toEqual([name, who, login ?? '/403', undefined, []])
        expect(text).not.toContain(c.all[0])
      }
      const { status, to, text } = await unchanged(() => send(name, input, admins[0]))
      expect([name, status, to !== '/403']).toEqual([name, 200, true])
      // A phone number is only in the cookie, never in an address
      expect((to ?? '').replace(UUID, '')).not.toMatch(/\d{10}/)
      if (name === 'offeringChoicesAction') expect(text).toContain(c.all[0])
    }
    for (const wrong of ['x', randomUUID(), null, {}]) {
      const answer = await unchanged(() => send('offeringChoicesAction', wrong, admins[0]))
      expect(answer.status).toBe(200)
      expect(answer.outcome).toEqual(
        typeof wrong === 'string' && wrong !== 'x' ? { success: true, data: [] } : { success: false, error: 'academics.staleData' }
      )
      expect(answer.text).not.toMatch(/prisma|zod|select/i)
    }
  })
})

// ---- The table of the pages ----

/** What the pages show. The students and teachers belong to different classes and offerings */
type School = {
  own: TestClass; others: TestClass; left: TestClass; mistake: TestClass
  s: Viewer; mate: Viewer; stranger: Viewer; gone: Viewer
  t: Viewer; former: Viewer
  /** Texts that only admin may see */
  hidden: string[]
}
let w: School

beforeAll(async () => {
  const own = await klass(thisYear, 3, ['فقه@1', 'حديث@1', 'تفسير@2'])
  const others = await klass(thisYear, 1, ['فقه@1', 'سيرة@1'])
  const left = await klass(lastYear, 1, ['عقيدة@1'])
  const mistake = await klass(lastYear, 2, ['تجويد@1'])
  const [s, mate] = [await person('STUDENT', 'طالبة الصف'), await person('STUDENT', 'زميلة الصف')]
  const [stranger, gone] = [await person('STUDENT', 'طالبة غريبة'), await person('STUDENT', 'طالبة غادرت')]
  const [t, former] = [await person('TEACHER', 'معلمة المقرر'), await person('TEACHER', 'معلمة سابقة')]
  await assign(own.o['فقه@1'], t)
  await assign(own.o['فقه@1'], former, true)
  await assign(others.o['سيرة@1'], former)

  await member(mate.id, own, own.all, day(-50))
  await member(stranger.id, others, others.all, day(-50))
  const by = at(admins[1].id, day(0))
  const leave = async (viewer: Viewer, c: TestClass, from: number, to: number) => {
    const { id } = await member(viewer.id, c, c.all, day(from))
    await saved(endMembership(by, { membershipId: id, kind: 'REMOVED', reason: REASON, endedOn: day(to) }))
    return id
  }
  await leave(s, left, -390, -300)
  await leave(gone, own, -50, -10)
  const wrong = await leave(s, mistake, -290, -280)
  await saved(markAddedByMistake(by, { membershipId: wrong, confirmed: [] }))
  await member(s.id, own, own.all, day(-50))
  await entry(s.id, 'NOT_PASSED', 45)
  await entry(s.id, 'PASSED', 20)
  await person('STUDENT', s.name) // The same name, so admin sees the last digits of both
  const hidden = [REASON, admins[1].name, 'REMOVED', 'idLast4', 'idNumber', 'phone', s.phone, mate.phone]
  w = { own, others, left, mistake, s, mate, stranger, gone, t, former, hidden }
}, 60_000)


type Page = {
  role: Role
  /** An address that this role may open */
  path: () => string
  as?: () => Viewer
  /** Other people and IDs that must look like an ID that does not exist */
  refuses?: () => [Viewer, string][]
}

const offering = (c: TestClass, key: string) => `/teacher/offerings/${c.o[key]}`

const PAGES: Record<string, Page> = {
  'admin/academic-years': { role: 'ADMIN', path: () => '/admin/academic-years' },
  'admin/academic-years/[id]': { role: 'ADMIN', path: () => `/admin/academic-years/${thisYear}` },
  'admin/subjects': { role: 'ADMIN', path: () => '/admin/subjects' },
  'admin/continued-warnings': { role: 'ADMIN', path: () => '/admin/continued-warnings' },
  'admin/classes': { role: 'ADMIN', path: () => '/admin/classes' },
  'admin/classes/create': { role: 'ADMIN', path: () => '/admin/classes/create' },
  'admin/classes/[id]': { role: 'ADMIN', path: () => `/admin/classes/${w.own.id}` },
  'admin/classes/[id]/edit': { role: 'ADMIN', path: () => `/admin/classes/${w.own.id}/edit` },
  'admin/classes/[id]/subjects/add': { role: 'ADMIN', path: () => `/admin/classes/${w.own.id}/subjects/add` },
  'admin/classes/[id]/students/add': { role: 'ADMIN', path: () => `/admin/classes/${w.own.id}/students/add` },
  'admin/classes/[id]/results': { role: 'ADMIN', path: () => `/admin/classes/${w.own.id}/results` },
  'admin/offerings/[id]': { role: 'ADMIN', path: () => `/admin/offerings/${w.own.o['فقه@1']}` },
  'admin/students/[id]': { role: 'ADMIN', path: () => `/admin/students/${w.s.id}` },
  'admin/students/[id]/transfer': { role: 'ADMIN', path: () => `/admin/students/${w.s.id}/transfer?class=${w.others.id}` },
  'admin/students/[id]/place': { role: 'ADMIN', path: () => `/admin/students/${w.s.id}/place` },
  'admin/students/[id]/subjects/add': { role: 'ADMIN', path: () => `/admin/students/${w.s.id}/subjects/add` },
  'admin/waiting': { role: 'ADMIN', path: () => '/admin/waiting?inactive=1' },
  'teacher/offerings': { role: 'TEACHER', as: () => w.t, path: () => '/teacher/offerings' },
  'teacher/offerings/[id]': {
    role: 'TEACHER', as: () => w.t, path: () => offering(w.own, 'فقه@1'),
    refuses: () => [
      [w.t, offering(w.own, 'حديث@1')], // Another subject of the same class
      [w.t, offering(w.others, 'سيرة@1')],
      [w.former, offering(w.own, 'فقه@1')], // The assignment has just ended
      [teacher, offering(w.own, 'فقه@1')],
    ],
  },
  'teacher/offerings/[id]/students/[studentId]/recitation': {
    role: 'TEACHER', as: () => w.t, path: () => `${offering(w.own, 'فقه@1')}/students/${w.s.id}/recitation`,
    refuses: () => [
      [w.t, `${offering(w.own, 'فقه@1')}/students/${w.stranger.id}/recitation`],
      [w.t, `${offering(w.own, 'فقه@1')}/students/${w.gone.id}/recitation`], // Left the class
      [w.t, `${offering(w.own, 'فقه@1')}/students/${admins[0].id}/recitation`],
      [w.t, `${offering(w.others, 'سيرة@1')}/students/${w.stranger.id}/recitation`],
      [w.t, `${offering(w.own, 'حديث@1')}/students/${w.s.id}/recitation`],
      [w.former, `${offering(w.own, 'فقه@1')}/students/${w.s.id}/recitation`],
      [w.former, `${offering(w.others, 'سيرة@1')}/students/${w.s.id}/recitation`],
    ],
  },
  'student/classes': { role: 'STUDENT', as: () => w.s, path: () => '/student/classes' },
  'student/classes/[id]': {
    role: 'STUDENT', as: () => w.s, path: () => `/student/classes/${w.own.id}`,
    refuses: () => [
      [w.s, `/student/classes/${w.others.id}`],
      [w.s, `/student/classes/${w.mistake.id}`], // 12.10
      [w.stranger, `/student/classes/${w.own.id}`],
      [student, `/student/classes/${w.own.id}`],
    ],
  },
  'student/subjects': { role: 'STUDENT', as: () => w.s, path: () => '/student/subjects' },
}

/** The areas of the other specs, which test them */
const OTHER_PAGES = [
  /^(403|login)?$/, /^(admin|teacher|student)\/dashboard$/, /^admin\/accounts/, /^(admin\/)?books/, /\/attendance$/,
  /^(admin|teacher|student)\/lectures/, /^admin\/offerings\/\[id\]\/lectures\//, /^((admin|teacher|student)\/)?exams/,
  /^student\/practice/, /^(admin|teacher)\/question-bank/, /^admin\/(question-reports|makeup-requests)$/,
  /^admin\/(grades\/|ready-results|recitations$|site-status$)/, /^student\/grades$/, /^(admin|teacher)\/offerings\/\[id\]\/(activities|percentages|recitations)$/,
  /^(admin|teacher)\/offerings\/\[id\]\/sheet$/, // tests/integration/lectures/permission-matrix.test.ts
]

const viewerOf = ({ role, as }: Page) => (as ? as() : { ADMIN: admins[0], TEACHER: teacher, STUDENT: student }[role])

/** Without the values that are new in every answer */
const constant = (body: string) => body.replace(/nonce(=|":)"[^"]+"/g, '').replace(UUID, '')

describe('pages', () => {
  it('are all in the table', () => {
    const files = readdirSync(`${root}/src/app`, { recursive: true, encoding: 'utf8' })
    const pages = files.filter((file) => /(^|\/)page\.tsx$/.test(file)).map((file) => file.replace(/\/?page\.tsx$/, ''))
    expect(pages.filter((page) => !OTHER_PAGES.some((area) => area.test(page))).sort()).toEqual(Object.keys(PAGES).sort())
  })

  it.each(Object.entries(PAGES))('/%s', async (_name, page) => {
    const path = page.path()
    const viewer = viewerOf(page)
    await unchanged(async () => {
      const own = await get(path, viewer)
      expect([own.status, own.to]).toEqual([200, null])
      const capitals = await get(path.replace(UUID, (id) => id.toUpperCase()), viewer)
      expect(capitals.status).toBe(200)
      // What no link of the site has, but anyone can type
      const names = ['page', 'q', 'search', 'class', 'date', 'year', 'subject', 'replace', 'inactive', 'lectures', 'exams']
      for (const values of [['%00'], ['-1'], ['2026-13-45', '%F0%9F%98%80'], [randomUUID(), 'x']]) {
        const query = values.flatMap((value) => names.map((name) => `${name}=${value}`)).join('&')
        expect([query, (await get(`${path.split('?')[0]}?${query}`, viewer)).status]).toEqual([query, 200])
      }

      // The others get a redirect and nothing else, also when the browser code asks for the data alone
      const everyone: typeof refused = [...refused, ['admin', admins[0], null]]
      for (const [who, other, login] of everyone) {
        if (!login && other === { ADMIN: admins[0], TEACHER: teacher, STUDENT: student }[page.role]) continue
        const to = login ?? '/403'
        const answers = [await get(path, other), await get(path, other, { rsc: '1' })]
        expect([who, answers[0].status, answers[0].to]).toEqual([who, 307, to])
        expect(answers[1].body).toContain(`NEXT_REDIRECT;replace;${to};307;`)
        // Next.js answers a prefetch with the names of the folders, without running the page
        answers.push(await get(path, other, { rsc: '1', 'next-router-prefetch': '1' }))
        expect(answers[2].status).not.toBe(429) // Refused by the request limit, it would prove nothing
        for (const { body } of answers) {
          for (const text of [w.own.name, w.s.name, w.mate.name, ...w.hidden]) {
            expect([who, text, body.includes(text)]).toEqual([who, text, false])
          }
        }
      }
    })
  })

  it.each(Object.entries(PAGES).filter(([name]) => name.includes('[')))('/%s with other IDs', async (_name, page) => {
    const path = page.path()
    const viewer = viewerOf(page)
    const ids = path.match(UUID)!
    // Each ID of the path alone, not of the search
    const wrong = [randomUUID(), 'x', '%00', '1'].flatMap((id) =>
      ids.filter((known) => path.split('?')[0].includes(known)).map((known) => path.replace(known, id))
    )
    await unchanged(async () => {
      if (page.role === 'ADMIN') {
        for (const other of wrong) {
          const { status, body } = await get(other, viewer)
          expect([other, status, body.includes(messages.notFound.title)]).toEqual([other, 404, true])
        }
        return
      }
      // 20.7: a foreign ID gives exactly the answer of an unknown one
      const unknown = await get(wrong[0], viewer)
      expect([unknown.status, unknown.to]).toEqual([307, '/403'])
      const foreign: [Viewer, string][] = [...page.refuses!(), ...wrong.map((other): [Viewer, string] => [viewer, other])]
      for (const [who, other] of page.refuses!()) {
        expect(constant((await get(other, who)).body)).toBe(constant(unknown.body))
      }
      for (const [who, other] of foreign) {
        const answer = await get(other, who)
        expect([other, answer.status, answer.to]).toEqual([other, 307, '/403'])
      }
    })
  })
})

describe('the full responses', () => {
  /** With the data for the browser code */
  const both = async (path: string, viewer: Viewer) => {
    const answers = [await get(path, viewer), await get(path, viewer, { rsc: '1' })]
    return answers.map(({ body }) => body).join('\n')
  }
  const expectWithout = (body: string, texts: string[]) =>
    expect(texts.filter((text) => body.includes(text))).toEqual([])

  it('admin sees all this, so the search finds it', async () => {
    const record = await both(`/admin/students/${w.s.id}`, admins[0])
    expect([REASON, admins[1].name, w.left.name, w.mistake.name, day(-45)].filter((text) => !record.includes(text))).toEqual([])
    expect(await both(`/admin/classes/${w.own.id}/students/add`, admins[0])).toContain('idLast4')
  })

  it('a teacher sees only the name, the class and the recitation in use (19.3 to 19.5)', async () => {
    const list = await both('/teacher/offerings', w.t)
    expect(list).toContain(w.own.name)
    const page = await both(offering(w.own, 'فقه@1'), w.t)
    expect([w.s.name, w.mate.name, w.own.name].filter((text) => !page.includes(text))).toEqual([])
    const recitation = await both(`${offering(w.own, 'فقه@1')}/students/${w.s.id}/recitation`, w.t)
    expect(recitation).toContain(w.s.name)
    for (const body of [list, page, recitation]) {
      expectWithout(body, [
        ...w.hidden, w.gone.name, w.stranger.name, w.left.name, w.mistake.name, w.others.name, w.former.name,
        'حديث', 'تفسير', 'عقيدة', 'تجويد', messages.academics.leftOut,
      ])
    }
    expectWithout(page, ['NOT_PASSED', day(-20), day(-45)])
    expectWithout(recitation, [day(-45), w.mate.name])
  })

  it('a student sees no other person, no reason and no class that was a mistake (11.11, 12.10, 19.14)', async () => {
    const paths = ['/student/classes', `/student/classes/${w.own.id}`, `/student/classes/${w.left.id}`, '/student/subjects']
    const [classes, own, left, subjects] = await Promise.all(paths.map((path) => both(path, w.s)))
    expect([w.own.name, w.left.name].filter((text) => !classes.includes(text))).toEqual([])
    expect([own.includes('تفسير'), left.includes('عقيدة'), subjects.includes('حديث')]).toEqual([true, true, true])
    for (const body of [classes, own, left, subjects]) {
      expectWithout(body, [
        ...w.hidden, w.mate.name, w.gone.name, w.stranger.name, w.t.name, w.mistake.name, w.mistake.id, w.others.name,
        'تجويد', 'LEFT', 'TRANSFERRED', 'MISTAKE', day(-45),
      ])
    }
  })
})

it('no phone or ID number is in the audit log or in the log of the server, which has no other error', async () => {
  expect(await db.auditLog.count()).toBeGreaterThan(rowsOfActions.length)
  const log = server.output()
  await expectNoSecrets([log], { idNumbers })
  const audit = JSON.stringify(await db.auditLog.findMany({ select: { details: true } }))
  for (const text of [log, audit]) expect(text.replace(UUID, '')).not.toMatch(/(?<!\d)05\d{8}(?!\d)/)
  expect(log.match(/^.*(⨯|failed:).*$/gm) ?? []).toEqual([])
})
