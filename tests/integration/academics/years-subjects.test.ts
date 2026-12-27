import { redirectOf } from '../setup/next-mocks'
import { refresh } from 'next/cache'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createAcademicYearAction, updateAcademicYearAction } from '@/app/actions/academic-years'
import { createSubjectAction, updateSubjectAction } from '@/app/actions/subjects'
import {
  createAcademicYear, createSubject, newYearDates, updateAcademicYear, updateSubject, yearName, type YearDates,
} from '@/lib/academics'
import { fromColumn } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { loadClasses } from '@/lib/db/queries/academic-state'
import { logInAs } from '../setup/log-in'
import { itIsAnAdminAction } from './action-checks'
import {
  at, codes, confirm, entriesOf, everything, failsWithItsAuditEntry, klass, member, unchanged, user, year,
} from './world'

let admin: string
beforeAll(async () => {
  admin = await user('ADMIN')
})
const today = () => at(admin, '2030-10-01')

/** Like year() in world.ts */
const datesOf = (start: number, other: Partial<YearDates> = {}): YearDates => ({
  startDate: `${start}-09-01`,
  endDate: `${start + 1}-06-30`,
  semester1Start: `${start}-09-01`,
  semester1End: `${start + 1}-01-15`,
  semester2Start: `${start + 1}-02-01`,
  semester2End: `${start + 1}-06-30`,
  ...other,
})

describe('the form for a new year', () => {
  const filled = (start: number) => ({
    startDate: `${start}-09-01`,
    endDate: `${start + 1}-06-30`,
    semester1Start: `${start}-09-01`,
    semester2End: `${start + 1}-06-30`,
  })

  it.each([
    ['in the year', '2027-03-01', 2026],
    ['on its last day', '2027-06-30', 2026],
    ['in the summer', '2027-07-01', 2027],
    ['on the last day of the summer', '2027-08-31', 2027],
    ['on its first day', '2027-09-01', 2027],
    ['in December', '2027-12-31', 2027],
  ])('has the year that contains today or starts next, without an earlier year: %s', (_case, day, start) => {
    expect(newYearDates([], day)).toEqual(filled(start))
  })

  it.each([
    ['the usual year', ['2028-06-30', '2029-06-30', '2027-06-30'], 2029],
    ['a year that ends in September', ['2029-09-01'], 2030],
    ['a year that ends in August', ['2029-08-31'], 2029],
    ['a past year', ['2020-06-30'], 2020],
  ])('follows the latest year: %s', (_case, ends, start) => {
    expect(newYearDates(ends.map((endDate) => ({ endDate })), '2027-03-01')).toEqual(filled(start))
  })

  it('names a year from its two calendar years', () => {
    expect(yearName(datesOf(2026))).toBe('2026-2027')
    expect(yearName({ startDate: '2026-01-10', endDate: '2026-11-30' })).toBe('2026-2026')
  })
})

describe('createAcademicYear', () => {
  it('saves the year with its two semesters and one audit entry', async () => {
    const { data, entries } = await entriesOf(() => createAcademicYear(today(), datesOf(2030)))
    expect(data).toEqual({ success: true, data: { id: expect.any(String) } })
    const { id } = (data as { data: { id: string } }).data
    const row = await db.academicYear.findUniqueOrThrow({ where: { id } })
    expect(fromColumn(row.semester1Start)).toBe('2030-09-01')
    expect(fromColumn(row.semester1End)).toBe('2031-01-15')
    expect(fromColumn(row.semester2Start)).toBe('2031-02-01')
    expect(fromColumn(row.semester2End)).toBe('2031-06-30')
    expect(entries).toEqual([
      { userId: admin, action: 'academic_year_created', details: { academicYearId: id, new: datesOf(2030) } },
    ])
  })

  it.each<[string, Partial<YearDates>, string, string]>([
    ['a year that ends on its first day', { endDate: '2040-09-01' }, 'endBeforeStart', 'endDate'],
    ['a year that ends before it starts', { endDate: '2039-06-30' }, 'endBeforeStart', 'endDate'],
    ['semester 1 of one day', { semester1End: '2040-09-01' }, 'endBeforeStart', 'semester1End'],
    ['semester 2 that ends before it starts', { semester2End: '2041-01-20' }, 'endBeforeStart', 'semester2End'],
    ['semester 1 before the year', { semester1Start: '2040-08-31' }, 'semesterOutsideYear', 'semester1Start'],
    ['semester 1 after the year', { semester1End: '2041-07-01' }, 'semesterOutsideYear', 'semester1End'],
    ['semester 2 after the year', { semester2End: '2041-07-01' }, 'semesterOutsideYear', 'semester2End'],
    ['semester 2 before the year', { semester2Start: '2040-08-01' }, 'semesterOutsideYear', 'semester2Start'],
    ['semesters that share a day', { semester2Start: '2041-01-15' }, 'semestersOverlap', 'semester2Start'],
    ['semesters in the wrong order', { semester2Start: '2040-12-01' }, 'semestersOverlap', 'semester2Start'],
  ])('refuses %s', async (_case, wrong, error, field) => {
    const outcome = await unchanged(() => createAcademicYear(today(), datesOf(2040, wrong)))
    expect(outcome).toEqual({ success: false, error: `academics.${error}`, field })
  })

  it('accepts semesters that follow each other, and that are shorter than the year', async () => {
    const dates = datesOf(2042, { semester1Start: '2042-09-10', semester2Start: '2043-01-16', semester2End: '2043-06-01' })
    expect(codes(await createAcademicYear(today(), dates))).toBe('saved')
  })

  it('has the pass mark of the year before it, also when the years are created out of order (grades 5.8)', async () => {
    const create = async (start: number) => {
      const outcome = await createAcademicYear(today(), datesOf(start))
      if (!outcome.success) throw new Error(codes(outcome))
      return outcome.data.id
    }
    const passMark = async (id: string) => (await db.academicYear.findUniqueOrThrow({ where: { id } })).passMark
    const set = (id: string, value: number) => db.academicYear.update({ where: { id }, data: { passMark: value } })
    // Long before the years of the other tests
    const first = await create(1990)
    expect(await passMark(first)).toBe(60)
    await set(first, 55)
    const later = await create(1994)
    expect(await passMark(later)).toBe(55)
    await set(later, 70)
    expect(await passMark(await create(1992))).toBe(55) // Not the one that was created last
    expect(await passMark(await create(1995))).toBe(70)
    expect(await passMark(await create(1988))).toBe(60) // No year before it
    expect([await passMark(first), await passMark(later)]).toEqual([55, 70])
  })

  describe('next to the year 2044-2045', () => {
    beforeAll(() => year(2044))

    it.each<[string, YearDates]>([
      ['the same dates', datesOf(2044)],
      ['only the last day', datesOf(2045, { startDate: '2045-06-30' })],
      ['only the first day', datesOf(2043, { endDate: '2044-09-01' })],
      ['every day, around it', datesOf(2044, { startDate: '2044-08-01', endDate: '2045-07-31' })],
      ['a few days inside it', datesOf(2044, {
        startDate: '2044-10-01', semester1Start: '2044-10-01', endDate: '2045-05-31', semester2End: '2045-05-31',
      })],
    ])('refuses a year that shares with it %s', async (_case, dates) => {
      const outcome = await unchanged(() => createAcademicYear(today(), dates))
      expect(outcome).toEqual({ success: false, error: 'academics.yearsOverlap', field: 'startDate' })
    })

    it('accepts the years directly before and after it', async () => {
      expect(codes(await createAcademicYear(today(), datesOf(2043, { endDate: '2044-08-31' })))).toBe('saved')
      expect(codes(await createAcademicYear(today(), datesOf(2045, { startDate: '2045-07-01' })))).toBe('saved')
    })
  })

  it('saves one of two equal requests at the same time', async () => {
    const run = () => createAcademicYear(today(), datesOf(2046))
    expect((await Promise.all([run(), run()])).map(codes).sort()).toEqual(['academics.yearsOverlap', 'saved'])
  })

  it('saves nothing without its audit entry', () =>
    failsWithItsAuditEntry(today(), (ctx) => createAcademicYear(ctx, datesOf(2048))))
})

// A zero-width sign or only signs would look like an empty name on every page
it.each(['\u200c', '\u200d \u2060', '\u00ad', '. -'])('a subject needs a name that can be read: %j', async (name) => {
  const required = { success: false, error: 'academics.subjectNameRequired', field: 'name' }
  expect(await unchanged(() => createSubject(today(), { name }))).toEqual(required)
  const { id } = await db.subject.create({ data: { name: `مادة ${JSON.stringify(name)}` } })
  expect(await unchanged(() => updateSubject(today(), { id, name }))).toEqual(required)
})

describe('updateAcademicYear', () => {
  // Two admins have the same page open (20.13)
  it('saves nothing when another admin has changed the dates since the page was opened', async () => {
    const id = await year(2080)
    const shown = datesOf(2080)
    const save = (dates: YearDates) => updateAcademicYear(today(), { id, ...dates, shown, confirmed: [] })
    const changed = datesOf(2080, { semester1End: '2081-01-10' })
    expect(codes(await save(changed))).toBe('saved')
    // The old page would bring the first end of semester 1 back
    const old = datesOf(2080, { endDate: '2081-07-05' })
    expect(codes(await unchanged(() => save(old)))).toBe('academics.staleData')
    // The same request twice is no mistake
    expect(codes(await unchanged(() => save(changed)))).toBe('saved')
  })

  const change = (id: string, dates: YearDates, confirmed: string[] = []) =>
    updateAcademicYear(today(), { id, ...dates, confirmed })

  it('needs no warning without enrollments, and records only what changed', async () => {
    const id = await year(2050)
    const { data, entries } = await entriesOf(() => change(id, datesOf(2050, { semester1End: '2051-01-20' })))
    expect(codes(data)).toBe('saved')
    expect(entries).toEqual([
      {
        userId: admin,
        action: 'academic_year_updated',
        details: {
          academicYearId: id,
          old: { semester1End: '2051-01-15' },
          new: { semester1End: '2051-01-20' },
          warnings: [],
        },
      },
    ])
  })

  it('checks the dates like a new year, but not against itself', async () => {
    const id = await year(2052)
    await year(2053)
    const bad: [Partial<YearDates>, string][] = [
      [{ endDate: '2052-09-01' }, 'academics.endBeforeStart'],
      [{ semester2End: '2053-07-01' }, 'academics.semesterOutsideYear'],
      [{ semester2Start: '2053-01-15' }, 'academics.semestersOverlap'],
      [{ endDate: '2053-09-01' }, 'academics.yearsOverlap'],
    ]
    for (const [wrong, error] of bad) {
      expect(codes(await unchanged(() => change(id, datesOf(2052, wrong))))).toBe(error)
    }
    expect(codes(await change(id, datesOf(2052, { endDate: '2053-08-31' })))).toBe('saved')
  })

  it('saves nothing when nothing changes, and answers that the year is gone for a wrong ID', async () => {
    const id = await year(2054)
    expect(codes(await unchanged(() => change(id, datesOf(2054))))).toBe('saved')
    const nobody = '00000000-0000-4000-8000-000000000000'
    expect(codes(await unchanged(() => change(nobody, datesOf(2056))))).toBe('academics.staleData')
  })

  it('warns with each student once, and only for the semesters that change', async () => {
    const id = await year(2058)
    const c = await klass(id, 1, ['فقه@1', 'تفسير@1', 'فقه@2'])
    const [both, first, ended] = [await user('STUDENT'), await user('STUDENT'), await user('STUDENT')]
    await member(both, c, c.all, '2058-09-01')
    await member(first, c, [c.o['فقه@1']], '2058-09-01')
    await member(ended, c, [c.o['فقه@2']], '2058-09-01', { leftOn: '2058-10-01' })

    const warned = async (other: Partial<YearDates>) => {
      const outcome = await unchanged(() => change(id, datesOf(2058, other)))
      return outcome.success ? 'saved' : 'warnings' in outcome ? outcome.warnings.map((g) => g.warnings) : outcome.error
    }
    const w7 = (count: number) => [[{ code: 'W7', params: { count } }]]
    expect(await warned({ semester1End: '2059-01-10' })).toEqual(w7(2)) // Three enrollments of two students
    expect(await warned({ semester2Start: '2059-02-10' })).toEqual(w7(1))
    expect(await warned({ endDate: '2059-07-10' })).toEqual(w7(2)) // The year concerns both semesters

    // Nothing else changes, not even what is completed now (2.11)
    const before = await everything()
    const dates = datesOf(2058, { semester1End: '2058-12-01' })
    await confirm('W7', (confirmed) => change(id, dates, confirmed))
    const { years: _years, audit, ...rest } = await everything()
    const { years: _yearsBefore, audit: auditBefore, ...restBefore } = before
    expect(rest).toEqual(restBefore)
    expect(audit).toHaveLength(auditBefore.length + 1)
    const entry = audit.find((row) => !auditBefore.some(({ id: old }) => old === row.id))
    expect(entry?.details).toMatchObject({ warnings: [{ code: 'W7', params: { count: 2 } }] })
  })

  it('does not accept a confirmation for an older number', async () => {
    const id = await year(2060)
    const c = await klass(id, 1, ['فقه@1'])
    await member(await user('STUDENT'), c, c.all, '2060-09-01')
    const dates = datesOf(2060, { semester1End: '2061-01-10' })
    const seen = await change(id, dates)
    if (seen.success || !('warnings' in seen)) throw new Error('no warning')
    await member(await user('STUDENT'), c, c.all, '2060-09-01')
    const confirmed = seen.warnings.map((group) => group.fingerprint)
    const outcome = await unchanged(() => change(id, dates, confirmed))
    expect(outcome).toMatchObject({ warnings: [{ warnings: [{ code: 'W7', params: { count: 2 } }] }] })
  })

  it('saves nothing without its audit entry', async () => {
    const id = await year(2062)
    const dates = datesOf(2062, { semester1End: '2063-01-10' })
    await failsWithItsAuditEntry(today(), (ctx) => updateAcademicYear(ctx, { id, ...dates, confirmed: [] }))
  })

  it('refuses two years that would overlap when they are changed at the same time', async () => {
    const [a, b] = [await year(2064), await year(2065)]
    const outcomes = await Promise.all([
      change(a, datesOf(2064, { endDate: '2065-08-10' })),
      change(b, datesOf(2065, { startDate: '2065-08-05' })),
    ])
    expect(outcomes.map(codes).sort()).toEqual(['academics.yearsOverlap', 'saved'])
  })
})

describe('createSubject', () => {
  it('saves the name with single spaces and one audit entry', async () => {
    const { data, entries } = await entriesOf(() => createSubject(today(), { name: '  علوم \n  القرآن ' }))
    const { id } = (data as { data: { id: string } }).data
    expect(await db.subject.findUnique({ where: { id } })).toMatchObject({ name: 'علوم القرآن', stoppedAt: null })
    const details = { subjectId: id, new: { name: 'علوم القرآن' } }
    expect(entries).toEqual([{ userId: admin, action: 'subject_created', details }])
  })

  it.each(['', '   ', '\n\t', '\u200f'])('refuses an empty name: %j', async (name) => {
    const outcome = await unchanged(() => createSubject(today(), { name }))
    expect(outcome).toEqual({ success: false, error: 'academics.subjectNameRequired', field: 'name' })
  })

  it('refuses a name that exists, ignoring extra spaces, also when it was stopped or sent twice', async () => {
    const created = await createSubject(today(), { name: 'أصول الفقه' })
    const taken = { success: false, error: 'academics.subjectNameTaken', field: 'name' }
    expect(await unchanged(() => createSubject(today(), { name: 'أصول الفقه' }))).toEqual(taken)
    await updateSubject(today(), { id: (created as { data: { id: string } }).data.id, stopped: true })
    expect(await unchanged(() => createSubject(today(), { name: ' أصول   الفقه ' }))).toEqual(taken)

    const run = () => createSubject(today(), { name: 'السيرة' })
    expect((await Promise.all([run(), run()])).map(codes).sort()).toEqual(['academics.subjectNameTaken', 'saved'])
  })

  it('saves nothing without its audit entry', () =>
    failsWithItsAuditEntry(today(), (ctx) => createSubject(ctx, { name: 'النحو' })))
})

describe('updateSubject', () => {
  const create = async (name: string) =>
    ((await createSubject(today(), { name })) as { data: { id: string } }).data.id

  it('gives past classes the new name', async () => {
    const past = await klass(await year(2020), 1, ['مادة قديمة@1'])
    const { id } = await db.subject.findUniqueOrThrow({ where: { name: 'مادة قديمة' } })
    const { data, entries } = await entriesOf(() => updateSubject(today(), { id, name: ' مادة  جديدة ' }))
    expect(codes(data)).toBe('saved')
    const state = (await loadClasses(db, [past.id])).get(past.id)!
    expect(state.links.map(({ offering }) => offering.subject)).toEqual(['مادة جديدة'])
    const details = { subjectId: id, old: { name: 'مادة قديمة' }, new: { name: 'مادة جديدة' } }
    expect(entries).toEqual([{ userId: admin, action: 'subject_updated', details }])
  })

  it('stops a subject and makes it available again, without a change of classes', async () => {
    const c = await klass(await year(2022), 1, ['بلاغة@1'])
    const { id } = await db.subject.findUniqueOrThrow({ where: { name: 'بلاغة' } })
    const links = await db.classSubject.findMany({ where: { classId: c.id } })

    const stop = () => updateSubject(today(), { id, stopped: true })
    const first = await entriesOf(stop)
    const details = { subjectId: id, old: { stopped: false }, new: { stopped: true } }
    expect(first.entries).toEqual([{ userId: admin, action: 'subject_updated', details }])
    const { stoppedAt } = await db.subject.findUniqueOrThrow({ where: { id } })
    expect(stoppedAt?.toISOString()).toMatch(/^2030-10-01T/)
    expect(codes(await unchanged(stop))).toBe('saved') // The same request twice

    const later = at(admin, '2030-11-01')
    expect((await entriesOf(() => updateSubject(later, { id, name: 'البلاغة' }))).entries).toHaveLength(1)
    expect(await db.subject.findUnique({ where: { id } })).toMatchObject({ stoppedAt }) // Still stopped since then

    const again = await entriesOf(() => updateSubject(today(), { id, stopped: false }))
    const back = { subjectId: id, old: { stopped: true }, new: { stopped: false } }
    expect(again.entries).toEqual([{ userId: admin, action: 'subject_updated', details: back }])
    expect(await db.subject.findUnique({ where: { id } })).toMatchObject({ stoppedAt: null, name: 'البلاغة' })
    expect(await db.classSubject.findMany({ where: { classId: c.id } })).toEqual(links)
  })

  it('refuses an empty name, a taken one and a wrong ID', async () => {
    const [id] = [await create('العقيدة'), await create('التجويد')]
    const rename = (name: string, subjectId = id) =>
      unchanged(() => updateSubject(today(), { id: subjectId, name }))
    expect(await rename('  ')).toEqual({ success: false, error: 'academics.subjectNameRequired', field: 'name' })
    expect(await rename(' التجويد')).toEqual({ success: false, error: 'academics.subjectNameTaken', field: 'name' })
    expect(codes(await rename('العقيدة  '))).toBe('saved') // Its own name: nothing changes
    expect(codes(await rename('x', '00000000-0000-4000-8000-000000000000'))).toBe('academics.staleData')
  })

  it('saves nothing when another admin has changed the same value since the page was opened (20.13)', async () => {
    const id = await create('المواريث')
    const shown = { name: 'المواريث', stopped: false }
    expect(codes(await updateSubject(today(), { id, name: 'الفرائض', shown }))).toBe('saved')
    const old = () => updateSubject(today(), { id, name: 'علم المواريث', shown })
    expect(await unchanged(old)).toEqual({ success: false, error: 'academics.staleData', field: undefined })
    // Only what this change replaces is compared, and the same name again is no change
    expect(codes(await unchanged(() => updateSubject(today(), { id, name: 'الفرائض', shown })))).toBe('saved')
    expect(codes(await updateSubject(today(), { id, stopped: true, shown }))).toBe('saved')
    // Two old pages at the same time: only one name is saved
    const now = { name: 'الفرائض', stopped: true }
    const both = await Promise.all(['فرائض ١', 'فرائض ٢'].map((name) => updateSubject(today(), { id, name, shown: now })))
    expect(both.map(codes).sort()).toEqual(['academics.staleData', 'saved'])
  })

  it('gives one of two subjects a name that both ask for at the same time', async () => {
    const ids = [await create('أ'), await create('ب')]
    const outcomes = await Promise.all(ids.map((id) => updateSubject(today(), { id, name: 'الحديث الشريف' })))
    expect(outcomes.map(codes).sort()).toEqual(['academics.subjectNameTaken', 'saved'])
  })

  it('saves nothing without its audit entry', async () => {
    const id = await create('الصرف')
    await failsWithItsAuditEntry(today(), (ctx) => updateSubject(ctx, { id, name: 'صرف', stopped: true }))
  })
})

describe('Server Actions', () => {
  const ID = '00000000-0000-4000-8000-000000000000'
  const badDates = [
    { startDate: '2070-13-01' }, { endDate: '30/06/2071' }, { semester1End: '' }, { startDate: '0202-09-01' },
    { semester2Start: null },
  ]

  describe('createAcademicYearAction', () => {
    itIsAnAdminAction(createAcademicYearAction, () => datesOf(2070), [...badDates, { id: ID }])

    it('saves, with the person and address of the session, and goes to the new year', async () => {
      vi.stubEnv('TRUSTED_IP_HEADER', 'x-real-ip')
      const { id, ipAddress } = await logInAs('ADMIN')
      const path = await redirectOf(() => createAcademicYearAction(datesOf(2070)))
      const row = await db.academicYear.findFirstOrThrow({ where: { startDate: new Date('2070-09-01') } })
      expect(path).toBe(`/admin/academic-years/${row.id}`)
      const entry = await db.auditLog.findFirst({ where: { userId: id } })
      expect(entry).toMatchObject({ action: 'academic_year_created', ipAddress })
      vi.unstubAllEnvs()
    })

    it('stays on the page with an error', async () => {
      await logInAs('ADMIN')
      const outcome = await createAcademicYearAction(datesOf(2072, { endDate: '2072-09-01' }))
      expect(outcome).toEqual({ success: false, error: 'academics.endBeforeStart', field: 'endDate' })
    })
  })

  describe('updateAcademicYearAction', () => {
    const valid = () => ({ id: ID, ...datesOf(2074), shown: datesOf(2074), confirmed: [] })
    const wrong = [...badDates, { id: 'x' }, { confirmed: ['x'] }, { confirmed: undefined }, { shown: undefined }]
    itIsAnAdminAction(updateAcademicYearAction, valid, wrong)

    it('saves and refreshes the page', async () => {
      const id = await year(2074)
      await logInAs('ADMIN')
      const input = { id, ...datesOf(2074, { semester1End: '2075-01-10' }), shown: datesOf(2074), confirmed: [] }
      expect(codes(await updateAcademicYearAction(input))).toBe('saved')
      expect(refresh).toHaveBeenCalledTimes(1)
    })
  })

  describe('createSubjectAction', () => {
    itIsAnAdminAction(createSubjectAction, () => ({ name: 'مادة' }), [{ name: 5 }, { name: 'x'.repeat(101) }])

    it('saves and refreshes the page', async () => {
      await logInAs('ADMIN')
      expect(codes(await createSubjectAction({ name: 'المصطلح' }))).toBe('saved')
      expect(refresh).toHaveBeenCalledTimes(1)
      expect(await createSubjectAction({ name: '' })).toMatchObject({ error: 'academics.subjectNameRequired' })
    })

    it('says that the site is busy after an unexpected failure, and logs no input', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      vi.stubEnv('TRUSTED_IP_HEADER', 'x-real-ip')
      await logInAs('ADMIN')
      const broken = vi.spyOn(db, '$transaction').mockRejectedValueOnce(new Error('سر'))
      const outcome = await unchanged(() => createSubjectAction({ name: 'مادة خاصة' }))
      expect(outcome).toEqual({ success: false, error: 'auth.busy', field: undefined })
      expect(broken).toHaveBeenCalled()
      expect(log).toHaveBeenCalledTimes(1)
      expect(String(log.mock.calls[0])).not.toMatch(/سر|خاصة/)
      vi.restoreAllMocks()
      vi.unstubAllEnvs()
    })
  })

  describe('updateSubjectAction', () => {
    const shown = { name: 'المصطلح', stopped: false }
    const valid = () => ({ id: ID, stopped: true, shown })
    itIsAnAdminAction(updateSubjectAction, valid, [{ shown: undefined }, { shown: { name: 'x' } }, { id: 'x' }, { stopped: 'yes' }, { stoppedAt: null }, { name: null }])

    it('saves and refreshes the page', async () => {
      const { id } = await db.subject.findUniqueOrThrow({ where: { name: 'المصطلح' } })
      await logInAs('ADMIN')
      expect(codes(await updateSubjectAction({ id, stopped: true, shown }))).toBe('saved')
      expect(refresh).toHaveBeenCalledTimes(1)
    })
  })
})
