import '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { existsSync, globSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Role } from '@/generated/prisma/client'
import { createSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { klass, member, unchanged, user } from '../academics/world'
import { content, newExam, newQuestion, newRequest, publish, putIn } from '../exams/world'
import { enter, gradeSchool, newMakeup, sit, type School } from '../grades/world'
import { startBuiltServer } from '../setup/built-server'
import { expectNoSecrets, findSecrets, UUID } from '../setup/no-secrets'
import { createUser, idNumbers, newPerson } from '../setup/people'
import { packed, readPdf } from './helpers/pdf'

// The table of §9 as real requests to the production build, with every kind of visitor, exam and request.
// It needs `npm run build`. The server uses the real clock, so all times are relative to now.

const texts = messages.readyResults
/** In every text that only admin may see, and only after the release */
const SECRET = 'سرية'
const ENTERED = '37.25'
const later = (hours: number) => new Date(Date.now() + hours * 3_600_000)

let server: Awaited<ReturnType<typeof startBuiltServer>>
let s: School
let secondClass: string
let otherClass: string
/** The released midterm. All others are refused */
let ready: string
let notReady: [name: string, id: string][]
let notFound: [name: string, id: string][]
let admin: string
let phones: string[]
/** Everybody except an active admin, with the address that they get */
let refused: [who: string, cookie: string, to: string][]

async function person(role: Role, fullName: string) {
  const one = newPerson()
  const { id } = await createUser(one, { role })
  await db.user.update({ where: { id }, data: { fullName } })
  return { id, phone: one.phoneNumber }
}
/** A new login ends the one before, so each user needs one cookie for all requests */
const cookieOf = async (userId: string) => `session=${(await db.$transaction((tx) => createSession(tx, userId, null, false))).token}`

/** An exam of an own offering, with a secret question, subject, class and student, that took place at this time */
async function examOf(from: number, to: number, type: 'MIDTERM' | 'FINAL' | 'ADDITIONAL' | 'DEMO' = 'MIDTERM') {
  const own = await gradeSchool(1, ['a@1'])
  const offeringId = own.c.o['a@1']
  const { midterm, final } = own.exams['a@1']
  const id = type === 'MIDTERM' ? midterm : type === 'FINAL' ? final
    : await newExam(offeringId, { type, name: `آخر ${SECRET}`, percentage: type === 'DEMO' ? 0 : 5 })
  await db.exam.updateMany({ where: { offeringId, id: { not: id } }, data: { cancelledAt: new Date() } })
  const { subjectId } = await db.offering.findUniqueOrThrow({ where: { id: offeringId } })
  await db.subject.update({ where: { id: subjectId }, data: { name: `مادة ${SECRET} ${own.tag}` } })
  await db.class.update({ where: { id: own.c.id }, data: { name: `صف ${SECRET} ${own.tag}` } })
  await db.user.update({ where: { id: own.students[0].id }, data: { fullName: `طالبة ${SECRET} NAME` } })
  // Two questions, as sit() needs
  await db.examQuestion.updateMany({ where: { examId: id, position: 1 }, data: { state: 'REMOVED' } })
  await putIn(id, await newQuestion({ subjectId, admin: own.admin }, content(`سؤال ${SECRET} Q${own.tag}Z`)), { points: 10 })
  await publish(id, { startsAt: later(from), endsAt: later(to) })
  return { own, id }
}

beforeAll(async () => {
  server = await startBuiltServer()
  const over = await examOf(-60, -50)
  ready = over.id
  s = over.own
  const offeringId = s.c.o['a@1']
  const people = [
    await person('ADMIN', 'مدير NAME'), await person('ADMIN', 'مدير موقوف'), await person('TEACHER', 'معلم موقوف'),
    await person('STUDENT', `طالبة ${SECRET} كاملة NAME`), await person('STUDENT', `طالبة ${SECRET} ناقصة NAME`),
  ]
  phones = people.map((one) => one.phone)
  const [boss, formerAdmin, formerTeacher, full, less] = people
  const { enrollments } = await member(full.id, s.c, [offeringId], '2026-09-01')
  await sit(full.id, ready, 20)
  const lower = await member(less.id, s.c, [offeringId], '2026-09-01')
  await enter({ admin: boss.id }, lower.enrollments[offeringId], ready, ENTERED)
  expect(Object.keys(enrollments)).toEqual([offeringId])

  const second = await klass(s.yearId, 1, [`${s.tag}a@1`], { [`${s.tag}a@1`]: offeringId })
  secondClass = second.id
  const single = await user('STUDENT') // In the other class of the same offering
  await member(single, second, [offeringId], '2026-09-01')

  const request = await examOf(-60, -50)
  await newRequest({ ...request.own, midterm: request.id } as never, request.own.students[0].id)
  const makeup = await examOf(-60, -50)
  await newMakeup(makeup.own, makeup.own.students[0].id, makeup.id, later(-1).toISOString(), later(1).toISOString())
  const draft = await examOf(-60, -50)
  await db.exam.update({ where: { id: draft.id }, data: { publishedAt: null } })
  const cancelled = await examOf(-60, -50)
  await db.exam.update({ where: { id: cancelled.id }, data: { cancelledAt: new Date() } })
  notReady = [
    ['future', (await examOf(24, 26)).id], ['running', (await examOf(-1, 1)).id], ['waiting for requests', (await examOf(-3, -2)).id],
    ['an undecided request', request.id], ['an open makeup exam', makeup.id], ['a draft', draft.id], ['cancelled', cancelled.id],
    ['a final', (await examOf(-1, 1, 'FINAL')).id],
  ]
  notFound = [
    ['additional', (await examOf(-60, -50, 'ADDITIONAL')).id],
    ['demo', (await examOf(-60, -50, 'DEMO')).id],
    ['unknown', randomUUID()], ['no ID', 'x'],
  ]
  otherClass = makeup.own.c.id

  const [colleague, left] = [await user('TEACHER'), await user('TEACHER')]
  const by = { startedOn: new Date('2026-09-01'), startedById: s.admin }
  await db.teacherAssignment.create({ data: { offeringId, teacherId: left, ...by, endedOn: new Date('2026-10-01'), endedById: s.admin } })
  await db.teacherAssignment.create({ data: { offeringId, teacherId: formerTeacher.id, ...by } })
  admin = await cookieOf(boss.id)
  const stopped = [await cookieOf(formerAdmin.id), await cookieOf(formerTeacher.id)]
  // Their sessions were not deleted
  await db.user.updateMany({ where: { id: { in: [formerAdmin.id, formerTeacher.id] } }, data: { deactivatedAt: new Date() } })
  const expired = await cookieOf(s.admin)
  await db.session.updateMany({ where: { userId: s.admin }, data: { createdAt: later(-48), expiresAt: later(-24) } })
  refused = [
    ['the teacher of the exam', await cookieOf(s.teacher), '/403'], ['another teacher', await cookieOf(colleague), '/403'],
    ['a teacher who left', await cookieOf(left), '/403'], ['the student with full marks', await cookieOf(full.id), '/403'],
    ['a student without', await cookieOf(less.id), '/403'], ['a student of the other class', await cookieOf(single), '/403'],
    ['a visitor', '', '/login'], ['a wrong session', `session=${'0'.repeat(64)}`, '/login?expired=1'],
    ['a deactivated admin', stopped[0], '/login?expired=1'], ['a deactivated teacher', stopped[1], '/login?expired=1'],
    ['an admin whose session is over', expired, '/login?expired=1'],
  ]
}, 90_000)
afterAll(() => server?.stop())

type Kind = 'page' | 'route'
/** The four addresses of this spec for one exam. The list ignores a wrong filter, so it has no such address */
const addresses = (exam: string, classId?: string): [Kind, string][] => [
  ['page', `/admin/ready-results/${exam}${classId ? `?class=${classId}` : ''}`],
  ['route', `/api/ready-results/${exam}/answers`],
  ['route', `/api/ready-results/marks?exam=${exam}${classId ? `&class=${classId}` : ''}`],
]
const lists = (classId: string): [Kind, string][] => [
  ['page', '/admin/ready-results'], ['page', `/admin/ready-results?class=${classId}&exam=MIDTERM&page=1`],
]

type Got = { status: number; to: string | null; body: string; headers: Headers; bytes: Uint8Array }
/** Everything that a browser gets. The data for the browser code is in the HTML with escaped quotes */
async function get(path: string, cookie: string, init: { method?: string; headers?: Record<string, string> } = {}): Promise<Got> {
  const ask = (to: string) => fetch(server.url + to, { redirect: 'manual', method: init.method, headers: { cookie, ...init.headers } })
  let response = await ask(path)
  // Next.js first sends a request for the data alone to the address that is right for its headers
  const right = response.headers.get('location')
  if (init.headers?.rsc && right?.match(/[?&]_rsc\b/)) response = await ask(right)
  const bytes = new Uint8Array(await response.arrayBuffer())
  const body = Buffer.from(bytes).toString().replaceAll('\\"', '"')
  return { status: response.status, to: response.headers.get('location'), body, headers: response.headers, bytes }
}

/** As the browser code of Next.js asks: for the data alone, before a click, and for one part of the page */
const REQUESTS: Record<string, Parameters<typeof get>[2]> = {
  HTML: {},
  HEAD: { method: 'HEAD' },
  RSC: { headers: { rsc: '1' } },
  prefetch: { headers: { rsc: '1', 'next-router-prefetch': '1' } },
  segment: { headers: { rsc: '1', 'next-router-prefetch': '1', 'next-router-segment-prefetch': '/_tree' } },
}
/** Without the values that are new in every answer, and without the ID that was asked for */
const constant = ({ body }: Got) => body.replace(/nonce(=|":)"[^"]+"/g, '').replace(UUID, '').replace(/\/x(?=["/?&])/g, '/')

describe('everybody except admin', () => {
  it('gets the same redirect for every exam and class, existing or not, and nothing else (6.2, 6.3)', async () => {
    await unchanged(async () => {
      for (const [who, cookie, to] of refused) {
        for (const [kind, path] of [
          ...lists(s.c.id), ...addresses(ready), ...addresses(ready, s.c.id), ...notReady.slice(0, 3).flatMap(([, id]) => addresses(id)),
          ...notFound.flatMap(([, id]) => addresses(id)),
        ]) {
          for (const [name, init] of Object.entries(REQUESTS)) {
            if (kind === 'route' && !['HTML', 'HEAD'].includes(name)) continue
            const got = await get(path, cookie, init)
            const at = [who, name, path]
            expect([...at, got.body.includes(SECRET), got.body.includes('%PDF')]).toEqual([...at, false, false])
            expect([...at, got.headers.get('cache-control')]).toEqual([...at, expect.stringContaining('no-store')])
            // Next.js answers a prefetch with the names of the folders, without running the page
            if (['prefetch', 'segment'].includes(name)) continue
            if (name === 'RSC') expect(got.body).toContain(`NEXT_REDIRECT;replace;${to};307;`)
            else expect([...at, got.status, got.to]).toEqual([...at, 307, to])
            if (kind === 'route') expect([...at, got.body]).toEqual([...at, ''])
          }
        }
        const answers = await Promise.all([ready, notReady[0][1], notFound[0][1], randomUUID()].map((id) => get(`/admin/ready-results/${id}`, cookie)))
        expect(new Set(answers.map(constant)).size).toBe(1)
      }
    })
  }, 120_000)
})

describe('admin', () => {
  /** What no answer of this spec has (3.3, 4.4) */
  function expectClean(got: Got) {
    expect(findSecrets(got.body, { idNumbers })).toEqual([])
    expect(phones.filter((phone) => got.body.includes(phone))).toEqual([])
    expect([ENTERED, 'idLast4', 'points', 'ناقصة'].filter((text) => got.body.includes(text))).toEqual([])
    expect(got.headers.get('cache-control')).toContain('no-store')
  }

  it('sees the released exam everywhere, without a phone number, an ID number or a grade', async () => {
    await unchanged(async () => {
      for (const [, path] of [...lists(s.c.id), addresses(ready)[0], addresses(ready, s.c.id)[0]]) {
        for (const init of [REQUESTS.HTML, REQUESTS.RSC]) {
          const got = await get(path, admin, init)
          expect([path, got.status, got.body.includes(`طالبة ${SECRET} كاملة NAME`)]).toEqual([path, 200, true])
          // The answers are only in the file
          expect(got.body).not.toContain(`سؤال ${SECRET}`)
          expectClean(got)
        }
      }
      const other = await get(addresses(ready, secondClass)[0][1], admin)
      expect([other.status, other.body.includes(texts.noFullMarks)]).toEqual([200, true])
      expect(other.body).not.toContain(`طالبة ${SECRET}`)

      const file = await get(`/api/ready-results/${ready}/answers`, admin)
      expect([file.status, file.headers.get('content-type')]).toEqual([200, 'application/pdf'])
      const { pages, info } = await readPdf(file.bytes)
      // The numbers of the format itself look like ID numbers, so this reads what the file says
      expectClean({ ...file, body: pages.join('\n') + JSON.stringify(info) })
      // Latin letters, because the reader changes the order of some Arabic ones
      const all = packed(pages.join('')) + JSON.stringify(info)
      expect([all.includes(`Q${s.tag}Z`), all.includes('NAME'), all.includes('TEACHER')]).toEqual([true, false, false])
      const marks = await get(`/api/ready-results/marks?exam=${ready}`, admin)
      expect(JSON.parse(marks.body)).toEqual({ [ready]: expect.stringMatching(/^[\w-]{22}$/) })
    })
  }, 60_000)

  it('gets nothing about an exam that is not ready, also not its name or a filter choice (1.7, 6.4)', async () => {
    const everywhere = [...lists(s.c.id), ['page', '/admin/ready-results?page=2']].map(([, path]) => path)
    for (const path of everywhere) {
      for (const init of [REQUESTS.HTML, REQUESTS.RSC]) {
        const { body } = await get(path, admin, init)
        for (const [name, id] of [...notReady, ...notFound.slice(0, 2)]) expect([name, body.includes(id)]).toEqual([name, false])
        // The one released exam is the only one with a secret subject
        expect(new Set(body.match(new RegExp(`مادة ${SECRET} \\d+`, 'g')))).toEqual(new Set([`مادة ${SECRET} ${s.tag}`]))
        expect(new Set(body.match(new RegExp(`صف ${SECRET} \\d+`, 'g')))).toEqual(new Set([`صف ${SECRET} ${s.tag}`]))
      }
    }
    for (const [name, id] of notReady) {
      const [page, file, marks] = await Promise.all(addresses(id).map(([, path]) => get(path, admin)))
      expect([name, page.status, page.body.includes(texts.notReady)]).toEqual([name, 200, true])
      expect([name, file.status, file.body]).toEqual([name, 409, texts.notReady])
      expect([name, marks.status, marks.body]).toEqual([name, 200, '{}'])
      const data = await get(addresses(id)[0][1], admin, REQUESTS.RSC)
      for (const got of [page, file, marks, data]) expect([name, got.body.includes(SECRET)]).toEqual([name, false])
    }
  }, 60_000)

  it('gets "الصفحة غير موجودة" for another kind of exam, an unknown ID and a class of another exam (6.5)', async () => {
    for (const [name, id] of notFound) {
      const [page, file, marks] = await Promise.all(addresses(id).map(([, path]) => get(path, admin)))
      expect([name, page.status, page.body.includes(messages.notFound.title)]).toEqual([name, 404, true])
      expect([name, file.status, file.body]).toEqual([name, 404, messages.ui.notFound])
      expect([name, marks.status, marks.body]).toEqual([name, ...(id === 'x' ? [400, ''] : [200, '{}'])])
      for (const got of [page, file, marks]) expect([name, got.body.includes(SECRET)]).toEqual([name, false])
    }
    for (const classId of [otherClass, randomUUID(), 'x']) {
      const page = await get(`/admin/ready-results/${ready}?class=${classId}`, admin)
      expect([classId, page.status, page.body.includes(SECRET)]).toEqual([classId, 404, false])
    }
  }, 60_000)
})

it('no name, answer, phone or ID number is in the log of the server or in the audit log', async () => {
  const log = server.output()
  await expectNoSecrets([log], { idNumbers })
  expect([SECRET, ...phones].filter((text) => log.includes(text))).toEqual([])
  expect(log).not.toMatch(/⨯|failed:/)
  expect(JSON.stringify(await db.auditLog.findMany({ select: { details: true } }))).not.toContain(SECRET)
})

it('has every page and route of this spec, and none shows something before its check', () => {
  const pages = globSync('src/app/**/ready-results/**/{page,route,layout,template,loading,default}.{ts,tsx}')
  expect(pages.sort()).toEqual([
    'src/app/admin/ready-results/[examId]/page.tsx', 'src/app/admin/ready-results/page.tsx',
    'src/app/api/ready-results/[examId]/answers/route.ts', 'src/app/api/ready-results/marks/route.ts',
  ])
  expect(existsSync('src/app/admin/layout.tsx')).toBe(false)
})
