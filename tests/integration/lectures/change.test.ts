import '../setup/next-mocks'
import { refresh } from 'next/cache'
import { beforeAll, describe, expect, it } from 'vitest'
import { closeLecturesAction, restoreLectureAction, updateLecturesAction } from '@/app/actions/lectures'
import type { Outcome, Warning } from '@/lib/academics'
import { db } from '@/lib/db'
import { closeLectures, restoreLecture, updateLectures, type ShownLecture } from '@/lib/lectures'
import { itIsAnAdminAction } from '../academics/action-checks'
import {
  at, codes, confirm, entriesOf, failsWithItsAuditEntry, klass, member, unchanged, user, year,
} from '../academics/world'
import { logInAs } from '../setup/log-in'
import { lecture, record, slot, teach, type TestLecture } from './world'

const NOBODY = '00000000-0000-4000-8000-000000000000'
const START = '2030-09-01'
const TODAY = '2030-10-07' // at() works at 12:00 in Hebron

let admin: string
let y: string
beforeAll(async () => {
  admin = await user('ADMIN')
  y = await year(2030)
})

type NewTimes = { day?: string; start: string; end: string }
const update = (lectures: ShownLecture[], times: NewTimes, confirmed: string[] = [], today = TODAY) =>
  updateLectures(at(admin, today), { lectures, ...times, confirmed })
const close = (lectures: ShownLecture[], status: 'CANCELLED' | 'MISTAKE', confirmed: string[] = []) =>
  closeLectures(at(admin, TODAY), { lectures, status, confirmed })
const restore = (shown: ShownLecture, confirmed: string[] = []) =>
  restoreLecture(at(admin, TODAY), { lecture: shown, confirmed })

const warnings = (outcome: Outcome<unknown>): Warning[] =>
  !outcome.success && 'warnings' in outcome ? outcome.warnings.flatMap((g) => g.warnings) : []
const stored = async (...lectures: { id: string }[]) => Promise.all(lectures.map(async ({ id }) => {
  const [row] = await db.$queryRaw<{ text: string }[]>`
    SELECT day::text || ' ' || to_char(start_time, 'HH24:MI') || '-' || to_char(end_time, 'HH24:MI') || ' ' || status AS text
    FROM lectures WHERE id = ${id}::uuid`
  return row.text
}))
const newOffering = async (key = 'فقه@1') => (await klass(y, 1, [key])).all[0]

/** A class with these subjects, one student in it, and a way to record this student */
async function classWithStudent(...keys: string[]) {
  const c = await klass(y, 1, keys)
  const student = await user('STUDENT')
  const { id: membershipId, enrollments } = await member(student, c, c.all, START)
  const mark = (l: TestLecture) =>
    record(l, student, { membershipId, enrollmentId: enrollments[l.offeringId] }, 'PRESENT', admin)
  return { c, student, mark }
}

describe('updateLectures', () => {
  it('moves one lecture to another day and time, with one audit entry', async () => {
    const offeringId = await newOffering()
    const [l, other] = [await lecture(offeringId, '2030-10-12 10:00-11:00'), await lecture(offeringId, '2030-10-19 10:00-11:00')]
    const { data, entries } = await entriesOf(() => update([l], { day: '2030-10-13', start: '12:00', end: '13:30' }))
    expect(codes(data)).toBe('saved')
    expect(await stored(l, other)).toEqual(['2030-10-13 12:00-13:30 SCHEDULED', '2030-10-19 10:00-11:00 SCHEDULED'])
    const slots = { old: slot('2030-10-12 10:00-11:00'), new: slot('2030-10-13 12:00-13:30') }
    const details = { lectureId: l.id, offeringId, ...slots, warnings: [] }
    expect(entries).toEqual([{ userId: admin, action: 'lecture_updated', details }])
  })

  it('gives several lectures of several offerings new times, and each one keeps its day', async () => {
    const l = await lecture(await newOffering(), '2030-10-12 10:00-11:00')
    const other = await lecture(await newOffering('نحو@1'), '2030-10-13 08:00-09:00')
    const { entries } = await entriesOf(() => update([l, other], { start: '12:00', end: '13:00' }))
    expect(await stored(l, other)).toEqual(['2030-10-12 12:00-13:00 SCHEDULED', '2030-10-13 12:00-13:00 SCHEDULED'])
    expect(entries).toHaveLength(2)
    expect(codes(await unchanged(() => update([l, other], { day: '2030-10-14', start: '12:00', end: '13:00' })))).toBe('academics.staleData')
  })

  it.each([
    ['no day', { day: '', start: '10:00', end: '11:00' }, 'lectures.timesRequired', 'day'],
    ['no start', { start: '', end: '11:00' }, 'lectures.timesRequired', 'start'],
    ['no end', { start: '10:00', end: '' }, 'lectures.timesRequired', 'end'],
    ['an end at the start', { start: '10:00', end: '10:00' }, 'lectures.endBeforeStart', 'end'],
  ])('refuses %s', async (_case, times, error, field) => {
    const l = await lecture(await newOffering(), '2030-10-12 10:00-11:00')
    expect(await unchanged(() => update([l], times))).toEqual({ success: false, error, field })
  })

  it('refuses a start that another lecture of the offering has, but not that of a cancelled one', async () => {
    const offeringId = await newOffering()
    const l = await lecture(offeringId, '2030-10-12 10:00-11:00')
    await lecture(offeringId, '2030-10-12 14:00-15:00')
    await lecture(offeringId, '2030-10-12 16:00-17:00', { status: 'CANCELLED' })
    const refused = [{ id: l.id, error: 'lectures.alreadyExists' }]
    expect(await unchanged(() => update([l], { start: '14:00', end: '14:30' }))).toMatchObject({ error: 'lectures.alreadyExists', refused })
    expect(codes(await update([l], { start: '16:00', end: '16:30' }))).toBe('saved')
  })

  it('changes only the end without a clash with itself', async () => {
    const l = await lecture(await newOffering(), '2030-10-12 10:00-11:00')
    expect(codes(await update([l], { start: '10:00', end: '12:00' }))).toBe('saved')
  })

  it('shows W19 to W23 for the new times', async () => {
    const { c } = await classWithStudent('فقه@1', 'نحو@1')
    const [mine, other] = [c.o['فقه@1'], c.o['نحو@1']]
    const teacher = await user('TEACHER')
    for (const offeringId of c.all) await teach(offeringId, teacher)
    const day = '2030-08-20'
    const l = await lecture(mine, '2030-10-12 10:00-11:00')
    await db.enrollment.updateMany({ where: { offeringId: { in: c.all } }, data: { startedOn: new Date('2030-08-01') } })
    await lecture(mine, `${day} 09:00-10:30`)
    await lecture(other, `${day} 10:30-12:00`)
    const run = (confirmed: string[]) => update([l], { day, start: '10:00', end: '11:00' }, confirmed)
    const { entries } = await entriesOf(() => confirm('W19 W20 W21 W22 W23', run))
    expect(entries).toMatchObject([{ action: 'lecture_updated', details: { new: slot(`${day} 10:00-11:00`) } }])
  })

  it('shows W25 once for each subject with all dates, and keeps the attendance', async () => {
    const { c, student, mark } = await classWithStudent('فقه@1', 'نحو@1')
    const second = await user('STUDENT')
    const { id: membershipId, enrollments } = await member(second, c, c.all, START)
    const [a, b, open] = [
      await lecture(c.o['فقه@1'], '2030-10-01 10:00-11:00'), await lecture(c.o['فقه@1'], '2030-10-02 10:00-11:00'),
      await lecture(c.o['فقه@1'], '2030-10-03 10:00-11:00'),
    ]
    const other = await lecture(c.o['نحو@1'], '2030-10-05 10:00-11:00')
    for (const l of [a, b, other]) await mark(l)
    const through = { membershipId, enrollmentId: enrollments[c.o['فقه@1']] }
    await record(a, second, through, 'ABSENT')
    await record(open, second, through, null) // Taken back, so it is not recorded

    const run = (confirmed: string[]) => update([other, b, open, a], { start: '08:00', end: '09:00' }, confirmed)
    const slots = [slot('2030-10-01 10:00-11:00'), slot('2030-10-02 10:00-11:00')]
    const found = warnings(await run([])).filter((w) => w.code === 'W25')
    expect(found).toHaveLength(2)
    expect(found).toContainEqual({ code: 'W25', params: { subject: 'فقه', count: 2, slots } })
    expect(found).toContainEqual({ code: 'W25', params: { subject: 'نحو', count: 1, slots: [slot('2030-10-05 10:00-11:00')] } })

    const before = await db.attendance.findMany({ where: { studentId: { in: [student, second] } } })
    await confirm('W20 W25 W25', run)
    expect(await db.attendance.findMany({ where: { studentId: { in: [student, second] } } })).toEqual(before)
  })

  it('refuses to move a recorded lecture to a start that has not come', async () => {
    const { c, mark } = await classWithStudent('فقه@1')
    const l = await lecture(c.all[0], '2030-10-05 10:00-11:00')
    await mark(l)
    const refused = [{ id: l.id, error: 'lectures.recordedNotStarted' }]
    for (const times of [{ day: '2030-10-08', start: '10:00', end: '11:00' }, { day: TODAY, start: '12:01', end: '13:00' }]) {
      const outcome = await unchanged(() => update([l], times))
      expect(outcome).toMatchObject({ error: 'lectures.recordedNotStarted', refused })
    }
    await confirm('W20 W25', (confirmed) => update([l], { day: TODAY, start: '12:00', end: '13:00' }, confirmed))
  })

  it('saves nothing when one of several is refused, and names each of them with its reason', async () => {
    const { c, mark } = await classWithStudent('فقه@1', 'نحو@1')
    const [mine, other] = [c.o['فقه@1'], c.o['نحو@1']]
    const good = await lecture(mine, '2030-10-14 10:00-11:00')
    const taken = await lecture(mine, '2030-10-15 10:00-11:00')
    await lecture(mine, '2030-10-15 18:00-19:00')
    const twins = [await lecture(mine, '2030-10-16 08:00-09:00'), await lecture(mine, '2030-10-16 10:00-11:00')]
    const recorded = await lecture(other, `${TODAY} 08:00-09:00`)
    await mark(recorded)
    const cancelled = await lecture(other, '2030-10-17 10:00-11:00', { status: 'CANCELLED' })
    const beside = await lecture(other, '2030-10-17 08:00-09:00') // Only the cancelled one would be in its way
    const mistake = await lecture(other, '2030-10-18 10:00-11:00', { status: 'MISTAKE' })

    const all = [good, taken, ...twins, recorded, cancelled, beside, mistake]
    const times = { start: '18:00', end: '19:00' }
    const outcome = await unchanged(() => update(all, times))
    if (outcome.success || !('refused' in outcome)) throw new Error(codes(outcome))
    expect(new Map(outcome.refused!.map(({ id, error }) => [id, error]))).toEqual(new Map([
      [taken.id, 'lectures.alreadyExists'], [twins[0].id, 'lectures.alreadyExists'], [twins[1].id, 'lectures.alreadyExists'],
      [recorded.id, 'lectures.recordedNotStarted'],
      [cancelled.id, 'lectures.notScheduled'], [mistake.id, 'lectures.notScheduled'],
    ]))
    // Admin takes them out
    expect(codes(await update([good, twins[0], beside], times))).toBe('saved')
    expect(await stored(good, taken)).toEqual(['2030-10-14 18:00-19:00 SCHEDULED', '2030-10-15 10:00-11:00 SCHEDULED'])
  })

  it('is refused when a lecture was moved, cancelled or restored after the page was opened, or does not exist', async () => {
    const offeringId = await newOffering()
    const l = await lecture(offeringId, '2030-10-12 10:00-11:00')
    const open = await lecture(offeringId, '2030-10-13 10:00-11:00')
    const times = { start: '15:00', end: '16:00' }
    const old: ShownLecture[] = [
      { ...l, day: '2030-10-11' }, { ...l, start: '09:00' }, { ...l, end: '11:30' }, { ...l, status: 'CANCELLED' },
      { ...l, id: NOBODY },
    ]
    for (const shown of old) {
      expect(await unchanged(() => update([open, shown], times))).toEqual({ success: false, error: 'academics.staleData' })
    }
    await close([l], 'CANCELLED')
    expect(codes(await unchanged(() => update([l], times)))).toBe('academics.staleData')
  })

  it('is saved once when the same request comes twice, also at the same time', async () => {
    const offeringId = await newOffering()
    const lectures = [await lecture(offeringId, '2030-10-12 10:00-11:00'), await lecture(offeringId, '2030-10-13 10:00-11:00')]
    const run = () => update(lectures, { start: '12:00', end: '13:00' })
    const { data, entries } = await entriesOf(() => Promise.all([run(), run(), run()]))
    expect(data.map(codes)).toEqual(['saved', 'saved', 'saved'])
    expect(entries).toHaveLength(2)
    expect(codes(await unchanged(run))).toBe('saved')
  })

  it('lets only one of two different changes at the same time win', async () => {
    const offeringId = await newOffering()
    for (let day = 10; day < 20; day++) {
      const l = await lecture(offeringId, `2030-11-${day} 10:00-11:00`)
      const outcomes = await Promise.all([
        update([l], { start: '12:00', end: '13:00' }), update([l], { start: '14:00', end: '15:00' }), close([l], 'CANCELLED'),
      ])
      expect(outcomes.map(codes).sort()).toEqual(['academics.staleData', 'academics.staleData', 'saved'])
    }
  })

  it('saves nothing without its audit entry', async () => {
    const l = await lecture(await newOffering(), '2030-10-12 10:00-11:00')
    await failsWithItsAuditEntry(at(admin, TODAY), (ctx) =>
      updateLectures(ctx, { lectures: [l], start: '12:00', end: '13:00', confirmed: [] }))
  })
})

describe('closeLectures', () => {
  it.each([
    ['CANCELLED', 'lecture_cancelled'],
    ['MISTAKE', 'lecture_added_by_mistake'],
  ] as const)('%s: keeps the lecture and its attendance, with one entry for each lecture', async (status, action) => {
    const { c, student, mark } = await classWithStudent('فقه@1', 'نحو@1')
    const [l, other] = [await lecture(c.all[0], '2030-10-05 10:00-11:00'), await lecture(c.all[1], '2030-10-12 10:00-11:00')]
    await mark(l)
    const w25 = { code: 'W25', params: { subject: 'فقه', count: 1, slots: [slot('2030-10-05 10:00-11:00')] } }
    expect(warnings(await close([l, other], status))).toEqual([w25])
    const { entries } = await entriesOf(() => confirm('W25', (confirmed) => close([l, other], status, confirmed)))
    expect(entries).toHaveLength(2)
    for (const { id, offeringId, day, start, end } of [l, other]) {
      const details = { lectureId: id, offeringId, day, start, end, old: 'SCHEDULED', new: status, warnings: [w25] }
      expect(entries).toContainEqual({ userId: admin, action, details })
    }
    expect(await stored(l)).toEqual([`2030-10-05 10:00-11:00 ${status}`])
    expect(await db.attendance.count({ where: { studentId: student, status: 'PRESENT' } })).toBe(1)
    // The same request again
    expect(codes(await unchanged(() => close([l, other], status)))).toBe('saved')
  })

  it('makes a mistake of a cancelled lecture, but never a cancelled one of a mistake', async () => {
    const offeringId = await newOffering()
    const [cancelled, scheduled] = [
      await lecture(offeringId, '2030-10-12 10:00-11:00', { status: 'CANCELLED' }), await lecture(offeringId, '2030-10-13 10:00-11:00'),
    ]
    const { entries } = await entriesOf(() => close([cancelled], 'MISTAKE'))
    expect(entries).toMatchObject([{ action: 'lecture_added_by_mistake', details: { old: 'CANCELLED', new: 'MISTAKE' } }])

    const mistake = { ...cancelled, status: 'MISTAKE' as const }
    const refused = [{ id: mistake.id, error: 'lectures.notScheduled' }]
    expect(await unchanged(() => close([scheduled, mistake], 'CANCELLED'))).toMatchObject({ error: 'lectures.notScheduled', refused })
  })

  it('is refused when the lecture was changed after the page was opened', async () => {
    const offeringId = await newOffering()
    const l = await lecture(offeringId, '2030-10-12 10:00-11:00')
    expect(codes(await unchanged(() => close([{ ...l, start: '09:00' }], 'CANCELLED')))).toBe('academics.staleData')
    expect(codes(await unchanged(() => close([{ ...l, id: NOBODY }], 'CANCELLED')))).toBe('academics.staleData')
    await close([l], 'CANCELLED')
    // Admin decided this about a lecture that was not cancelled
    expect(codes(await unchanged(() => close([l], 'MISTAKE')))).toBe('academics.staleData')
  })

  it('saves nothing without its audit entry', async () => {
    const l = await lecture(await newOffering(), '2030-10-12 10:00-11:00')
    await failsWithItsAuditEntry(at(admin, TODAY), (ctx) =>
      closeLectures(ctx, { lectures: [l], status: 'CANCELLED', confirmed: [] }))
  })
})

describe('restoreLecture', () => {
  it.each(['CANCELLED', 'MISTAKE'] as const)('brings a %s lecture back with its attendance, without W20 and W25', async (status) => {
    const { c, student, mark } = await classWithStudent('فقه@1')
    const l = await lecture(c.all[0], '2030-10-05 10:00-11:00', { status })
    await mark(l)
    const { data, entries } = await entriesOf(() => restore(l))
    expect(codes(data)).toBe('saved')
    const { id: lectureId, offeringId, day, start, end } = l
    const details = { lectureId, offeringId, day, start, end, old: status, new: 'SCHEDULED', warnings: [] }
    expect(entries).toEqual([{ userId: admin, action: 'lecture_restored', details }])
    expect(await stored(l)).toEqual(['2030-10-05 10:00-11:00 SCHEDULED'])
    expect(await db.attendance.count({ where: { studentId: student, status: 'PRESENT' } })).toBe(1)
    expect(codes(await unchanged(() => restore(l)))).toBe('saved') // The same request again
  })

  it('is refused while another lecture has the same start', async () => {
    const offeringId = await newOffering()
    const l = await lecture(offeringId, '2030-10-12 10:00-11:00', { status: 'CANCELLED' })
    const other = await lecture(offeringId, '2030-10-12 10:00-10:30')
    expect(await unchanged(() => restore(l))).toEqual({ success: false, error: 'lectures.alreadyExists' })
    await close([other], 'MISTAKE')
    expect(codes(await restore(l))).toBe('saved')
  })

  it('shows W19 and W21 to W23', async () => {
    const { c } = await classWithStudent('فقه@1', 'نحو@1')
    const teacher = await user('TEACHER')
    for (const offeringId of c.all) await teach(offeringId, teacher)
    const l = await lecture(c.o['فقه@1'], '2031-01-20 10:00-11:00', { status: 'CANCELLED' })
    await lecture(c.o['فقه@1'], '2031-01-20 10:30-11:30')
    await lecture(c.o['نحو@1'], '2031-01-20 10:30-11:30')
    const { entries } = await entriesOf(() => confirm('W19 W21 W22 W23', (confirmed) => restore(l, confirmed)))
    expect(entries).toHaveLength(1)
  })

  it('is refused when the lecture was changed after the page was opened', async () => {
    const l = await lecture(await newOffering(), '2030-10-12 10:00-11:00', { status: 'CANCELLED' })
    expect(codes(await unchanged(() => restore({ ...l, end: '12:00' })))).toBe('academics.staleData')
    expect(codes(await unchanged(() => restore({ ...l, id: NOBODY })))).toBe('academics.staleData')
    await close([l], 'MISTAKE')
    expect(codes(await unchanged(() => restore(l)))).toBe('academics.staleData')
  })

  it('saves nothing without its audit entry', async () => {
    const l = await lecture(await newOffering(), '2030-10-12 10:00-11:00', { status: 'MISTAKE' })
    await failsWithItsAuditEntry(at(admin, TODAY), (ctx) => restoreLecture(ctx, { lecture: l, confirmed: [] }))
  })
})

describe('Server Actions', () => {
  const shown = { id: NOBODY, ...slot('2030-10-12 10:00-11:00'), status: 'SCHEDULED' }
  const wrongLectures = [
    { id: 'x' }, { day: '' }, { start: '' }, { end: '24:00' }, { status: 'DELETED' }, { offeringId: NOBODY },
  ].map((change) => ({ ...shown, ...change }))
  const wrongLists = [[], Array.from({ length: 201 }, () => shown), ...wrongLectures.map((l) => [l])]
    .map((lectures) => ({ lectures }))
  /** A lecture as a page sends it back */
  const toShown = ({ id, day, start, end, status }: TestLecture) => ({ id, day, start, end, status })

  describe('updateLecturesAction', () => {
    itIsAnAdminAction(updateLecturesAction, () => ({ lectures: [shown], start: '12:00', end: '13:00', confirmed: [] }), [
      ...wrongLists, { start: '9:00' }, { end: null }, { day: '2030-02-30' }, { confirmed: ['x'] }, { status: 'CANCELLED' },
    ])

    it('answers an empty field with its own text, saves, and refreshes the page', async () => {
      await logInAs('ADMIN')
      const l = await lecture(await newOffering(), '2030-10-12 10:00-11:00')
      const input = { lectures: [toShown(l)], day: '2030-10-13', start: '12:00', end: '13:00', confirmed: [] }
      expect(await updateLecturesAction({ ...input, day: '' })).toMatchObject({ error: 'lectures.timesRequired', field: 'day' })
      expect(refresh).not.toHaveBeenCalled()
      expect(codes(await updateLecturesAction(input))).toBe('saved')
      expect(refresh).toHaveBeenCalledTimes(1)
      expect(await stored(l)).toEqual(['2030-10-13 12:00-13:00 SCHEDULED'])
    })
  })

  describe('closeLecturesAction', () => {
    itIsAnAdminAction(closeLecturesAction, () => ({ lectures: [shown], status: 'CANCELLED', confirmed: [] }), [
      ...wrongLists, { status: 'SCHEDULED' }, { status: undefined }, { confirmed: null },
    ])

    it('saves and refreshes the page', async () => {
      await logInAs('ADMIN')
      const l = await lecture(await newOffering(), '2030-10-12 10:00-11:00')
      expect(codes(await closeLecturesAction({ lectures: [toShown(l)], status: 'MISTAKE', confirmed: [] }))).toBe('saved')
      expect(refresh).toHaveBeenCalledTimes(1)
      expect(await stored(l)).toEqual(['2030-10-12 10:00-11:00 MISTAKE'])
    })
  })

  describe('restoreLectureAction', () => {
    itIsAnAdminAction(restoreLectureAction, () => ({ lecture: shown, confirmed: [] }), [
      ...wrongLectures.map((l) => ({ lecture: l })), { lecture: null }, { lectures: [shown] },
    ])

    it('saves and refreshes the page', async () => {
      await logInAs('ADMIN')
      const l = await lecture(await newOffering(), '2030-10-12 10:00-11:00', { status: 'CANCELLED' })
      expect(codes(await restoreLectureAction({ lecture: toShown(l), confirmed: [] }))).toBe('saved')
      expect(refresh).toHaveBeenCalledTimes(1)
      expect(await stored(l)).toEqual(['2030-10-12 10:00-11:00 SCHEDULED'])
    })
  })
})
