import '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createExamAction, publishExamAction, unpublishExamAction, updateExamAction,
} from '@/app/actions/exams'
import type { ChangeContext } from '@/lib/academics'
import { db } from '@/lib/db'
import { examReleases } from '@/lib/db/queries/exam-release'
import { createExam, publishExam, unpublishExam, updateExam, type Settings } from '@/lib/exams'
import { confirm, entriesOf, failsWithItsAuditEntry, saved, unchanged } from '../academics/world'
import { duringTheWait } from '../setup/locks'
import { logIn } from '../setup/log-in'
import { itIsAnExamAction } from './action-checks'
import {
  as, newExam, newMakeup, newQuestion, NOVEMBER, publish, published, putIn, result, school, starts, T, type School,
} from './world'

const NOW = T('11-01T08:00')
const DURING = T('11-10T10:00')
const RELEASED = T('11-12T09:00')
const admin = (s: School, now = NOW) => as(s.admin, 'ADMIN', now)
const teacher = (s: School, now = NOW) => as(s.teacher, 'TEACHER', now)
const row = (id: string) => db.exam.findUniqueOrThrow({ where: { id } })
const isReleased = async (id: string, now: Date) => (await examReleases(db, [id], now)).get(id)!.released

const settings = async (id: string): Promise<Settings> => {
  const { name, startsAt, endsAt, durationMinutes, shuffleQuestions, shuffleOptions } = await row(id)
  return { name, startsAt, endsAt, durationMinutes, shuffleQuestions, shuffleOptions }
}
/** Like a page that was just opened */
const change = async (ctx: ChangeContext, examId: string, changes: Partial<Settings>, confirmed: string[] = []) => {
  const seen = await settings(examId)
  return updateExam(ctx, { examId, seen, wanted: { ...seen, ...changes }, confirmed })
}

describe('createExam', () => {
  const input = (s: School, extra: object = {}) =>
    ({ id: randomUUID(), offeringId: s.offeringId, name: 'اختبار الشهر الأول', type: 'ADDITIONAL' as const, percentage: '12.5', confirmed: [], ...extra })

  it('creates a draft with one entry, and only one when the request is sent twice', async () => {
    const s = await school()
    const one = input(s, { name: '  اختبار   الشهر الأول ' })
    const { data, entries } = await entriesOf(() => Promise.all([createExam(admin(s), one), createExam(admin(s), one), createExam(admin(s), one)]))
    expect(data.map(result)).toEqual(['saved', 'saved', 'saved'])
    expect(await row(one.id)).toMatchObject({
      type: 'ADDITIONAL', name: 'اختبار الشهر الأول', createdById: s.admin, createdAt: NOW, publishedAt: null, startsAt: null,
      shuffleQuestions: false, shuffleOptions: false,
    })
    const details = { examId: one.id, offeringId: s.offeringId, type: 'ADDITIONAL', percentage: '12.5' }
    expect(entries).toEqual([{ userId: s.admin, action: 'exam_created', details }])
    // The same form with other values is not the same request
    for (const other of [{ name: 'اسم آخر' }, { percentage: '13' }, { type: 'DEMO' as const }, { percentage: 'x' }]) {
      expect(result(await unchanged(() => createExam(admin(s), { ...one, ...other })))).toBe('academics.staleData')
    }
  })

  it('checks the name (7.5)', async () => {
    const s = await school()
    await saved(createExam(admin(s), input(s)))
    await newExam(s.offeringId, { name: 'ملغى', cancelledAt: NOW })
    const make = async (name: string, on = s) => {
      const outcome = await createExam(admin(on), input(on, { name }))
      return [result(outcome), !outcome.success && 'field' in outcome ? outcome.field : null]
    }
    for (const name of ['', '  ', '\u200f', '...']) expect(await make(name)).toEqual(['exams.nameRequired', 'name'])
    for (const name of ['اختبار الشهر  الأول', 'امتحان نصفي', 'امتحان نهائي ']) expect(await make(name)).toEqual(['exams.nameTaken', 'name'])
    expect(await make('ملغى')).toEqual(['saved', null])
    expect(await make('اختبار الشهر الأول', await school())).toEqual(['saved', null])
  })

  it('checks the percentage (7.2)', async () => {
    const s = await school()
    for (const percentage of [null, '', '0', '0.00', '100.01', '-5', '1.234', '1e1', 'x']) {
      expect(await unchanged(() => createExam(admin(s), input(s, { percentage })))).toEqual({ success: false, error: 'exams.percentageInvalid', field: 'percentage' })
    }
    for (const percentage of ['0.01', '100']) expect(result(await createExam(admin(s), input(s, { percentage, name: percentage })))).toBe('saved')
  })

  it('two people cannot take the same name at the same time', async () => {
    const s = await school()
    const all = [admin(s), teacher(s), admin(s), teacher(s)].map((ctx) => createExam(ctx, input(s, { type: 'DEMO' })))
    expect((await Promise.all(all)).map(result).sort()).toEqual(['exams.nameTaken', 'exams.nameTaken', 'exams.nameTaken', 'saved'])
  })

  it('a teacher creates only demo exams of the own offering, with 0% (7.3)', async () => {
    const [s, other] = [await school(), await school()]
    const demo = input(s, { type: 'DEMO', percentage: '50' })
    await saved(createExam(teacher(s), demo))
    expect((await row(demo.id)).percentage.toString()).toBe('0')
    for (const wrong of [input(s), input(other, { type: 'DEMO' }), { ...input(s, { type: 'DEMO' }), offeringId: randomUUID() }]) {
      expect(result(await unchanged(() => createExam(teacher(s), wrong)))).toBe('auth.actionForbidden')
    }
    expect(result(await createExam(admin(s), { ...input(s), offeringId: randomUUID() }))).toBe('academics.staleData')
  })

  it('refuses a teacher whose assignment ended while the request waited', async () => {
    const s = await school()
    const demo = input(s, { type: 'DEMO' })
    const answer = await duringTheWait(
      (tx) => tx.$queryRaw`SELECT 1 FROM subjects WHERE id = ${s.subjectId}::uuid FOR UPDATE`,
      () => createExam(teacher(s), demo),
      () => db.teacherAssignment.updateMany({
        where: { offeringId: s.offeringId, teacherId: s.teacher }, data: { endedOn: new Date('2026-11-01'), endedById: s.admin },
      })
    )
    expect(result(answer)).toBe('auth.actionForbidden')
    expect(await db.exam.count({ where: { id: demo.id } })).toBe(0)
  })

  it('saves nothing without its audit entry', async () => {
    const s = await school()
    await failsWithItsAuditEntry(admin(s), (ctx) => createExam(ctx, input(s)))
  })
})

describe('updateExam', () => {
  it('saves what changed, with the old and new values in the entry', async () => {
    const s = await school()
    const id = await newExam(s.offeringId, { name: 'تجريبي' })
    const { data, entries } = await entriesOf(() => change(teacher(s), id, { ...NOVEMBER, name: ' تجريبي  1 ', shuffleOptions: true }))
    expect(result(data)).toBe('saved')
    expect(await settings(id)).toEqual({ ...NOVEMBER, name: 'تجريبي 1', shuffleQuestions: false, shuffleOptions: true })
    expect(entries).toEqual([{
      userId: s.teacher, action: 'exam_updated', details: {
        examId: id, offeringId: s.offeringId,
        old: { startsAt: null, endsAt: null, durationMinutes: null, name: 'تجريبي', shuffleOptions: false },
        new: {
          startsAt: '2026-11-10T09:00:00.000Z', endsAt: '2026-11-10T12:00:00.000Z', durationMinutes: 60, name: 'تجريبي 1', shuffleOptions: true,
        },
      },
    }])
    // Nothing new, also with other spaces: no entry (15.3)
    expect(result(await unchanged(() => change(teacher(s), id, { name: 'تجريبي  1' })))).toBe('saved')
    await failsWithItsAuditEntry(admin(s), (ctx) => change(ctx, id, { durationMinutes: 50 }))
  })

  it('refuses wrong dates and durations (9.3)', async () => {
    const s = await school()
    await publish(s.midterm, { publishedAt: null })
    const cases: [Partial<Settings>, string, string][] = [
      [{ endsAt: NOVEMBER.startsAt }, 'exams.endBeforeStart', 'end'],
      [{ startsAt: T('10-01T09:00'), endsAt: NOW }, 'exams.endPassed', 'end'],
      [{ durationMinutes: 0 }, 'exams.durationInvalid', 'duration'],
      [{ durationMinutes: 601 }, 'exams.durationInvalid', 'duration'],
      [{ durationMinutes: 1.5 }, 'exams.durationInvalid', 'duration'],
      [{ durationMinutes: NaN }, 'exams.durationInvalid', 'duration'],
      [{ durationMinutes: 181 }, 'exams.durationTooLong', 'duration'],
    ]
    for (const [changes, error, field] of cases) {
      expect(await unchanged(() => change(admin(s), s.midterm, changes))).toEqual({ success: false, error, field })
    }
    expect(result(await change(admin(s), s.midterm, { durationMinutes: 180 }))).toBe('saved')
    // Only a new end must be in the future
    expect(result(await change(admin(s, RELEASED), s.midterm, { durationMinutes: 170 }))).toBe('saved')
  })

  it('only admin sets the dates of an official exam, and nobody its name (9.2, 7.6)', async () => {
    const s = await school()
    const extra = await newExam(s.offeringId, { type: 'ADDITIONAL', percentage: 10 })
    for (const id of [s.midterm, s.final, extra]) {
      for (const changes of [{ startsAt: NOVEMBER.startsAt }, { endsAt: NOVEMBER.endsAt }, { ...NOVEMBER }]) {
        expect(result(await unchanged(() => change(teacher(s), id, changes)))).toBe('auth.actionForbidden')
      }
      expect(result(await change(teacher(s), id, { durationMinutes: 60, shuffleQuestions: true }))).toBe('saved')
      expect(result(await change(admin(s), id, NOVEMBER))).toBe('saved')
      expect(result(await unchanged(() => change(teacher(s), id, { endsAt: null })))).toBe('auth.actionForbidden')
    }
    expect(result(await unchanged(() => change(admin(s), s.midterm, { name: 'اسم' })))).toBe('academics.staleData')
    expect(result(await change(admin(s), extra, { name: '' }))).toBe('exams.nameRequired')
    expect(result(await change(admin(s), extra, { name: null }))).toBe('exams.nameRequired')
    expect(result(await change(admin(s), extra, { name: 'امتحان نهائي' }))).toBe('exams.nameTaken')
    expect(result(await change(teacher(s), extra, { name: 'اسم جديد' }))).toBe('saved')
  })

  it('a published exam stays complete (9.6)', async () => {
    const s = await school()
    await published(s, 1)
    const cases: [Partial<Settings>, string][] = [
      [{ startsAt: null }, 'البداية والنهاية'], [{ endsAt: null, durationMinutes: null }, 'البداية والنهاية، المدة'],
    ]
    for (const [changes, list] of cases) {
      expect(await unchanged(() => change(admin(s), s.midterm, changes))).toMatchObject({ error: 'exams.cannotPublish', params: { list } })
    }
  })

  it('W27 for days outside the semester', async () => {
    const s = await school()
    await confirm('W27 W27', (confirmed) => change(admin(s), s.midterm, { startsAt: T('08-31T09:00'), endsAt: new Date('2027-01-16T09:00Z') }, confirmed))
    // Another date is another warning: the old confirmation does not count
    const old = await change(admin(s), s.midterm, { endsAt: new Date('2027-01-17T09:00Z') })
    const seen = 'warnings' in old ? old.warnings.map((g) => g.fingerprint) : []
    expect(result(await unchanged(() => change(admin(s), s.midterm, { endsAt: new Date('2027-01-18T09:00Z') }, seen)))).toBe('W27')

    const demo = await newExam(s.offeringId)
    expect(result(await unchanged(() => change(teacher(s), demo, { startsAt: T('08-31T09:00') }, seen)))).toBe('W27 admin only')
    // The day in Hebron counts: still August in UTC
    expect(result(await change(teacher(s), demo, { startsAt: T('08-31T21:00') }))).toBe('saved')
  })

  it('W29 after a start, and no start in the future (10.7)', async () => {
    const s = await school()
    await published(s, 1)
    await starts(s.midterm, s.students[0])
    const later = { startsAt: T('11-10T10:01') }
    expect(await unchanged(() => change(admin(s, DURING), s.midterm, later))).toEqual({ success: false, error: 'exams.startInFuture', field: 'start' })
    expect(result(await unchanged(() => change(teacher(s, DURING), s.midterm, { durationMinutes: 90 })))).toBe('W29 admin only')
    const { entries } = await entriesOf(() => confirm('W29', (confirmed) => change(admin(s, DURING), s.midterm, { durationMinutes: 90 }, confirmed)))
    expect(entries).toMatchObject([{ details: { old: { durationMinutes: 60 }, new: { durationMinutes: 90 }, warnings: [{ code: 'W29', params: {} }] } }])
    await confirm('W29', (confirmed) => change(admin(s, DURING), s.midterm, { endsAt: T('11-10T13:00') }, confirmed))
  })

  it('W30 for dates after the release, W28 and W35 for shuffling', async () => {
    const s = await school()
    await published(s, 1)
    await confirm('W30', (confirmed) => change(admin(s, RELEASED), s.midterm, { endsAt: T('11-20T12:00') }, confirmed))
    expect(await isReleased(s.midterm, RELEASED)).toBe(true)
    await confirm('W35', (confirmed) => change(admin(s, RELEASED), s.midterm, { shuffleQuestions: true }, confirmed))
    expect(result(await change(admin(s, RELEASED), s.midterm, { durationMinutes: 50 }))).toBe('saved')
    await starts(s.midterm, s.students[0])
    await confirm('W28 W35', (confirmed) => change(admin(s, RELEASED), s.midterm, { shuffleOptions: true }, confirmed))
    await confirm('W28 W29 W30 W35', (confirmed) =>
      change(admin(s, RELEASED), s.midterm, { shuffleOptions: false, endsAt: T('11-21T12:00') }, confirmed))
    expect(result(await unchanged(() => change(teacher(s, RELEASED), s.midterm, { shuffleOptions: true })))).toBe('W28 W35 admin only')
  })

  it('two people change different settings, or the same one (8.12)', async () => {
    const s = await school()
    const seen = await settings(s.midterm)
    const set = (ctx: ChangeContext, changes: Partial<Settings>) =>
      updateExam(ctx, { examId: s.midterm, seen, wanted: { ...seen, ...changes }, confirmed: [] })
    const both = await Promise.all([set(admin(s), NOVEMBER), set(teacher(s), { shuffleOptions: true })])
    expect(both.map(result)).toEqual(['saved', 'saved'])
    expect(await settings(s.midterm)).toEqual({ ...seen, ...NOVEMBER, shuffleOptions: true })
    expect(result(await unchanged(() => set(teacher(s), { durationMinutes: 50 })))).toBe('academics.staleData')
    expect(result(await unchanged(() => set(teacher(s), { durationMinutes: 60 })))).toBe('saved') // The same wish

    const other = await newExam(s.offeringId)
    const old = await settings(other)
    const race = [30, 40].map((durationMinutes) => updateExam(teacher(s), { examId: other, seen: old, wanted: { ...old, durationMinutes }, confirmed: [] }))
    expect((await Promise.all(race)).map(result).sort()).toEqual(['academics.staleData', 'saved'])
  })
})

describe('publishExam and unpublishExam', () => {
  it('publishes a complete exam, and returns it to a draft (9.5, 9.8)', async () => {
    const s = await school()
    await publish(s.midterm, { publishedAt: null })
    await putIn(s.midterm, await newQuestion(s))
    const { entries } = await entriesOf(async () => {
      for (let i = 0; i < 2; i++) expect(result(await publishExam(teacher(s), { examId: s.midterm }))).toBe('saved')
      expect((await row(s.midterm)).publishedAt).toEqual(NOW)
      for (let i = 0; i < 2; i++) expect(result(await unpublishExam(teacher(s), { examId: s.midterm, confirmed: [] }))).toBe('saved')
    })
    expect((await row(s.midterm)).publishedAt).toBeNull()
    const details = { examId: s.midterm, offeringId: s.offeringId }
    expect(entries).toHaveLength(2)
    expect(entries).toEqual(expect.arrayContaining(['exam_published', 'exam_unpublished'].map((action) => ({ userId: s.teacher, action, details }))))
    await failsWithItsAuditEntry(admin(s), (ctx) => publishExam(ctx, { examId: s.midterm }))
    await publish(s.midterm)
    await failsWithItsAuditEntry(admin(s), (ctx) => unpublishExam(ctx, { examId: s.midterm, confirmed: [] }))
  })

  it('says what is missing, and refuses an end that has passed (9.6)', async () => {
    const s = await school()
    const list = async () => {
      const outcome = await unchanged(() => publishExam(admin(s), { examId: s.midterm }))
      return 'params' in outcome ? outcome.params?.list : result(outcome)
    }
    expect(await list()).toBe('البداية والنهاية، المدة، الأسئلة')
    await publish(s.midterm, { publishedAt: null })
    await putIn(s.midterm, await newQuestion(s), { state: 'DROPPED' })
    expect(await list()).toBe('الأسئلة')
    await putIn(s.midterm, await newQuestion(s))
    const at = (now: Date) => publishExam(admin(s, now), { examId: s.midterm })
    expect(result(await unchanged(() => at(NOVEMBER.endsAt)))).toBe('exams.endPassed')
    expect(result(await at(new Date(NOVEMBER.endsAt.getTime() - 1)))).toBe('saved')
  })

  it('no return to a draft after the first start', async () => {
    const s = await school()
    await published(s, 1)
    await starts(s.midterm, s.students[0])
    for (const ctx of [admin(s, DURING), teacher(s, DURING)]) {
      expect(result(await unchanged(() => unpublishExam(ctx, { examId: s.midterm, confirmed: [] })))).toBe('exams.cannotUnpublish')
    }
  })

  it('released, returned to a draft, published with new dates: not released (12.1)', async () => {
    const s = await school()
    await published(s, 1)
    // Released by the clock alone, and written down by an earlier change
    for (const written of [false, true]) {
      if (written) await confirm('W35', (confirmed) => change(admin(s, RELEASED), s.midterm, { shuffleOptions: true }, confirmed))
      expect(await isReleased(s.midterm, RELEASED)).toBe(true)
      await saved(unpublishExam(teacher(s, RELEASED), { examId: s.midterm, confirmed: [] }))
      expect(await row(s.midterm)).toMatchObject({ publishedAt: null, releasedAt: null })
      expect(result(await publishExam(admin(s, RELEASED), { examId: s.midterm }))).toBe('exams.endPassed')
      await saved(change(admin(s, RELEASED), s.midterm, { startsAt: T('11-15T09:00'), endsAt: T('11-15T12:00') }))
      await saved(publishExam(admin(s, RELEASED), { examId: s.midterm }))
      expect(await isReleased(s.midterm, T('11-16T11:59'))).toBe(false)
      expect(await isReleased(s.midterm, T('11-16T12:00'))).toBe(true)
      await publish(s.midterm)
    }
  })

  it('a makeup exam that still runs holds back the release after a new publishing', async () => {
    const s = await school()
    await published(s, 1)
    await newMakeup(s, s.students[0], T('11-20T09:00'), T('11-20T12:00'))
    expect(await isReleased(s.midterm, RELEASED)).toBe(false)
    expect(await isReleased(s.midterm, T('11-20T12:00'))).toBe(true)
  })

  it('a cancelled exam takes no change (10.9)', async () => {
    const s = await school()
    await published(s, 1)
    await db.exam.update({ where: { id: s.midterm }, data: { cancelledAt: NOW } })
    for (const ctx of [admin(s), teacher(s)]) {
      expect(result(await unchanged(() => change(ctx, s.midterm, { durationMinutes: 50 })))).toBe('academics.staleData')
      expect(result(await unchanged(() => publishExam(ctx, { examId: s.midterm })))).toBe('academics.staleData')
      expect(result(await unchanged(() => unpublishExam(ctx, { examId: s.midterm, confirmed: [] })))).toBe('academics.staleData')
    }
  })
})

const EMPTY = { day: '', time: '' }
const page = { name: null, start: EMPTY, end: EMPTY, duration: '', shuffleQuestions: false, shuffleOptions: false }

describe('createExamAction', () => {
  itIsAnExamAction(
    createExamAction,
    (s) => ({ id: randomUUID(), offeringId: s.offeringId, name: 'تجريبي', type: 'DEMO', percentage: null, confirmed: [] }),
    { target: 'offeringId', teacher: true, wrong: [{ confirmed: ['x'] }, { confirmed: undefined }, { type: 'FINAL' }, { id: 'x' }, { name: 'ا'.repeat(101) }, { percentage: 5 }] }
  )

  it('reads Arabic digits, and refuses an official exam of a teacher', async () => {
    const s = await school()
    const input = { id: randomUUID(), offeringId: s.offeringId, name: 'شهري', type: 'ADDITIONAL', percentage: ' ١٢٫٥ ', confirmed: [] }
    await logIn(s.teacher)
    expect(result(await createExamAction(input))).toBe('auth.actionForbidden')
    await logIn(s.admin)
    expect(result(await createExamAction(input))).toBe('saved')
    expect((await row(input.id)).percentage.toString()).toBe('12.5')
  })
})

describe('updateExamAction', () => {
  itIsAnExamAction(updateExamAction, (s) => ({ examId: s.midterm, seen: page, wanted: { ...page, duration: '45' }, confirmed: [] }), {
    target: 'examId', teacher: true,
    wrong: [
      { wanted: { ...page, publishedAt: '2026-11-01' } }, { wanted: { ...page, start: { day: '2026-02-30', time: '10:00' } } },
      { wanted: { ...page, start: { day: '2027-02-03', time: '24:00' } } }, { seen: undefined }, { confirmed: undefined },
    ],
  })

  it('keeps the times of the clock in Hebron, in summer and winter (9.1)', async () => {
    const s = await school()
    await logIn(s.admin)
    const save = async (wanted: object, seen: object = {}) => {
      const input = { examId: s.midterm, seen: { ...page, ...seen }, wanted: { ...page, ...wanted } }
      const first = await updateExamAction({ ...input, confirmed: [] })
      if (first.success || !('warnings' in first)) return first
      return updateExamAction({ ...input, confirmed: first.warnings.map((g) => g.fingerprint) })
    }
    const dates = { start: { day: '2098-01-10', time: '09:00' }, end: { day: '2098-07-10', time: '09:00' }, duration: '٩٠' }
    expect(result(await save(dates))).toBe('saved')
    const { startsAt, endsAt, durationMinutes } = await row(s.midterm)
    const shown = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Hebron', dateStyle: 'short', timeStyle: 'short' })
    expect([shown.format(startsAt!), shown.format(endsAt!), durationMinutes]).toEqual(['10/01/2098, 09:00', '10/07/2098, 09:00', 90])
    // What the page shows gives the same moments again
    expect(result(await unchanged(() => save(dates, dates)))).toBe('saved')
    expect(result(await save({ ...dates, duration: '9 0' }, dates))).toBe('exams.durationInvalid')
    for (const [field, half] of [['start', { day: '2098-01-10', time: '' }], ['end', { day: '', time: '09:00' }]] as const) {
      expect(await unchanged(() => save({ ...dates, [field]: half }, dates))).toEqual({ success: false, error: 'lectures.timesRequired', field })
    }
  })
})

/** Everything but the publishing. The actions use the real clock */
async function complete(s: School) {
  await putIn(s.midterm, await newQuestion(s))
  const [startsAt, endsAt] = [1, 2].map((days) => new Date(Date.now() + days * 86_400_000))
  await db.exam.update({ where: { id: s.midterm }, data: { startsAt, endsAt, durationMinutes: 60 } })
  return { examId: s.midterm }
}

describe('publishExamAction', () => {
  itIsAnExamAction(publishExamAction, complete, { target: 'examId', teacher: true, wrong: [{ confirmed: [] }] })
})
describe('unpublishExamAction', () => {
  itIsAnExamAction(unpublishExamAction, async (s) => {
    const input = await complete(s)
    await db.exam.update({ where: { id: s.midterm }, data: { publishedAt: new Date() } })
    return { ...input, confirmed: [] }
  }, { target: 'examId', teacher: true, wrong: [{ confirmed: ['x'] }, { confirmed: undefined }] })
})
