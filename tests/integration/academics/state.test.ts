import { PrismaPg } from '@prisma/adapter-pg'
import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient, type RecitationResult } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { loadClasses, loadStudents } from '@/lib/db/queries/academic-state'
import { klass, user, year, type TestClass } from './world'

const day = (text: string) => new Date(`${text}T00:00:00Z`)
const moment = (text: string) => new Date(`${text}T09:00:00Z`)
const load = async (id: string) => (await loadStudents(db, [id])).get(id)!

let yearId: string
let admin: string

beforeAll(async () => {
  yearId = await year(2030)
  admin = await user('ADMIN')
})

const newAction = async (studentId: string, createdAt: Date) =>
  (await db.studentAction.create({ data: { studentId, createdAt } })).id

describe('loadClasses', () => {
  it('gives the class with its year and its subjects, also a removed one', async () => {
    const c = await klass(yearId, 2, ['فقه@1', 'نحو@2'])
    const removedAt = moment('2030-10-01')
    await db.classSubject.updateMany({ where: { offeringId: c.o['نحو@2'] }, data: { removedAt } })
    const state = (await loadClasses(db, [c.id, randomUUID()])).get(c.id)!
    const academicYear = {
      id: yearId,
      startDate: '2030-09-01',
      semesterEnd: { FIRST: '2031-01-15', SECOND: '2031-06-30' },
    }
    const link = (id: string, subject: string, semester: string) => ({
      offering: { id, subjectId: expect.any(String), subject, semester, year: academicYear },
      addedAt: expect.any(Date),
    })
    expect(state).toEqual({
      id: c.id,
      name: c.name,
      studyYear: 2,
      year: academicYear,
      links: [
        { ...link(c.o['فقه@1'], 'فقه', 'FIRST'), removedAt: null },
        { ...link(c.o['نحو@2'], 'نحو', 'SECOND'), removedAt },
      ],
    })
  })

  it('leaves out an ID that does not exist', async () => {
    expect((await loadClasses(db, [randomUUID()])).size).toBe(0)
    expect((await loadClasses(db, [])).size).toBe(0)
  })
})

describe('loadStudents', () => {
  it('gives every field: several classes, a result, a mistake and a moved enrollment', async () => {
    const student = await user('STUDENT')
    const [a, b, c] = [
      await klass(yearId, 1, ['فقه@1', 'نحو@2']),
      await klass(yearId, 1, ['سيرة@1']),
      await klass(yearId, 3, ['حديث@1']),
    ]
    const start = await newAction(student, moment('2030-09-05'))
    const move = await newAction(student, moment('2030-10-02'))
    const late = await newAction(student, moment('2030-12-20'))
    const base = { studentId: student, startActionId: start, startedOn: day('2030-09-05') }

    const left = await db.classMembership.create({
      data: {
        ...base, classId: a.id, kind: 'MAIN', openedAt: moment('2030-09-05'), createdAt: moment('2030-09-05'),
        endedOn: day('2030-10-01'), endKind: 'TRANSFERRED', endActionId: move,
      },
    })
    const passed = await db.classMembership.create({
      data: {
        ...base, classId: b.id, kind: 'MAIN', startedOn: day('2030-10-01'), openedAt: moment('2030-10-02'),
        createdAt: moment('2030-10-02'), result: 'PASSED', resultAt: moment('2030-12-20'), resultActionId: late,
      },
    })
    const mistake = await db.classMembership.create({
      data: {
        ...base, classId: c.id, kind: 'SUBJECT_ONLY', openedAt: moment('2030-10-03'), createdAt: moment('2030-10-03'),
        mistakeActionId: late,
      },
    })
    const enrolled = { ...base, countedStudyYear: 1, countedYearSource: 'CLASS' as const }
    // Started with class A, and continues with class B
    const moved = await db.enrollment.create({
      data: { ...enrolled, membershipId: passed.id, offeringId: a.o['فقه@1'], createdAt: moment('2030-09-05') },
    })
    await db.enrollmentMove.create({
      data: {
        enrollmentId: moved.id, fromMembershipId: left.id, toMembershipId: passed.id,
        movedOn: day('2030-10-01'), actionId: move,
      },
    })
    // Recorded on December 20 for November 30
    const ended = await db.enrollment.create({
      data: {
        ...enrolled, membershipId: mistake.id, offeringId: c.o['حديث@1'], createdAt: moment('2030-10-03'),
        countedStudyYear: 3, countedYearSource: 'ADMIN',
        endedOn: day('2030-11-30'), endKind: 'MISTAKE', endActionId: late,
      },
    })

    const state = await load(student)
    const nothing = { endedOn: null, endKind: null, endActionId: null, result: null, resultAt: null, mistakeActionId: null }
    expect(state).toEqual({
      id: student,
      name: expect.stringMatching(/^STUDENT \d+$/),
      role: 'STUDENT',
      active: true,
      year3Passed: false,
      memberships: [
        {
          ...nothing, id: left.id, kind: 'MAIN', class: expect.objectContaining({ id: a.id, studyYear: 1 }),
          startedOn: '2030-09-05', openedAt: moment('2030-09-05'), createdAt: moment('2030-09-05'),
          endedOn: '2030-10-01', endKind: 'TRANSFERRED', endActionId: move,
        },
        {
          ...nothing, id: passed.id, kind: 'MAIN', class: expect.objectContaining({ id: b.id, name: b.name }),
          startedOn: '2030-10-01', openedAt: moment('2030-10-02'), createdAt: moment('2030-10-02'),
          result: 'PASSED', resultAt: moment('2030-12-20'),
        },
        {
          ...nothing, id: mistake.id, kind: 'SUBJECT_ONLY', class: expect.objectContaining({ id: c.id, studyYear: 3 }),
          startedOn: '2030-09-05', openedAt: moment('2030-10-03'), createdAt: moment('2030-10-03'),
          mistakeActionId: late,
        },
      ],
      enrollments: [
        {
          id: moved.id, membershipId: passed.id,
          offering: expect.objectContaining({ id: a.o['فقه@1'], subject: 'فقه', semester: 'FIRST' }),
          countedStudyYear: 1, countedYearSource: 'CLASS', startedOn: '2030-09-05', startActionId: start,
          endedOn: null, endedAt: null, endActionId: null, transferredFromId: null,
        },
        {
          id: ended.id, membershipId: mistake.id,
          offering: expect.objectContaining({ id: c.o['حديث@1'], subject: 'حديث' }),
          countedStudyYear: 3, countedYearSource: 'ADMIN', startedOn: '2030-09-05', startActionId: start,
          endedOn: '2030-11-30', endedAt: moment('2030-12-20'), endActionId: late, transferredFromId: null,
        },
      ],
    })
  })

  it('has no phone number, ID number or reason', async () => {
    const student = await user('STUDENT')
    await db.studentAction.create({ data: { studentId: student, reason: 'private', createdAt: new Date() } })
    expect(Object.keys(await load(student)).sort()).toEqual(
      ['active', 'enrollments', 'id', 'memberships', 'name', 'role', 'year3Passed']
    )
    expect(JSON.stringify(await load(student))).not.toMatch(/0599|world-|private/)
  })

  it('gives the role and a deactivated account, and leaves out an ID that does not exist', async () => {
    const teacher = await user('TEACHER')
    await db.user.update({ where: { id: teacher }, data: { deactivatedAt: new Date() } })
    const states = await loadStudents(db, [teacher, randomUUID()])
    expect([...states.keys()]).toEqual([teacher])
    expect(states.get(teacher)).toMatchObject({ role: 'TEACHER', active: false, memberships: [], enrollments: [] })
  })
})

describe('the year 3 recitation in use', () => {
  type Entry = [result: RecitationResult, recitedOn: string, enteredOn: string, cancelled?: 'cancelled']
  const cases: [string, Entry[], boolean][] = [
    ['no entry', [], false],
    ['passed', [['PASSED', '2030-05-01', '2030-05-01']], true],
    ['passed after not passed', [['NOT_PASSED', '2030-05-01', '2030-05-01'], ['PASSED', '2030-06-01', '2030-06-01']], true],
    ['the latest session, not the last one entered', [['NOT_PASSED', '2030-06-01', '2030-06-01'], ['PASSED', '2030-05-01', '2030-07-01']], false],
    ['on the same day the one entered last', [['PASSED', '2030-05-01', '2030-05-02'], ['NOT_PASSED', '2030-05-01', '2030-05-03']], false],
    ['not a cancelled one', [['PASSED', '2030-05-01', '2030-05-01'], ['NOT_PASSED', '2030-06-01', '2030-06-01', 'cancelled']], true],
    ['only a cancelled one', [['PASSED', '2030-05-01', '2030-05-01', 'cancelled']], false],
  ]

  it.each(cases)('%s', async (_case, entries, passed) => {
    const [student, other] = [await user('STUDENT'), await user('STUDENT')]
    const add = (studentId: string, [result, recitedOn, enteredOn, cancelled]: Entry) =>
      db.year3Recitation.create({
        data: {
          id: randomUUID(), studentId, result, recitedOn: day(recitedOn), recordedById: admin,
          createdAt: moment(enteredOn), cancelledAt: cancelled ? new Date() : null,
        },
      })
    for (const entry of entries) await add(student, entry)
    await add(other, [passed ? 'NOT_PASSED' : 'PASSED', '2030-08-01', '2030-08-01'])
    const states = await loadStudents(db, [student, other])
    expect([states.get(student)!.year3Passed, states.get(other)!.year3Passed]).toEqual([passed, !passed])
  })
})

describe('the number of queries', () => {
  async function enroll(c: TestClass): Promise<string> {
    const studentId = await user('STUDENT')
    const startActionId = await newAction(studentId, new Date())
    const base = { studentId, startActionId, startedOn: day('2030-09-05') }
    const membership = await db.classMembership.create({
      data: { ...base, classId: c.id, kind: 'MAIN', openedAt: new Date() },
    })
    await db.enrollment.createMany({
      data: c.all.map((offeringId) => ({
        ...base, membershipId: membership.id, offeringId, countedStudyYear: 1, countedYearSource: 'CLASS' as const,
      })),
    })
    return studentId
  }

  it('is the same for 1 and for 100 students', async () => {
    const classes = [await klass(yearId, 1, ['فقه@1', 'نحو@2']), await klass(yearId, 1, ['سيرة@1', 'حديث@2'])]
    const ids: string[] = []
    for (let i = 0; i < 100; i++) ids.push(await enroll(classes[i % 2]))

    const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL, options: '-c TimeZone=UTC' })
    const client = new PrismaClient({ adapter, log: [{ emit: 'event', level: 'query' }] })
    let queries = 0
    client.$on('query', () => void (queries += 1))
    try {
      const one = await loadStudents(client, ids.slice(0, 1))
      const forOne = queries
      queries = 0
      const all = await loadStudents(client, ids)
      expect(one.size).toBe(1)
      expect(all.size).toBe(100)
      for (const state of all.values()) expect(state.enrollments).toHaveLength(2)
      expect(forOne).toBeGreaterThan(4)
      expect(queries).toBe(forOne)
    } finally {
      await client.$disconnect()
    }
  })
})
