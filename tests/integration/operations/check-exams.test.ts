import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { readExamsNow } from '@/lib/db/queries/operations'
import { checkExams } from '@/lib/operations/check-exams'
import { at, submitted } from '../exam-taking/world'
import { newAttempt, newExam, newMakeup, publish, school, type School } from '../exams/world'
import { runScript } from '../setup/run-script'

let s: School
beforeEach(async () => {
  // The exams of the test before do not count any more
  await db.exam.updateMany({ where: { publishedAt: { not: null } }, data: { cancelledAt: at('00:00') } })
  s = await school(2)
})

/** How many: running attempts, official exams that start soon, open exams */
const counts = async (time: string) => {
  const now = at(time)
  const { running, starting, open } = await readExamsNow(db, now, new Date(now.getTime() + 3_600_000))
  return [running, starting, open]
}

describe('the exams of this moment (8.3)', () => {
  it('has nothing without exams, with a draft, and long before or after an exam', async () => {
    expect(await counts('09:00')).toEqual([0, 0, 0])
    await publish(s.midterm) // 09:00 to 12:00
    await publish(s.final, { publishedAt: null })
    expect(await counts('07:59')).toEqual([0, 0, 0])
    expect(await counts('12:00')).toEqual([0, 0, 0])
    expect(await checkExams(at('07:59'))).toEqual({ problems: [], warnings: [] })
  })

  it('sees an official exam from 60 minutes before its start', async () => {
    await publish(s.midterm)
    expect([await counts('07:59'), await counts('08:00'), await counts('08:01'), await counts('08:59')])
      .toEqual([[0, 0, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0]])
    // Hebron has another time than UTC
    expect(await checkExams(at('08:01'))).toEqual({
      problems: ['Official exams that start within 60 minutes: 1. The first one starts on 10 Nov 2026, 11:00.'], warnings: [],
    })
    await publish(await newExam(s.offeringId, { type: 'ADDITIONAL' }), { startsAt: at('08:30') })
    await publish(s.final)
    expect(await counts('08:01')).toEqual([0, 3, 0])
  })

  it('only warns about an open exam without an attempt, also a demo exam', async () => {
    await publish(s.midterm)
    await publish(await newExam(s.offeringId), { endsAt: at('13:00') })
    expect(await counts('08:30')).toEqual([0, 1, 0]) // The start of a demo exam disturbs nobody
    expect(await counts('09:00')).toEqual([0, 0, 2])
    expect(await checkExams(at('11:59'))).toEqual({
      problems: [], warnings: ['Exams that a student can start at any moment: 2. The last one closes on 10 Nov 2026, 15:00.'],
    })
  })

  it('counts an attempt until it is submitted or its time is over', async () => {
    await publish(s.midterm)
    const [a, b] = s.students
    const first = await newAttempt(s.midterm, a) // 09:00 to 10:00
    await newAttempt(s.midterm, b, { startedAt: at('09:30'), endsAt: at('10:30'), endsSetAt: at('09:30') })
    expect(await counts('09:40')).toEqual([2, 0, 1])
    expect((await checkExams(at('09:40'))).problems)
      .toEqual(['Students in a running exam: 2. The last one ends at the latest on 10 Nov 2026, 12:30.'])
    await submitted(first, at('09:45'))
    expect(await counts('09:46')).toEqual([1, 0, 1])
    expect(await counts('10:30')).toEqual([0, 0, 1])
  })

  it('counts an attempt of a demo exam', async () => {
    const demo = await newExam(s.offeringId)
    await publish(demo)
    await newAttempt(demo, s.students[0])
    expect(await counts('09:30')).toEqual([1, 0, 1])
  })

  it('does not count a cancelled exam, with its attempts and makeup exams', async () => {
    await publish(s.midterm)
    await newAttempt(s.midterm, s.students[0])
    await newMakeup(s, s.students[1], at('14:00'), at('15:00'))
    await db.exam.update({ where: { id: s.midterm }, data: { cancelledAt: at('09:10') } })
    expect([await counts('08:30'), await counts('09:30'), await counts('13:30'), await counts('14:30')])
      .toEqual([[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]])
  })

  it('counts a makeup exam like an exam, but not a withdrawn one', async () => {
    await publish(s.midterm)
    const makeupId = await newMakeup(s, s.students[0], at('14:00'), at('16:00'))
    await newMakeup(s, s.students[1], at('14:00'), at('16:00'), { withdrawnAt: at('12:30') })
    expect([await counts('12:59'), await counts('13:00'), await counts('14:10'), await counts('16:00')])
      .toEqual([[0, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]])
    await newAttempt(s.midterm, s.students[0], { makeupId, startedAt: at('14:05'), endsAt: at('15:05'), endsSetAt: at('14:05') })
    expect(await counts('14:10')).toEqual([1, 0, 1])
  })
})

describe('npm run check:exams', () => {
  const minutes = (count: number) => new Date(Date.now() + count * 60_000)

  it('ends with 0 when nothing disturbs, with a note for an open exam, and with 1 when it must wait', async () => {
    expect(await runScript('check:exams')).toEqual({
      status: 0, stdout: 'Nobody is in an exam, and none starts soon. You can start the new version.\n', stderr: '',
    })
    await publish(s.midterm, { startsAt: minutes(-30), endsAt: minutes(300) })
    const open = await runScript('check:exams')
    expect(open).toMatchObject({ status: 0, stderr: '' })
    expect(open.stdout).toMatch(/^NOTE  Exams that a student can start at any moment: 1\..*\nNobody is in an exam\. You can start/)

    await publish(s.final, { startsAt: minutes(61.5), endsAt: minutes(300) })
    expect((await runScript('check:exams')).status).toBe(0)
    await publish(s.final, { startsAt: minutes(59), endsAt: minutes(300) })
    await newAttempt(s.midterm, s.students[0], { startedAt: minutes(-5), endsAt: minutes(55), endsSetAt: minutes(-5) })
    const wait = await runScript('check:exams')
    expect(wait).toMatchObject({ status: 1, stderr: 'Do not stop the site now.\n' })
    expect(wait.stdout).toMatch(/^WAIT  Students in a running exam: 1\..*\nWAIT  Official exams that start within 60 minutes: 1\..*\nNOTE  .*\n$/)
  })

  it('ends with 1 and only a code when the database does not answer', async () => {
    const result = await runScript('check:exams', { env: { DATABASE_URL: 'postgresql://someone:the-password@127.0.0.1:1/site' } })
    expect(result).toMatchObject({ status: 1, stdout: '' })
    expect(result.stderr).toMatch(/^Failed: \w+\. Check that the database is running and migrated\.\n$/)
  })

  it('names the code of PostgreSQL, so a wrong address can be told from a database that is off', async () => {
    const url = new URL(process.env.DATABASE_URL!)
    url.pathname = '/alakademia_test_no_such_database'
    const result = await runScript('check:exams', { env: { DATABASE_URL: url.href } })
    // 3D000: this database does not exist. Before, every reason was P2010
    expect(result).toEqual({ status: 1, stdout: '', stderr: 'Failed: 3D000. Check that the database is running and migrated.\n' })
  })

  it('refuses an argument', async () => {
    expect(await runScript('check:exams', { args: ['now'] })).toMatchObject({ status: 1, stdout: '' })
  })
})
