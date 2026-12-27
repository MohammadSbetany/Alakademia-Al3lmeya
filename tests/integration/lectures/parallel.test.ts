import { beforeAll, describe, expect, it } from 'vitest'
import { endAssignment, endMembership, transferStudent, type Outcome } from '@/lib/academics'
import { deactivateAccount } from '@/lib/accounts'
import { db } from '@/lib/db'
import { closeLectures, createLectures, updateLectures, type SaveResult } from '@/lib/lectures'
import { at, codes, insist, klass, member, tally, user, year } from '../academics/world'
import { duringTheWait } from '../setup/locks'
import { lecture, list, mark, save, teach, type Recorder, type TestLecture } from './world'

// Requests that arrive at the same moment

const ROUNDS = 30
const START = '2030-09-01'
const DAY = '2030-10-05'

let admin: string
let t1: Recorder
let t2: Recorder
let y: string
beforeAll(async () => {
  admin = await user('ADMIN')
  t1 = { id: await user('TEACHER'), role: 'TEACHER' }
  t2 = { id: await user('TEACHER'), role: 'TEACHER' }
  y = await year(2030)
})

let rooms = 0
/** A class with its students and teachers. `next` gives a new lecture for each round */
async function room(size: number, ...teachers: Recorder[]) {
  const c = await klass(y, 1, [`parallel ${++rooms}@1`])
  const ids: string[] = []
  for (let i = 0; i < size; i++) {
    ids.push(await user('STUDENT'))
    await member(ids[i], c, c.all, START)
  }
  for (const { id } of teachers) await teach(c.all[0], id)
  const next = () => lecture(c.all[0], `${DAY} 10:00-11:00`)
  // Two scheduled lectures of an offering cannot start together
  const done = (l: TestLecture) => db.lecture.update({ where: { id: l.id }, data: { status: 'MISTAKE' } })
  return { offeringId: c.all[0], ids, next, done }
}

const stored = async (l: TestLecture) =>
  Object.fromEntries((await db.attendance.findMany({ where: { lectureId: l.id } })).map((a) => [a.studentId, a.status]))
const entries = (l: TestLecture) =>
  db.auditLog.count({ where: { action: { startsWith: 'attendance_' }, details: { path: ['lectureId'], equals: l.id } } })
const isSaved = (outcome: Outcome<SaveResult>) => outcome.success && outcome.data.saved

describe('two people who save the same lecture at once', () => {
  it('both keep their choices for different students', async () => {
    const { ids, next, done } = await room(6, t1, t2)
    for (let round = 0; round < ROUNDS; round++) {
      const l = await next()
      const both = await Promise.all([
        save(l, t1, ids.slice(0, 4).map((id) => mark(id, 'PRESENT'))),
        // The student in the middle is in both requests, with the same status
        save(l, t2, ids.slice(3).map((id) => mark(id, id === ids[3] ? 'PRESENT' : 'ABSENT'))),
      ])
      expect(both.map(isSaved)).toEqual([true, true])
      expect(await stored(l)).toEqual(Object.fromEntries(ids.map((id, i) => [id, i < 4 ? 'PRESENT' : 'ABSENT'])))
      expect(await entries(l)).toBe(6)
      expect(await db.attendanceValue.count({ where: { lectureId: l.id } })).toBe(6)
      await done(l)
    }
  }, 60_000)

  it('one wins and the other one is asked, for different choices of the same students', async () => {
    const { ids, next, done } = await room(3, t1, t2)
    for (let round = 0; round < ROUNDS; round++) {
      const l = await next()
      const both = await Promise.all([
        save(l, t1, ids.map((id) => mark(id, 'PRESENT'))), save(l, t2, ids.map((id) => mark(id, 'ABSENT'))),
      ])
      const winner = isSaved(both[0]) ? 0 : 1
      const status = winner === 0 ? 'PRESENT' : 'ABSENT'
      expect(both.map(isSaved)).toEqual([winner === 0, winner === 1])
      expect(both[1 - winner]).toMatchObject({ data: { conflicts: expect.arrayContaining(ids.map((id) => ({ id, value: status }))) } })
      expect(await stored(l)).toEqual(Object.fromEntries(ids.map((id) => [id, status])))
      expect(await entries(l)).toBe(3)
      await done(l)
    }
  }, 60_000)

  it('the same request that comes 5 times is saved once', async () => {
    const { ids, next } = await room(5, t1)
    const l = await next()
    const all = await Promise.all(Array.from({ length: 5 }, () => save(l, t1, ids.map((id) => mark(id, 'PRESENT')))))
    expect(all.map(isSaved)).toEqual([true, true, true, true, true])
    expect(await entries(l)).toBe(5)
  })
})

describe('saving while admin changes the same lecture', () => {
  const ctx = () => at(admin, DAY)
  it.each<[string, (l: TestLecture) => Promise<Outcome<unknown>>]>([
    ['moves it', (l) => updateLectures(ctx(), { lectures: [l], day: '2030-10-20', start: '10:00', end: '11:00', confirmed: [] })],
    ['cancels it', (l) => closeLectures(ctx(), { lectures: [l], status: 'CANCELLED', confirmed: [] })],
    ['marks it as a mistake', (l) => closeLectures(ctx(), { lectures: [l], status: 'MISTAKE', confirmed: [] })],
  ])('never does both when admin %s', async (_, change) => {
    const { ids, next, done } = await room(3, t1)
    let recorded = 0
    for (let round = 0; round < ROUNDS; round++) {
      const l = await next()
      const run = [() => save(l, t1, ids.map((id) => mark(id, 'PRESENT'))), () => change(l)]
      // Each of them starts first in half of the rounds
      const [first, second] = round % 2 ? run : [...run].reverse()
      const answers = await Promise.all([first(), second()])
      const [saving, changing] = round % 2 ? answers : [...answers].reverse()

      const count = await db.attendance.count({ where: { lectureId: l.id } })
      const row = await db.lecture.findUniqueOrThrow({ where: { id: l.id } })
      const changed = row.status !== 'SCHEDULED' || row.day.toISOString().slice(0, 10) !== DAY
      expect([count, changed]).toEqual(codes(saving) === 'saved' ? [3, false] : [0, true])
      expect(changing.success).toBe(changed)
      recorded += count / 3
      await done(l)
    }
    console.log(`saved first in ${recorded} of ${ROUNDS} rounds`)
  }, 60_000)
})

describe('saving while an account is deactivated or an assignment ends', () => {
  it('saves all or nothing of a teacher, and refuses the next request', async () => {
    const { offeringId, ids, next, done } = await room(3)
    const answers: Outcome<unknown>[] = []
    for (let round = 0; round < ROUNDS; round++) {
      const l = await next()
      const teacher: Recorder = { id: await user('TEACHER'), role: 'TEACHER' }
      const { id: assignmentId } = await teach(offeringId, teacher.id)
      const [saving, ending] = await Promise.all([
        save(l, teacher, ids.map((id) => mark(id, 'PRESENT'))),
        round % 2 ? endAssignment(at(admin, DAY), { assignmentId }) : deactivateAccount({ id: admin, ipAddress: null }, teacher.id),
      ])
      expect(ending.success).toBe(true)
      expect(await db.attendance.count({ where: { lectureId: l.id } })).toBe(saving.success ? 3 : 0)
      expect(codes(await save(l, teacher, [mark(ids[0], 'ABSENT', 'PRESENT', null)]))).toBe('auth.actionForbidden')
      answers.push(saving)
      await done(l)
    }
    for (const code of Object.keys(tally(answers))) expect(['saved', 'auth.actionForbidden']).toContain(code)
  }, 60_000)

  it('saves the others when a student is deactivated, and keeps a status that was first', async () => {
    const { ids, offeringId, next, done } = await room(2, t1)
    const { membershipId } = await db.enrollment.findFirstOrThrow({ where: { offeringId } })
    const { classId } = await db.classMembership.findUniqueOrThrow({ where: { id: membershipId } })
    for (let round = 0; round < ROUNDS; round++) {
      const l = await next()
      const leaves = await user('STUDENT')
      await member(leaves, { id: classId, name: '', o: {}, all: [offeringId] }, [offeringId], START)
      const [saving, ending] = await Promise.all([
        save(l, t1, [...ids, leaves].map((id) => mark(id, 'PRESENT'))),
        deactivateAccount({ id: admin, ipAddress: null }, leaves),
      ])
      expect(ending.success).toBe(true)
      const notInList = saving.success && saving.data.saved ? saving.data.notInList : -1
      expect([0, 1]).toContain(notInList)
      expect(await db.attendance.count({ where: { lectureId: l.id } })).toBe(3 - notInList)
      await done(l)
    }
  }, 60_000)
})

describe('saving while a student leaves or moves', () => {
  const BEFORE = '2030-10-01' // So the student is not on the list of DAY any more
  type Student = { membershipId: string; offeringId: string }
  const leave = ({ membershipId }: Student) =>
    endMembership(at(admin, DAY), { membershipId, kind: 'LEFT', reason: 'x', endedOn: BEFORE })
  const transfer = async ({ membershipId, offeringId }: Student, shared: boolean) => {
    const { subject } = await db.offering.findUniqueOrThrow({ where: { id: offeringId }, include: { subject: true } })
    const key = `${subject.name}@1`
    const next = await klass(y, 1, [key], shared ? { [key]: offeringId } : {})
    return () => insist((confirmed) =>
      transferStudent(at(admin, DAY), { membershipId, classId: next.id, offeringIds: next.all, date: BEFORE, confirmed }))
  }

  it.each<[string, boolean, (s: Student) => Promise<() => Promise<Outcome<unknown>>>]>([
    ['leaves', false, async (s) => () => leave(s)],
    ['moves to another offering', false, (s) => transfer(s, false)],
    ['moves with the same offering', true, (s) => transfer(s, true)],
  ])('keeps a status that was first when a student %s, and always saves the others', async (_, staysOnList, prepare) => {
    const { ids, offeringId, next, done } = await room(2, t1)
    const { classId } = await db.classSubject.findFirstOrThrow({ where: { offeringId } })
    let first = 0
    for (let round = 0; round < ROUNDS; round++) {
      const l = await next()
      const s = await user('STUDENT')
      const { id: membershipId } = await member(s, { id: classId, name: '', o: {}, all: [offeringId] }, [offeringId], START)
      const change = await prepare({ membershipId, offeringId })
      // A change of the class takes longer than saving, so saving starts 0 to 58 ms later and meets each part of it
      const later = new Promise((resolve) => setTimeout(resolve, round * 2))
      const [changing, saving] = await Promise.all([
        change(), later.then(() => save(l, t1, [...ids, s].map((id) => mark(id, 'PRESENT')))),
      ])

      expect(codes(changing)).toBe('saved')
      const notInList = saving.success && saving.data.saved ? saving.data.notInList : -1
      expect(staysOnList ? [0] : [0, 1]).toContain(notInList)
      const expected = [...ids, ...(notInList === 0 ? [s] : [])].sort()
      expect(await stored(l)).toEqual(Object.fromEntries(expected.map((id) => [id, 'PRESENT'])))
      // 5.4: whoever has a status is on the list, once, whatever was saved after it
      const rows = await list(l.id)
      expect(rows.map((row) => row.studentId).sort()).toEqual(expected)
      expect(rows.every((row) => row.status === 'PRESENT')).toBe(true)
      expect(rows.find((row) => row.studentId === s)?.listed).toBe(notInList === 0 ? staysOnList : undefined)
      first += 1 - notInList
      await done(l)
      // The next round has a list without this student
      if (staysOnList) {
        const { id } = await db.classMembership.findFirstOrThrow({ where: { studentId: s, endedOn: null } })
        expect(codes(await leave({ membershipId: id, offeringId }))).toBe('saved')
      }
    }
    console.log(`the status was saved in ${first} of ${ROUNDS} rounds`)
  }, 90_000)
})

describe('the end of an hour', () => {
  it('saves 60 lectures of 20 students at once, while admin adds 190 lectures', async () => {
    const all = []
    for (let i = 0; i < 60; i++) {
      const teacher: Recorder = { id: await user('TEACHER'), role: 'TEACHER' }
      const { ids, next } = await room(20, teacher)
      all.push({ teacher, ids, l: await next() })
    }
    const { offeringId } = await room(1)
    const days = Array.from({ length: 95 }, (_, i) => new Date(Date.UTC(2030, 9, 6 + i)).toISOString().slice(0, 10))
    const lectures = days.flatMap((day) => [{ day, start: '08:00', end: '09:00' }, { day, start: '12:00', end: '13:00' }])

    const from = performance.now()
    const [adding, ...saving] = await Promise.all([
      createLectures(at(admin, DAY), { offeringId, lectures, confirmed: [] }),
      ...all.map(({ l, teacher, ids }) => save(l, teacher, ids.map((id, i) => mark(id, i % 9 ? 'PRESENT' : 'ABSENT')))),
    ])
    console.log(`all in ${Math.round(performance.now() - from)} ms`)
    expect(codes(adding)).toBe('saved')
    expect(tally(saving)).toEqual({ saved: 60 })
    expect(await db.attendance.count({ where: { lectureId: { in: all.map(({ l }) => l.id) } } })).toBe(60 * 20)
  }, 60_000)

  it('had no deadlock in all these rounds', async () => {
    // The statistics can come a moment later
    await new Promise((resolve) => setTimeout(resolve, 1100))
    const [{ deadlocks }] = await db.$queryRaw<{ deadlocks: number }[]>`
      SELECT deadlocks::int FROM pg_stat_database WHERE datname = current_database()`
    expect(deadlocks).toBe(0)
  })
})

it('a teacher records nothing when the assignment ends while the request waits for the lecture', async () => {
  const { offeringId, ids, next } = await room(1, t1)
  const l = await next()
  const { id: assignmentId } = await db.teacherAssignment.findFirstOrThrow({ where: { offeringId } })
  const answer = await duringTheWait(
    (tx) => tx.$queryRaw`SELECT 1 FROM lectures WHERE id = ${l.id}::uuid FOR UPDATE`,
    () => save(l, t1, [mark(ids[0], 'PRESENT')]),
    () => endAssignment(at(admin, DAY), { assignmentId })
  )
  expect(codes(answer)).toBe('auth.actionForbidden')
  expect(await stored(l)).toEqual({})
})
