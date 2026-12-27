import '../setup/next-mocks'
import { refresh } from 'next/cache'
import { beforeAll, describe, expect, it } from 'vitest'
import { endEnrollmentAction, undoEnrollmentAction } from '@/app/actions/student-record'
import {
  endEnrollment, endMembership, markAddedByMistake, offeringAccess, transferStudent, undoEnrollment, undoMembership,
  type Ending,
} from '@/lib/academics'
import { recordYearResult, withdrawYearResult } from '@/lib/academics/placing'
import { db } from '@/lib/db'
import { logInAs } from '../setup/log-in'
import { itIsAnAdminAction } from './action-checks'
import {
  at, codes, confirm, countingOf, enrollmentsOf, entriesOf, failsWithItsAuditEntry, insist, klass, member,
  membershipsOf, saved, tally, unchanged, user, year,
} from './world'

const NOBODY = '00000000-0000-4000-8000-000000000000'
const START = '2030-09-01'
const TODAY = '2030-10-01' // In semester 1
const FEBRUARY = '2031-02-10' // Semester 1 ended on January 15

let admin: string
let thisYear: string
beforeAll(async () => {
  admin = await user('ADMIN')
  thisYear = await year(2030)
})

type Options = Partial<Ending> & { today?: string; confirmed?: string[] }
const end = (enrollmentId: string, { today = TODAY, confirmed = [], ...input }: Options = {}) =>
  endEnrollment(at(admin, today), {
    enrollmentId, kind: 'REMOVED', reason: 'سبب', endedOn: today, ...input, confirmed,
  })
const undo = (enrollmentId: string, confirmed: string[] = [], today = TODAY) =>
  undoEnrollment(at(admin, today), { enrollmentId, confirmed })

/** A student with a completed subject and one of semester 2, seen from February */
async function inClass(kind: 'MAIN' | 'SUBJECT_ONLY' = 'MAIN') {
  const c = await klass(thisYear, 1, ['فقه@1', 'حديث@2'])
  const s = await user('STUDENT')
  const { id, enrollments } = await member(s, c, c.all, START, { kind })
  return { c, s, id, fiqh: enrollments[c.o['فقه@1']], hadith: enrollments[c.o['حديث@2']] }
}

describe('endEnrollment', () => {
  it.each(['LEFT', 'REMOVED'] as const)('%s: the membership and its other subjects stay (11.8)', async (kind) => {
    const { c, s, fiqh } = await inClass()
    const { data, entries } = await entriesOf(() => end(fiqh, { kind, endedOn: '2030-09-20', reason: ' سبب ' }))
    expect(data).toEqual({ success: true, data: null })
    expect(await membershipsOf(s)).toEqual([`${c.name} MAIN ${START}`])
    expect(await enrollmentsOf(s)).toEqual(
      [`${c.name} فقه@1 y1:CLASS ${kind} 2030-09-20`, `${c.name} حديث@2 y1:CLASS counts`].sort()
    )
    const { endAction } = await db.enrollment.findUniqueOrThrow({ where: { id: fiqh }, include: { endAction: true } })
    expect(endAction).toMatchObject({ studentId: s, reason: 'سبب', recordedById: admin })
    const details = {
      actionId: endAction!.id, studentId: s, classId: c.id, offeringId: c.o['فقه@1'], enrollmentId: fiqh, kind,
      reason: 'سبب', date: '2030-09-20', membershipEnded: false, warnings: [],
    }
    expect(entries).toEqual([{ userId: admin, action: 'enrollment_ended', details }])
  })

  it.each(['2030-12-01', '2031-01-15', FEBRUARY])('ends a completed subject for %s too, with W4', async (endedOn) => {
    const { c, s, fiqh } = await inClass()
    const { entries } = await entriesOf(() =>
      confirm('W4', (confirmed) => end(fiqh, { today: FEBRUARY, endedOn, confirmed }))
    )
    expect(entries).toMatchObject([{ details: { warnings: [{ code: 'W4', params: { subject: 'فقه' } }] } }])
    expect(await enrollmentsOf(s)).toContain(`${c.name} فقه@1 y1:CLASS REMOVED ${endedOn}`)
  })

  it('removes a subject that was added to a past semester by mistake', async () => {
    const { c, s, fiqh } = await inClass()
    await db.enrollment.update({ where: { id: fiqh }, data: { startedOn: new Date(`${FEBRUARY}T00:00:00Z`) } })
    const run = (endedOn: string) => (confirmed: string[]) => end(fiqh, { today: FEBRUARY, endedOn, confirmed })
    expect(codes(await run('2031-02-09')([]))).toBe('academics.endDateInvalid')
    await confirm('W4', run(FEBRUARY))
    expect(await countingOf(s)).toEqual([`${c.name} حديث@2 y1:CLASS counts`])
  })

  it('does not end a moved subject before the start of its new membership', async () => {
    const { c, s, id, fiqh } = await inClass()
    const to = await klass(thisYear, 1, ['فقه@1'], c.o)
    const move = { membershipId: id, classId: to.id, offeringIds: [], date: TODAY, confirmed: [] }
    await saved(transferStudent(at(admin, TODAY), move))
    expect(await unchanged(() => end(fiqh, { today: '2030-10-10', endedOn: '2030-09-30' }))).toEqual({
      success: false, error: 'academics.endDateInvalid', field: 'endedOn',
    })
    await saved(end(fiqh, { today: '2030-10-10', endedOn: TODAY }))
    expect(await countingOf(s)).toEqual([])
  })

  it('ends a completed subject of a class that the student left on the day of leaving at the latest (21.7)', async () => {
    const { s, id, c, fiqh } = await inClass()
    const left = { membershipId: id, kind: 'LEFT', reason: 'سبب', endedOn: '2031-02-01' } as const
    await saved(endMembership(at(admin, FEBRUARY), left))
    const access = () => offeringAccess(db, s, c.o['فقه@1'])
    expect(await access()).toEqual({ status: 'LEFT', endedOn: '2031-02-01' })
    const { entries } = await entriesOf(() =>
      confirm('W4', (confirmed) => end(fiqh, { today: FEBRUARY, endedOn: FEBRUARY, confirmed }))
    )
    // Otherwise the student could see what was added since then
    expect(await access()).toEqual({ status: 'LEFT', endedOn: '2031-02-01' })
    expect(entries).toMatchObject([{ details: { date: '2031-02-01' } }])
  })

  it('needs a reason, a possible date and an enrollment that has not ended', async () => {
    const { fiqh, hadith } = await inClass()
    expect(await unchanged(() => end(fiqh, { reason: ' ' }))).toEqual({
      success: false, error: 'academics.reasonRequired', field: 'reason',
    })
    for (const endedOn of ['2030-10-02', '2030-08-31']) {
      expect(codes(await unchanged(() => end(fiqh, { endedOn })))).toBe('academics.endDateInvalid')
    }
    await saved(end(hadith))
    for (const id of [hadith, NOBODY]) expect(codes(await unchanged(() => end(id)))).toBe('academics.staleData')
    const input = { enrollmentId: fiqh, kind: 'LEFT', reason: 'x', endedOn: TODAY } as const
    await failsWithItsAuditEntry(at(admin, TODAY), (ctx) => endEnrollment(ctx, { ...input, confirmed: [] }))
  })
})

describe('the last subject of a subject-only membership (8.10)', () => {
  it('ends the membership in the same action, and its undo opens both', async () => {
    const { c, s, id, fiqh, hadith } = await inClass('SUBJECT_ONLY')
    await saved(end(fiqh, { endedOn: '2030-09-20' }))
    expect(await membershipsOf(s)).toEqual([`${c.name} SUBJECT_ONLY ${START}`])
    const { entries } = await entriesOf(() => saved(end(hadith, { endedOn: '2030-09-25' })))
    expect(entries).toMatchObject([{ details: { membershipEnded: true } }])
    expect(await membershipsOf(s)).toEqual([`${c.name} SUBJECT_ONLY ${START} REMOVED 2030-09-25`])
    const [enrollment, membership] = [
      await db.enrollment.findUniqueOrThrow({ where: { id: hadith } }),
      await db.classMembership.findUniqueOrThrow({ where: { id } }),
    ]
    expect(membership.endActionId).toBe(enrollment.endActionId)

    // The single undo is not possible in a class that has ended
    expect(codes(await unchanged(() => undo(hadith)))).toBe('academics.staleData')
    await saved(undoMembership(at(admin, TODAY), { membershipId: id, confirmed: [] }))
    expect(await countingOf(s)).toEqual([`${c.name} حديث@2 y1:CLASS counts`])
    expect(codes(await undo(fiqh))).toBe('saved')
    expect(await countingOf(s)).toHaveLength(2)
  })

  it('ends it also with a year result, so a withdrawn result does not open it without a subject', async () => {
    const { c, s, id, fiqh, hadith } = await inClass('SUBJECT_ONLY')
    const summer = at(admin, '2031-07-10')
    await saved(insist((confirmed) => recordYearResult(summer, { memberships: [{ id }], result: 'PASSED', confirmed })))
    await saved(insist((confirmed) => end(fiqh, { today: '2031-07-11', confirmed })))
    await saved(insist((confirmed) => end(hadith, { today: '2031-07-12', confirmed })))
    const membership = () => db.classMembership.findUniqueOrThrow({ where: { id } })
    expect(await membership()).toMatchObject({ result: 'PASSED', endKind: 'REMOVED', endedOn: new Date('2031-07-12') })

    // The undo gives the last subject back with it, but not when the class does not have it any more (12.5)
    const undoIt = () => insist((confirmed) => undoMembership(at(admin, '2031-07-13'), { membershipId: id, confirmed }))
    const link = { classId: c.id, offeringId: c.o['حديث@2'] }
    await db.classSubject.updateMany({ where: link, data: { removedAt: new Date('2031-07-13T00:00:00Z') } })
    expect(await undoIt()).toEqual({ success: false, error: 'academics.note.subjectGone', params: { subject: 'حديث' } })
    await db.classSubject.updateMany({ where: link, data: { removedAt: null } })

    await saved(insist((confirmed) => withdrawYearResult(at(admin, '2031-07-14'), { membershipId: id, confirmed })))
    expect(await membership()).toMatchObject({ result: null, endedOn: new Date('2031-07-12') })
    await saved(undoIt())
    expect(await membership()).toMatchObject({ result: null, endedOn: null })
    expect((await enrollmentsOf(s)).filter((e) => e.endsWith('counts'))).toEqual([`${c.name} حديث@2 y1:CLASS counts`])
  })

  it('does not end it while a completed subject is left', async () => {
    const { c, s, hadith } = await inClass('SUBJECT_ONLY')
    await saved(end(hadith, { today: FEBRUARY }))
    expect(await membershipsOf(s)).toEqual([`${c.name} SUBJECT_ONLY ${START}`])
  })
})

describe('undoEnrollment', () => {
  it('gives the same enrollment back, with an audit entry about both actions', async () => {
    const { c, s, fiqh } = await inClass()
    const before = await countingOf(s)
    await saved(end(fiqh))
    const { endActionId } = await db.enrollment.findUniqueOrThrow({ where: { id: fiqh } })
    const { entries } = await entriesOf(() => saved(undo(fiqh, [], '2030-10-02')))
    expect(await countingOf(s)).toEqual(before)
    const action = await db.studentAction.findFirstOrThrow({ where: { studentId: s }, orderBy: { createdAt: 'desc' } })
    const details = {
      actionId: action.id, undoneActionId: endActionId, studentId: s, classId: c.id, offeringId: c.o['فقه@1'],
      enrollmentId: fiqh, date: '2030-10-02', old: { endedOn: TODAY }, warnings: [],
    }
    expect(entries).toEqual([{ userId: admin, action: 'enrollment_restored', details }])
  })

  it('works for a completed subject that was ended late', async () => {
    const { s, fiqh } = await inClass()
    const before = await countingOf(s)
    await saved(insist((confirmed) => end(fiqh, { today: FEBRUARY, endedOn: '2030-12-01', confirmed })))
    await saved(undo(fiqh, [], FEBRUARY))
    expect(await countingOf(s)).toEqual(before)
  })

  it('refuses a subject that the class does not have any more, and accepts it when it is back (12.5)', async () => {
    const { c, fiqh } = await inClass()
    await saved(end(fiqh))
    const link = { classId: c.id, offeringId: c.o['فقه@1'] }
    const old = await db.classSubject.findFirstOrThrow({ where: link })
    await db.classSubject.update({ where: { id: old.id }, data: { removedAt: new Date(`${TODAY}T10:00:00Z`) } })
    expect(await unchanged(() => undo(fiqh))).toEqual({
      success: false, error: 'academics.note.subjectGone', params: { subject: 'فقه' },
    })
    await db.classSubject.create({ data: { ...link, subjectId: old.subjectId, semester: 'FIRST' } })
    expect(codes(await undo(fiqh))).toBe('saved')
  })

  it('gives back a completed subject that was removed from the class before it was ended', async () => {
    const { c, s, fiqh } = await inClass()
    const before = await countingOf(s)
    const removedAt = new Date('2031-02-01T09:00:00Z')
    await db.classSubject.updateMany({ where: { classId: c.id, offeringId: c.o['فقه@1'] }, data: { removedAt } })
    await saved(insist((confirmed) => end(fiqh, { today: FEBRUARY, confirmed })))
    expect(codes(await undo(fiqh, [], FEBRUARY))).toBe('saved')
    expect(await countingOf(s)).toEqual(before)
  })

  it('refuses a subject that the student takes with another class now (12.4)', async () => {
    const { c, s, fiqh } = await inClass()
    await saved(end(fiqh))
    const other = await klass(thisYear, 1, ['فقه@1'], c.o)
    await member(s, other, other.all, TODAY, { kind: 'SUBJECT_ONLY' })
    expect(codes(await unchanged(() => undo(fiqh)))).toBe('academics.alreadyInOffering')
  })

  it('is refused for what has not ended, in a class that was a mistake, and for an unknown ID', async () => {
    const { id, fiqh, hadith } = await inClass()
    expect(codes(await unchanged(() => undo(fiqh)))).toBe('academics.staleData')
    await saved(end(hadith))
    await saved(markAddedByMistake(at(admin, TODAY), { membershipId: id, confirmed: [] }))
    for (const enrollmentId of [fiqh, hadith, NOBODY]) {
      expect(codes(await unchanged(() => undo(enrollmentId)))).toBe('academics.staleData')
    }
  })

  it('warns with W1, W8 and W9', async () => {
    const { s, fiqh } = await inClass()
    await saved(end(fiqh))
    const other = await klass(thisYear, 1, ['فقه@1', 'نحو@1', 'سيرة@1'])
    await member(s, other, other.all, TODAY, { kind: 'SUBJECT_ONLY' })
    await db.user.update({ where: { id: s }, data: { deactivatedAt: new Date() } })
    const { entries } = await entriesOf(() => confirm('W1 W8 W9', (confirmed) => undo(fiqh, confirmed)))
    const warnings = [
      { code: 'W1', params: { count: 4, semester: 'FIRST', subjects: ['سيرة', 'فقه', 'فقه', 'نحو'] } },
      { code: 'W8', params: { subject: 'فقه' } }, { code: 'W9', params: {} },
    ]
    expect(entries).toMatchObject([{ details: { warnings } }])
  })

  it('and the end itself happen once with parallel requests, and not without the audit entry', async () => {
    const { fiqh } = await inClass()
    const once = { saved: 1, 'academics.staleData': 2 }
    expect(tally(await Promise.all([1, 2, 3].map(() => end(fiqh))))).toEqual(once)
    await failsWithItsAuditEntry(at(admin, TODAY), (ctx) =>
      undoEnrollment(ctx, { enrollmentId: fiqh, confirmed: [] })
    )
    expect(tally(await Promise.all([1, 2, 3].map(() => undo(fiqh))))).toEqual(once)
  })
})

describe('the Server Actions', () => {
  let open: string
  let ended: string
  beforeAll(async () => {
    const c = await klass(await year(2026), 1, ['فقه@2', 'حديث@2'])
    const { enrollments } = await member(await user('STUDENT'), c, c.all, '2026-09-01')
    ;[open, ended] = Object.values(enrollments)
    await saved(end(ended, { today: '2026-10-01' }))
  })
  const today = () => new Date().toISOString().slice(0, 10)
  const ending = () => ({ enrollmentId: open, kind: 'LEFT', reason: 'x', endedOn: today(), confirmed: [] })
  const undone = () => ({ enrollmentId: ended, confirmed: [] })

  describe('endEnrollmentAction', () => {
    itIsAnAdminAction(endEnrollmentAction, ending, [
      { enrollmentId: 'x' }, { kind: 'SUBJECT_REMOVED' }, { reason: 'x'.repeat(501) }, { endedOn: 'x' },
      { confirmed: undefined }, { membershipId: NOBODY },
    ])
    it('saves', async () => {
      await logInAs('ADMIN')
      expect(codes(await endEnrollmentAction(ending()))).toBe('saved')
      expect(refresh).toHaveBeenCalledOnce()
    })
  })

  describe('undoEnrollmentAction', () => {
    itIsAnAdminAction(undoEnrollmentAction, undone, [{ enrollmentId: 'x' }, { confirmed: ['x'] }, { reason: 'x' }])
    it('saves', async () => {
      await logInAs('ADMIN')
      expect(codes(await undoEnrollmentAction(undone()))).toBe('saved')
      expect(refresh).toHaveBeenCalledOnce()
    })
  })
})
