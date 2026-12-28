import './setup/next-mocks'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fromColumn, hebronDay } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { loadRecordable } from '@/lib/db/queries/attendance'
import { messages } from '@/lib/i18n'
import { fullMarksMessage } from '@/lib/ready-results/message'
import { whatsAppAddress } from '@/lib/share'
import { PHONE_STUDENTS } from '../../scripts/phone-test-data'
import { runScript } from './setup/run-script'

// The sample book goes into its own folder, not into .storage of the project
let folder: string
beforeAll(async () => void (folder = await mkdtemp(join(tmpdir(), 'seed-phone-'))))
afterAll(() => rm(folder, { recursive: true, force: true }))

const seed = (env: Record<string, string | undefined> = {}) =>
  runScript('seed:phone', { env: { STORAGE_LOCAL_DIR: folder, ...env } })
const counts = async () => ({
  users: await db.user.count(), classes: await db.class.count(), exams: await db.exam.count(),
  questions: await db.question.count(), lectures: await db.lecture.count(), attempts: await db.examAttempt.count(),
})

describe('the data for the phone tests', { timeout: 120_000 }, () => {
  it.each([
    'postgresql://user:secret-pass@db.example.com:5432/alakademia_dev',
    'postgresql://user:secret-pass@localhost:5432/alakademia',
  ])('refuses a database that is not a local test database (%#)', async (url) => {
    const result = await seed({ DATABASE_URL: url })
    expect(result).toMatchObject({ status: 1, stdout: '' })
    expect(result.stderr).toContain('Phone test data runs only on')
    expect(result.stderr).not.toContain('secret-pass')
    expect(await db.user.count()).toBe(0)
  })

  it('adds two students with two open demo exams and many full marks, once', async () => {
    const first = await seed()
    expect(first).toMatchObject({ status: 0, stderr: '' })
    expect(first.stdout).not.toContain('Left out')
    for (const { phoneNumber } of Object.values(PHONE_STUDENTS)) expect(first.stdout).toContain(phoneNumber)

    const demos = await db.exam.findMany({
      where: { type: 'DEMO', name: { startsWith: 'فحص الهاتف' } },
      select: { durationMinutes: true, publishedAt: true, endsAt: true, attempts: true },
      orderBy: { durationMinutes: 'asc' },
    })
    expect(demos.map((exam) => exam.durationMinutes)).toEqual([3, 30])
    for (const exam of demos) {
      expect(exam.publishedAt).not.toBeNull()
      expect(exam.endsAt!.getTime()).toBeGreaterThan(Date.now() + 13 * 24 * 3_600_000)
      expect(exam.attempts).toEqual([])
    }

    const winners = await db.user.findMany({ where: { fullName: { startsWith: 'طالب فحص الرسالة' } } })
    expect(winners).toHaveLength(28)
    // Too long for a link, also with nothing but the names
    expect(whatsAppAddress(winners.map((user) => user.fullName).join('\n'))).toBeNull()

    // The teacher can record it at once, for the whole class
    const lecture = await db.lecture.findFirstOrThrow({
      where: { offering: { subject: { name: 'فحص الهاتف (تجريبي)' } } },
    })
    expect(fromColumn(lecture.day)).toBe(hebronDay(new Date()))
    expect(await loadRecordable(db, lecture.id, false)).toHaveLength(30)

    // Its message has some names and still fits into a link
    const final = await db.exam.findFirstOrThrow({
      where: { type: 'FINAL', offering: { subject: { name: 'فحص الهاتف (تجريبي)' } } },
      select: { endsAt: true, attempts: { select: { endKind: true, student: { select: { fullName: true } } } } },
    })
    // The results come a day after the end
    expect(final.endsAt!.getTime()).toBeLessThan(Date.now() - 24 * 3_600_000)
    expect(final.attempts.map((attempt) => attempt.endKind)).toEqual(Array(5).fill('SUBMITTED'))
    const facts = {
      className: 'صف فحص الهاتف', subject: 'فحص الهاتف (تجريبي)', exam: messages.exams.type.FINAL,
      names: final.attempts.map(({ student }) => student.fullName),
    }
    expect(whatsAppAddress(fullMarksMessage(facts, messages.readyResults.message))).toContain('https://wa.me/')

    const before = await counts()
    expect(await seed()).toMatchObject({ status: 0, stderr: '' })
    expect(await counts()).toEqual(before)
  })
})
