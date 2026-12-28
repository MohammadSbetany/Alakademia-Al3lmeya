import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import * as actions from '@/app/actions/lectures'
import { POST as saveRoute } from '@/app/api/lectures/[id]/attendance/route'
import { hebronNow } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { readSource, reachedFrom, sourceFiles } from '../../unit/source-files'
import { klass, member, unchanged, user, year } from '../academics/world'
import { logIn } from '../setup/log-in'
import { lecture, mark, record, teach, type TestLecture } from './world'

// The table of §9 of the design. Every page, action and route of this spec has a row, also a new one

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => '/',
}))

const today = hebronNow(new Date()).day
const PEOPLE = [
  'admin', 'teacher', 'another teacher', 'a teacher who left', 'a student', 'another student',
  'a visitor', 'a deactivated admin', 'a deactivated teacher', 'a deactivated student',
] as const
type Person = (typeof PEOPLE)[number]

let ids: Partial<Record<Person, string>>
let offeringId: string, otherOffering: string, enrollmentId: string
/** `open` lasts the whole day of today */
let open: TestLecture, past: TestLecture, cancelled: TestLecture, mistake: TestLecture, foreign: TestLecture
beforeAll(async () => {
  const y = await year(2030)
  const c = await klass(y, 1, ['matrix@1'])
  const other = await klass(y, 1, ['matrix other@1'])
  ;[offeringId, otherOffering] = [c.all[0], other.all[0]]
  const off = async (id: string) => {
    await db.user.update({ where: { id }, data: { deactivatedAt: new Date() } })
    return id
  }
  ids = {
    admin: await user('ADMIN', 'Admin'), teacher: await user('TEACHER', 'Teacher'), 'another teacher': await user('TEACHER', 'Foreign'),
    'a teacher who left': await user('TEACHER', 'Former'), 'a student': await user('STUDENT', 'Ali'), 'another student': await user('STUDENT', 'Badr'),
    'a deactivated admin': await user('ADMIN'), 'a deactivated teacher': await user('TEACHER'), 'a deactivated student': await user('STUDENT'),
  }
  await teach(offeringId, ids.teacher!)
  await teach(offeringId, ids['a deactivated teacher']!)
  await teach(otherOffering, ids['another teacher']!)
  const left = await teach(offeringId, ids['a teacher who left']!)
  await db.teacherAssignment.update({ where: { id: left.id }, data: { endedOn: new Date('2030-10-01'), endedById: ids.admin } })
  const { id: membershipId, enrollments } = await member(ids['a student']!, c, c.all, '2020-09-01')
  enrollmentId = enrollments[offeringId]
  await member(ids['a deactivated student']!, c, c.all, '2020-09-01')
  await member(ids['another student']!, other, other.all, '2020-09-01')
  open = await lecture(offeringId, `${today} 00:00-23:59`)
  past = await lecture(offeringId, '2024-10-05 10:00-11:00')
  cancelled = await lecture(offeringId, '2024-10-12 10:00-11:00', { status: 'CANCELLED' })
  mistake = await lecture(offeringId, '2024-10-19 10:00-11:00', { status: 'MISTAKE' })
  foreign = await lecture(otherOffering, `${today} 00:00-23:59`)
  await record(past, ids['a student']!, { membershipId, enrollmentId }, 'ABSENT', ids.teacher)
  for (const person of PEOPLE) if (person.includes('deactivated')) await off(ids[person]!)
})

async function become(person: Person): Promise<void> {
  clearCookies()
  if (ids[person]) await logIn(ids[person]!)
}

const LOGIN = { 'a visitor': '/login', 'a deactivated admin': '/login?expired=1', 'a deactivated teacher': '/login?expired=1', 'a deactivated student': '/login?expired=1' }
const F = '/403'
const FORBIDDEN = { success: false, error: 'auth.actionForbidden' }
const DAY_ENDED = { success: false, error: 'lectures.dayEnded' }
const STALE = { success: false, error: 'academics.staleData' }

// ---- What belongs to this spec ----

/** Reaching one of these means: lectures or attendance. lib/academics uses the queries of W24, but none of these */
const OF_THIS_SPEC = [
  'lib/lectures/index.ts', 'lib/lectures/views.ts', 'lib/lectures/admin-views.ts', 'lib/lectures/attendance.ts', 'lib/lectures/lectures.ts',
  'lib/db/queries/lecture-pages.ts', 'lib/db/queries/attendance.ts', 'lib/lectures/sheet.ts', 'lib/db/queries/offering-sheet.ts',
]
const ENTRY = /^(app\/(.*\/)?(page|route|default|layout)\.[jt]sx?|app\/actions\/.*|pages\/.*)$/
const found = sourceFiles.filter((file) => ENTRY.test(file) && (
  /lecture|attendance/.test(file) || reachedFrom(file, { values: true }).some((reached) => OF_THIS_SPEC.includes(reached))
))

// ---- Pages ----

type Props = { params: Promise<Record<string, string>>; searchParams: Promise<Record<string, string>> }
type Row = {
  /** The parts of the address. `id` is replaced by the wrong ones */
  params?: () => Record<string, string>
  query?: () => Record<string, string>
  /** Everybody else gets /403, or the login page */
  allowed: Person[]
  /** What an allowed person gets for an ID that does not exist, or is no ID */
  unknown?: string
  /** Not for a lecture marked as a mistake. Admin sees it */
  mistake?: string
}
const ANY_TEACHER: Person[] = ['teacher', 'another teacher', 'a teacher who left']
const ofLecture = () => ({ id: open.id })
const ofOffering = () => ({ id: offeringId })
const ofStudent = () => ({ id: ids['a student']! })
const PAGES: Record<string, Row> = {
  'app/admin/dashboard/page.tsx': { allowed: ['admin'] },
  'app/admin/lectures/page.tsx': { allowed: ['admin'] },
  'app/admin/lectures/missing/page.tsx': { allowed: ['admin'] },
  'app/admin/lectures/[id]/page.tsx': { params: ofLecture, allowed: ['admin'], unknown: 'not found', mistake: 'open' },
  'app/admin/lectures/[id]/edit/page.tsx': { params: ofLecture, allowed: ['admin'], unknown: 'not found' },
  'app/admin/offerings/[id]/page.tsx': { params: ofOffering, allowed: ['admin'], unknown: 'not found' },
  'app/admin/offerings/[id]/lectures/add/page.tsx': { params: ofOffering, allowed: ['admin'], unknown: 'not found' },
  'app/admin/offerings/[id]/lectures/weekly/page.tsx': { params: ofOffering, allowed: ['admin'], unknown: 'not found' },
  'app/admin/offerings/[id]/sheet/page.tsx': { params: ofOffering, allowed: ['admin'], unknown: 'not found' },
  'app/admin/students/[id]/page.tsx': { params: ofStudent, allowed: ['admin'], unknown: 'not found' },
  'app/admin/students/[id]/attendance/page.tsx': {
    params: ofStudent, query: () => ({ enrollment: enrollmentId }), allowed: ['admin'], unknown: 'not found',
  },
  'app/teacher/dashboard/page.tsx': { allowed: ANY_TEACHER },
  'app/teacher/lectures/page.tsx': { allowed: ANY_TEACHER },
  'app/teacher/lectures/[id]/page.tsx': { params: ofLecture, allowed: ['teacher'], unknown: F, mistake: F },
  'app/teacher/offerings/[id]/page.tsx': { params: ofOffering, allowed: ['teacher'], unknown: F },
  'app/teacher/offerings/[id]/sheet/page.tsx': { params: ofOffering, allowed: ['teacher'], unknown: F },
  'app/teacher/offerings/[id]/students/[studentId]/attendance/page.tsx': {
    params: () => ({ id: offeringId, studentId: ids['a student']! }), allowed: ['teacher'], unknown: F,
  },
  'app/student/dashboard/page.tsx': { allowed: ['a student', 'another student'] },
  'app/student/lectures/page.tsx': { allowed: ['a student', 'another student'] },
  'app/student/attendance/page.tsx': { allowed: ['a student', 'another student'] },
}

const NOT_FOUND = 'NEXT_HTTP_ERROR_FALLBACK;404'
async function visit(file: string, params: Record<string, string> = {}, query: Record<string, string> = {}): Promise<string> {
  const { default: Page } = (await import(/* @vite-ignore */ `../../../src/${file}`)) as { default: (props: Props) => Promise<unknown> }
  try {
    return (await redirectOf(() => Page({ params: Promise.resolve(params), searchParams: Promise.resolve(query) }))) ?? 'open'
  } catch (error) {
    if ((error as { digest?: string }).digest === NOT_FOUND) return 'not found'
    throw error
  }
}

describe('pages', () => {
  it('all have a row', () => {
    expect(found.filter((file) => file.endsWith('/page.tsx')).sort()).toEqual(Object.keys(PAGES).sort())
  })

  it.each(Object.entries(PAGES))('%s', async (file, { params, query, allowed, unknown, mistake: ofMistake }) => {
    const answers: Record<string, string> = {}
    await unchanged(async () => {
      for (const person of PEOPLE) {
        await become(person)
        answers[person] = await visit(file, params?.(), query?.())
      }
    })
    expect(answers).toEqual(Object.fromEntries(PEOPLE.map((person) =>
      [person, allowed.includes(person) ? 'open' : (LOGIN as Record<string, string>)[person] ?? F])))
    if (!params) return

    // Each wrong part of the address alone, for those who may open the page and for those who may not
    for (const part of Object.keys(params())) {
      for (const wrong of [randomUUID(), 'x', `${params()[part]}' OR true --`, '\0']) {
        for (const person of ['admin', 'teacher', 'a student'] as const) {
          await become(person)
          expect([part, wrong, person, await visit(file, { ...params(), [part]: wrong }, query?.())])
            .toEqual([part, wrong, person, allowed.includes(person) ? unknown : F])
        }
      }
    }
    if (ofMistake) {
      await become(allowed[0])
      expect(await visit(file, { id: mistake.id })).toBe(ofMistake)
    }
  })

  it('of a teacher give nothing for the data of another offering', async () => {
    await become('teacher')
    expect(await visit('app/teacher/lectures/[id]/page.tsx', { id: foreign.id })).toBe(F)
    expect(await visit('app/teacher/offerings/[id]/page.tsx', { id: otherOffering })).toBe(F)
    for (const kind of ['attendance', 'signatures']) {
      expect(await visit('app/teacher/offerings/[id]/sheet/page.tsx', { id: otherOffering }, { kind })).toBe(F)
    }
    const student = 'app/teacher/offerings/[id]/students/[studentId]/attendance/page.tsx'
    for (const [id, studentId] of [[otherOffering, ids['another student']!], [offeringId, ids['another student']!], [otherOffering, ids['a student']!]]) {
      expect(await visit(student, { id, studentId })).toBe(F)
    }
  })
})

// ---- Server Actions ----

const shown = ({ id, day, start, end, status }: TestLecture) => ({ id, day, start, end, status })
const slotOf = ({ day, start, end }: TestLecture) => ({ day, start, end })
/** An input that admin may send, and the same one for a lecture or offering that does not exist */
const ACTIONS: Record<keyof typeof actions, { input: () => object; unknown: () => object }> = {
  createLecturesAction: {
    input: () => ({ offeringId, lectures: [{ day: '2030-10-05', start: '10:00', end: '11:00' }], confirmed: [] }),
    unknown: () => ({ offeringId: randomUUID(), lectures: [{ day: '2030-10-05', start: '10:00', end: '11:00' }], confirmed: [] }),
  },
  updateLecturesAction: {
    input: () => ({ lectures: [shown(foreign)], day: '2030-10-12', start: '10:00', end: '11:00', confirmed: [] }),
    unknown: () => ({ lectures: [{ ...shown(foreign), id: randomUUID() }], start: '10:00', end: '11:00', confirmed: [] }),
  },
  closeLecturesAction: {
    input: () => ({ lectures: [shown(open)], status: 'CANCELLED', confirmed: [] }),
    unknown: () => ({ lectures: [shown(open), { ...shown(open), id: randomUUID() }], status: 'CANCELLED', confirmed: [] }),
  },
  restoreLectureAction: {
    input: () => ({ lecture: shown(cancelled), confirmed: [] }),
    unknown: () => ({ lecture: { ...shown(cancelled), id: randomUUID() }, confirmed: [] }),
  },
}

/** What a request may not decide: who asks, when, and that nobody has to confirm */
const CLAIMS = [
  { actor: 'automatic' }, { automatic: true }, { role: 'ADMIN' }, { clock: '2020-01-01T00:00:00Z' }, { now: '2020-01-01' },
  { ipAddress: '1.1.1.1' }, { userId: randomUUID() }, { fromSession: true }, { warnings: [] },
]

describe('Server Actions', () => {
  it('all have a row', () => {
    const files = found.filter((file) => file.startsWith('app/actions/'))
    expect(files).toEqual(['app/actions/lectures.ts'])
    const exported = [...readSource(files[0]).matchAll(/^export (?:async function|const) (\w+)/gm)].map(([, name]) => name)
    expect(exported.sort()).toEqual(Object.keys(ACTIONS).sort())
    expect(Object.keys(actions).sort()).toEqual(Object.keys(ACTIONS).sort())
  })

  it.each(Object.entries(ACTIONS))('%s is only for admin', async (name, { input, unknown }) => {
    const act = actions[name as keyof typeof actions] as (raw: unknown) => Promise<unknown>
    await unchanged(async () => {
      for (const person of PEOPLE.filter((one) => one !== 'admin')) {
        await become(person)
        for (const raw of [input(), unknown(), { ...input(), role: 'ADMIN' }, null]) {
          const target = (LOGIN as Record<string, string>)[person]
          if (target) expect(await redirectOf(() => act(raw))).toBe(target)
          else expect(await act(raw)).toEqual(FORBIDDEN)
        }
      }
      await become('admin')
      expect(await act(unknown())).toEqual(STALE)
    })
  })

  it.each(Object.entries(ACTIONS))('%s takes nothing from admin that only the server knows', async (name, { input }) => {
    const act = actions[name as keyof typeof actions] as (raw: unknown) => Promise<unknown>
    await become('admin')
    const confirmations = [undefined, null, 'all', ['x'], [null], Array.from({ length: 1_002 }, () => 'a'.repeat(64))]
    await unchanged(async () => {
      for (const changes of [...CLAIMS, ...confirmations.map((confirmed) => ({ confirmed }))]) {
        expect([changes, await act({ ...input(), ...changes })]).toEqual([changes, STALE])
      }
      for (const raw of [undefined, null, '', [], [input()], { input: input() }, new FormData()]) {
        expect(await act(raw)).toEqual(STALE)
      }
    })
  })
})

// ---- The route ----

const HOST = 'site.example'
function send(l: TestLecture, id = l.id, changes: object = {}, headers: Record<string, string> = {}) {
  const body = JSON.stringify({ lecture: slotOf(l), choices: [mark(ids['a student']!, 'PRESENT')], confirmed: [], ...changes })
  const all = { host: HOST, origin: `https://${HOST}`, 'content-type': 'application/json', 'content-length': `${Buffer.byteLength(body)}` }
  const request = new Request(`https://${HOST}/`, { method: 'POST', headers: { ...all, ...headers }, body })
  return saveRoute(request, { params: Promise.resolve({ id }) })
}
const read = async (response: Response) => [response.status, await response.json()] as const

describe('the route', () => {
  it('has a row', () => {
    expect(found.filter((file) => /route\.ts$|^pages\//.test(file))).toEqual(['app/api/lectures/[id]/attendance/route.ts'])
    expect([...readSource('app/api/lectures/[id]/attendance/route.ts').matchAll(/^export .*? (\w+)\(/gm)].map(([, name]) => name)).toEqual(['POST'])
  })

  it('is only for admin and the teachers of the offering', async () => {
    await unchanged(async () => {
      for (const person of PEOPLE.filter((one) => one !== 'admin' && one !== 'teacher')) {
        await become(person)
        for (const l of [open, past, cancelled, mistake]) {
          const target = (LOGIN as Record<string, string>)[person]
          if (target) expect(await redirectOf(() => send(l))).toBe(target)
          else expect(await read(await send(l))).toEqual([403, FORBIDDEN])
        }
      }
      await become('teacher')
      for (const [l, id] of [[foreign, foreign.id], [mistake, mistake.id], [open, randomUUID()]] as const) {
        expect(await read(await send(l, id))).toEqual([403, FORBIDDEN])
      }
      expect(await read(await send(cancelled))).toEqual([200, STALE])
      expect(await read(await send(past))).toEqual([200, DAY_ENDED])
    })
  })

  it('takes the time from the server only', async () => {
    await become('teacher')
    const early = new Date('2024-10-05T08:30:00Z').toUTCString()
    await unchanged(async () => {
      for (const name of ['date', 'x-request-time', 'x-now', 'if-unmodified-since']) {
        expect(await read(await send(past, past.id, {}, { [name]: early }))).toEqual([200, DAY_ENDED])
      }
      for (const claim of [...CLAIMS, { arrivedAt: early }]) {
        expect(await read(await send(open, open.id, claim))).toEqual([200, STALE])
      }
    })
  })

  it('counts a student of another offering, and changes nothing for them, also for admin', async () => {
    await unchanged(async () => {
      for (const person of ['teacher', 'admin'] as const) {
        await become(person)
        for (const id of [ids['another student']!, ids.teacher!, randomUUID()]) {
          const [status, body] = await read(await send(open, open.id, { choices: [mark(id, 'PRESENT')] }))
          expect([status, body.data.notInList, Object.keys(body.data.values)]).toEqual([200, 1, expect.not.arrayContaining([id])])
        }
      }
    })
  })
})

it('no layout and no other kind of file reaches lectures or attendance', () => {
  expect(found.filter((file) => !file.endsWith('/page.tsx') && !file.startsWith('app/actions/') && !/route\.ts$/.test(file))).toEqual([])
})
