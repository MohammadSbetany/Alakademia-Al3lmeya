import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { klass, member, user, year, type TestClass } from '../academics/world'
import { ownerDb } from '../setup/owner-db'
import { testDatabase } from '../setup/test-db'

const DAY = new Date('2030-10-05')
const now = new Date()
/** Prisma writes a TIME column from the UTC time of a Date */
const time = (text: string) => new Date(`1970-01-01T${text}:00Z`)

let student: string
let teacher: string
let c: TestClass
let through: { enrollmentId: string; membershipId: string }
let lectureId: string

type LectureData = Partial<Prisma.LectureUncheckedCreateInput>
const newLecture = (startTime: string, endTime: string, data: LectureData = {}) =>
  db.lecture.create({
    data: {
      offeringId: c.o['فقه@1'], day: DAY, startTime: time(startTime), endTime: time(endTime), createdAt: now, ...data,
    },
  })
const newAttendance = (data: Partial<Prisma.AttendanceUncheckedCreateInput> = {}) =>
  db.attendance.create({
    data: { lectureId, studentId: student, ...through, status: 'PRESENT', createdAt: now, updatedAt: now, ...data },
  })

// One row in each of the three tables
beforeAll(async () => {
  ;[student, teacher] = [await user('STUDENT'), await user('TEACHER')]
  c = await klass(await year(2030), 1, ['فقه@1', 'نحو@1'])
  const { id, enrollments } = await member(student, c, c.all, '2030-09-01')
  through = { membershipId: id, enrollmentId: enrollments[c.o['فقه@1']] }
  lectureId = (await newLecture('08:00', '09:00')).id
  await newAttendance()
  await db.attendanceValue.create({
    data: { lectureId, studentId: student, status: 'PRESENT', savedById: teacher, savedAt: now },
  })
})

it('agrees with schema.prisma, so a later migration does not remove the rules', () => {
  const output = execFileSync(
    process.execPath,
    [
      'node_modules/prisma/build/index.js',
      ...['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma'],
      '--exit-code', // Fails when there is a difference
    ],
    {
      cwd: fileURLToPath(new URL('../../..', import.meta.url)),
      env: { ...process.env, DATABASE_URL: testDatabase().url, CHECKPOINT_DISABLE: '1' },
      encoding: 'utf8',
      stdio: 'pipe',
    }
  )
  expect(output).toContain('No difference detected')
})

describe('the times of a lecture', () => {
  it('are stored as the clock shows them', async () => {
    const { id } = await newLecture('10:00', '11:30')
    const [row] = await db.$queryRaw<unknown[]>`
      SELECT day::text, start_time::text, end_time::text FROM lectures WHERE id = ${id}::uuid`
    expect(row).toEqual({ day: '2030-10-05', start_time: '10:00:00', end_time: '11:30:00' })
  })

  it.each([
    ['ends when it starts', '12:00', '12:00'],
    ['ends before it starts', '12:00', '11:59'],
  ])('are refused when it %s', async (_case, start, end) => {
    await expect(newLecture(start, end)).rejects.toThrow('lectures_times')
  })

  it('are refused when a change makes them wrong', async () => {
    const change = db.lecture.update({ where: { id: lectureId }, data: { endTime: time('07:59') } })
    await expect(change).rejects.toThrow('lectures_times')
  })

  it('are refused for 24:00, which PostgreSQL knows, and accepted for 23:59', async () => {
    await expect(db.$executeRaw`
      INSERT INTO lectures (id, offering_id, day, start_time, end_time, created_at, updated_at)
      VALUES (gen_random_uuid(), ${c.all[0]}::uuid, '2030-10-05', '22:00', '24:00', now(), now())`
    ).rejects.toThrow('lectures_times')
    await newLecture('22:00', '23:59')
  })
})

describe('two scheduled lectures of one offering with the same day and start', () => {
  it('are refused, also when a change or a restored lecture makes them equal', async () => {
    const [first, second] = [await newLecture('13:00', '14:00'), await newLecture('14:00', '15:00')]
    await expect(newLecture('13:00', '13:30')).rejects.toMatchObject({ code: 'P2002' })
    const move = db.lecture.update({ where: { id: second.id }, data: { startTime: time('13:00') } })
    await expect(move).rejects.toMatchObject({ code: 'P2002' })

    const setStatus = (id: string, status: 'SCHEDULED' | 'CANCELLED') =>
      db.lecture.update({ where: { id }, data: { status } })
    await setStatus(first.id, 'CANCELLED')
    await newLecture('13:00', '13:30')
    await expect(setStatus(first.id, 'SCHEDULED')).rejects.toMatchObject({ code: 'P2002' })
  })

  it('are allowed when only one of them is scheduled, on another day, and for another offering', async () => {
    for (const status of ['CANCELLED', 'CANCELLED', 'MISTAKE', 'MISTAKE', 'SCHEDULED'] as const) {
      await newLecture('16:00', '17:00', { status })
    }
    await newLecture('16:00', '17:00', { day: new Date('2030-10-06') })
    await newLecture('16:00', '17:00', { offeringId: c.o['نحو@1'] })
  })

  it('are saved once when parallel inserts forget the lock', async () => {
    const results = await Promise.allSettled([1, 2, 3, 4].map(() => newLecture('18:00', '19:00')))
    const refused = results.filter((result) => result.status === 'rejected')
    expect(refused.map(({ reason }) => reason.code)).toEqual(['P2002', 'P2002', 'P2002'])
  })
})

describe('the attendance of a student', () => {
  it('has one row for each lecture, also with parallel requests, and can go back to "not recorded"', async () => {
    await expect(newAttendance({ status: 'ABSENT' })).rejects.toMatchObject({ code: 'P2002' })
    const other = await newLecture('20:00', '21:00')
    const results = await Promise.allSettled([1, 2, 3].map(() => newAttendance({ lectureId: other.id })))
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    const where = { lectureId_studentId: { lectureId: other.id, studentId: student } }
    expect(await db.attendance.update({ where, data: { status: null } })).toMatchObject({ status: null })
  })

  it('cannot use the membership of another student', async () => {
    const studentId = await user('STUDENT')
    await expect(newAttendance({ studentId })).rejects.toMatchObject({ code: 'P2003' })
  })
})

describe('history', () => {
  const REFUSED = 'History cannot be deleted or rewritten'

  // Written out, because raw SQL may never contain a variable name
  it.each([
    {
      table: 'lectures',
      count: () => db.lecture.count(),
      remove: () => ownerDb.lecture.deleteMany(),
      truncate: () => ownerDb.$executeRaw`TRUNCATE lectures CASCADE`,
    },
    {
      table: 'attendance',
      count: () => db.attendance.count(),
      remove: () => ownerDb.attendance.deleteMany(),
      truncate: () => ownerDb.$executeRaw`TRUNCATE attendance CASCADE`,
    },
    {
      table: 'attendance_values',
      count: () => db.attendanceValue.count(),
      remove: () => ownerDb.attendanceValue.deleteMany(),
      truncate: () => ownerDb.$executeRaw`TRUNCATE attendance_values CASCADE`,
    },
  ])('refuses DELETE and TRUNCATE on $table', async ({ count, remove, truncate }) => {
    const before = await count()
    expect(before).toBeGreaterThan(0)
    await expect(remove()).rejects.toThrow(`${REFUSED}: DELETE on`)
    await expect(truncate()).rejects.toThrow(`${REFUSED}: TRUNCATE on`)
    expect(await count()).toBe(before)
  })

  it('refuses UPDATE on attendance_values', async () => {
    const update = ownerDb.attendanceValue.updateMany({ data: { status: null } })
    await expect(update).rejects.toThrow(`${REFUSED}: UPDATE on attendance_values`)
  })
})
