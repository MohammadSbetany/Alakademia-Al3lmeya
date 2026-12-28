import { beforeAll, describe, expect, it } from 'vitest'
import type { ChangeContext } from '@/lib/academics'
import { db } from '@/lib/db'
import { changeSemesterRecitation, recordRecitations, setRequiredHizb } from '@/lib/grades/recitations'
import { saveAttendance } from '@/lib/lectures'
import { klass, member, saved, user, year, type TestClass } from '../academics/world'
import { lecture, mark, teach } from '../lectures/world'
import { duringTheWait } from '../setup/locks'

// Two people change the same thing. The second waits for the lock of the first, so its time must be the later one:
// the histories are sorted by this time, and the last line is what counts now

const DAY = '2030-10-05'
const EARLY = new Date(`${DAY}T09:00:00Z`)
const LATE = new Date(`${DAY}T09:00:08Z`)

let c: TestClass
let teacher: string
let admin: string
let student: string
beforeAll(async () => {
  c = await klass(await year(2030), 1, ['waits@1'])
  ;[teacher, admin, student] = [await user('TEACHER'), await user('ADMIN'), await user('STUDENT')]
  await teach(c.all[0], teacher)
  await member(student, c, c.all, '2030-09-01')
})

let now = EARLY
const by = (id: string, role: 'ADMIN' | 'TEACHER'): ChangeContext => ({ actor: { id, role }, ipAddress: null, clock: () => now })

/** `run` starts at EARLY, waits for this row, and goes on at LATE */
async function late<T>(table: 'lectures' | 'semester_recitations' | 'required_hizb', run: () => Promise<T>) {
  now = EARLY
  return duringTheWait(
    (tx) => table === 'lectures' ? tx.$queryRaw`SELECT 1 FROM lectures FOR UPDATE`
      : table === 'required_hizb' ? tx.$queryRaw`SELECT 1 FROM required_hizb FOR UPDATE`
        : tx.$queryRaw`SELECT 1 FROM semester_recitations FOR UPDATE`,
    run, async () => { now = LATE }
  )
}

describe('a change that waited gets the time after the wait', () => {
  it('attendance, and the time of the request still decides about "too late"', async () => {
    const { id, day, start, end } = await lecture(c.all[0], `${DAY} 10:00-11:00`)
    const input = { lecture: { id, day, start, end }, choices: [mark(student, 'PRESENT')], confirmed: [] }
    expect(await late('lectures', () => saveAttendance(by(teacher, 'TEACHER'), EARLY, input))).toMatchObject({ success: true })
    expect((await db.attendanceValue.findFirstOrThrow({ where: { lectureId: id } })).savedAt).toEqual(LATE)
  })

  it('the required hizb and a changed recitation', async () => {
    const period = { studyYear: 1, semester: 'FIRST' } as const
    now = EARLY
    await saved(setRequiredHizb(by(admin, 'ADMIN'), { ...period, seen: [], numbers: [1] }))
    await saved(late('required_hizb', () => setRequiredHizb(by(admin, 'ADMIN'), { ...period, seen: [1], numbers: [2] })))
    expect((await db.requiredHizb.findFirstOrThrow({ where: period })).updatedAt).toEqual(LATE)

    await saved(recordRecitations(by(admin, 'ADMIN'), {
      classId: c.id, semester: 'FIRST', recitedOn: DAY, hizb: [2], results: [{ studentId: student, result: 'PASSED' }],
    }))
    const { id } = await db.semesterRecitation.findFirstOrThrow({ where: { studentId: student } })
    const seen = { result: 'PASSED', recitedOn: DAY } as const
    await saved(late('semester_recitations', () =>
      changeSemesterRecitation(by(admin, 'ADMIN'), { id, seen, result: 'NOT_PASSED', recitedOn: DAY })))
    expect((await db.semesterRecitationChange.findFirstOrThrow({ where: { recitationId: id } })).createdAt).toEqual(LATE)
  })
})
