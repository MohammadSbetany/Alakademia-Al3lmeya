import '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import { cancelExamAction, restoreExamAction } from '@/app/actions/exams'
import { db } from '@/lib/db'
import { resultsVisible } from '@/lib/db/queries/exam-release'
import { cancelExam, createExam, publishExam, restoreExam, unpublishExam, updateExam } from '@/lib/exams'
import { confirm, entriesOf, failsWithItsAuditEntry, saved, unchanged } from '../academics/world'
import { itIsAnExamAction } from './action-checks'
import { as, newExam, NOVEMBER, publish, published, result, school, starts, T, type School } from './world'

const NOW = T('11-01T08:00')
const DURING = T('11-10T10:00')
const admin = (s: School, now = NOW) => as(s.admin, 'ADMIN', now)
const teacher = (s: School, now = NOW) => as(s.teacher, 'TEACHER', now)
const row = (id: string) => db.exam.findUniqueOrThrow({ where: { id } })
const cancelled = (id: string) => db.exam.update({ where: { id }, data: { cancelledAt: NOW } })

describe('cancelExam (10.8)', () => {
  it('cancels, with one entry for two requests', async () => {
    const s = await school()
    await published(s, 1)
    const cancel = () => cancelExam(admin(s), { examId: s.midterm, confirmed: [] })
    const { data, entries } = await entriesOf(() => Promise.all([cancel(), cancel()]))
    expect(data.map(result).sort()).toEqual(['academics.staleData', 'saved'])
    expect(await row(s.midterm)).toMatchObject({ cancelledAt: NOW, publishedAt: NOW })
    expect(entries).toEqual([{ userId: s.admin, action: 'exam_cancelled', details: { examId: s.midterm, offeringId: s.offeringId } }])
    await failsWithItsAuditEntry(admin(s), (ctx) => cancelExam(ctx, { examId: s.final, confirmed: [] }))
  })

  it('W31 after the first start', async () => {
    const s = await school()
    await published(s, 1)
    await starts(s.midterm, s.students[0])
    const { entries } = await entriesOf(() => confirm('W31', (confirmed) => cancelExam(admin(s, DURING), { examId: s.midterm, confirmed })))
    expect(entries).toMatchObject([{ action: 'exam_cancelled', details: { warnings: [{ code: 'W31', params: {} }] } }])
  })

  it('a teacher cancels only a demo exam, before the first start', async () => {
    const s = await school()
    const [demo, started] = [await newExam(s.offeringId), await newExam(s.offeringId)]
    const extra = await newExam(s.offeringId, { type: 'ADDITIONAL', percentage: 10 })
    for (const examId of [s.midterm, s.final, extra]) {
      expect(result(await unchanged(() => cancelExam(teacher(s), { examId, confirmed: [] })))).toBe('auth.actionForbidden')
    }
    expect(result(await cancelExam(teacher(s), { examId: demo, confirmed: [] }))).toBe('saved')
    await publish(started)
    await starts(started, s.students[0])
    const warned = await unchanged(() => cancelExam(teacher(s, DURING), { examId: started, confirmed: [] }))
    expect(result(warned)).toBe('W31 admin only')
    const confirmed = 'warnings' in warned ? warned.warnings.map((g) => g.fingerprint) : []
    expect(result(await unchanged(() => cancelExam(teacher(s, DURING), { examId: started, confirmed })))).toBe('W31 admin only')
  })
})

describe('restoreExam (10.10)', () => {
  it('gives a draft when nobody had started it', async () => {
    const s = await school()
    await published(s, 1)
    await cancelled(s.midterm)
    const restore = () => restoreExam(admin(s, DURING), { examId: s.midterm, confirmed: [] })
    const { data, entries } = await entriesOf(() => Promise.all([restore(), restore()]))
    expect(data.map(result).sort()).toEqual(['academics.staleData', 'saved'])
    expect(await row(s.midterm)).toMatchObject({ cancelledAt: null, publishedAt: null, ...NOVEMBER })
    const details = { examId: s.midterm, offeringId: s.offeringId, published: false }
    expect(entries).toEqual([{ userId: s.admin, action: 'exam_restored', details }])
    await cancelled(s.final)
    await failsWithItsAuditEntry(admin(s), (ctx) => restoreExam(ctx, { examId: s.final, confirmed: [] }))
  })

  it('gives a published exam when somebody had started it, with the old release', async () => {
    const s = await school()
    await published(s, 1)
    await starts(s.midterm, s.students[0])
    const [during, after] = [DURING, T('11-15T09:00')]
    for (const [now, visible] of [[during, false], [after, true]] as const) {
      // After the release the students see a grade (grades 7.2)
      await confirm(visible ? 'W31 W49' : 'W31', (confirmed) => cancelExam(admin(s, now), { examId: s.midterm, confirmed }))
      expect(await resultsVisible(db, s.midterm, s.students[0], now)).toBe(false)
      const { entries } = await entriesOf(() => saved(restoreExam(admin(s, now), { examId: s.midterm, confirmed: [] })))
      expect(entries).toMatchObject([{ details: { published: true } }])
      expect((await row(s.midterm)).publishedAt).toEqual(now)
      expect(await resultsVisible(db, s.midterm, s.students[0], now)).toBe(visible)
    }
    expect((await row(s.midterm)).releasedAt).toEqual(T('11-11T12:00'))
  })

  it('refuses a name that another exam has now (7.5)', async () => {
    const s = await school()
    const id = await newExam(s.offeringId, { name: 'شهر أول', cancelledAt: NOW })
    await saved(createExam(teacher(s), { id: randomUUID(), offeringId: s.offeringId, name: 'شهر أول', type: 'DEMO', percentage: null, confirmed: [] }))
    expect(result(await unchanged(() => restoreExam(admin(s), { examId: id, confirmed: [] })))).toBe('exams.nameTaken')
  })

  it('only admin, and only a cancelled exam', async () => {
    const s = await school()
    const demo = await newExam(s.offeringId, { cancelledAt: NOW })
    expect(result(await unchanged(() => restoreExam(teacher(s), { examId: demo, confirmed: [] })))).toBe('auth.actionForbidden')
    expect(result(await unchanged(() => restoreExam(admin(s), { examId: s.midterm, confirmed: [] })))).toBe('academics.staleData')
  })
})

it('a cancelled exam takes no other change, whatever arrives at the same time (10.9)', async () => {
  const s = await school()
  await published(s, 1)
  const settings = { ...NOVEMBER, name: null, shuffleQuestions: false, shuffleOptions: false }
  const changes = () => [
    updateExam(admin(s), { examId: s.midterm, seen: settings, wanted: { ...settings, durationMinutes: 50 }, confirmed: [] }),
    unpublishExam(teacher(s), { examId: s.midterm, confirmed: [] }), publishExam(teacher(s), { examId: s.midterm }),
  ]
  await cancelled(s.midterm)
  expect((await unchanged(() => Promise.all(changes()))).map(result)).toEqual(Array(3).fill('academics.staleData'))
})

describe('cancelExamAction', () => {
  itIsAnExamAction(cancelExamAction, async (s) => ({ examId: await newExam(s.offeringId), confirmed: [] }), {
    target: 'examId', teacher: true, wrong: [{ confirmed: ['x'] }, { confirmed: undefined }],
  })
})
describe('restoreExamAction', () => {
  itIsAnExamAction(restoreExamAction, async (s) => ({ examId: await newExam(s.offeringId, { cancelledAt: NOW }), confirmed: [] }), {
    target: 'examId', teacher: false, wrong: [{ confirmed: ['x'] }, { confirmed: undefined }],
  })
})
