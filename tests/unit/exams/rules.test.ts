import { describe, expect, it } from 'vitest'
import {
  checkDates, examState, mergeSettings, missingFor, outsideDays, reachesNextSemester, resultsFrom, validShare, type ExamFacts, type Settings,
} from '@/lib/exams/rules'

const T = (text: string) => new Date(`2026-${text}:00Z`)
const before = (moment: Date) => new Date(moment.getTime() - 1)
const [start, end, now] = [T('11-10T09:00'), T('11-10T12:00'), T('11-01T08:00')]

describe('examState', () => {
  const exam: ExamFacts = {
    type: 'MIDTERM', startsAt: start, endsAt: end, durationMinutes: 60, publishedAt: now, cancelledAt: null,
  }
  it.each<[string, Partial<ExamFacts>, boolean, Date, string]>([
    ['cancelled, whatever else is true', { cancelledAt: now }, true, end, 'CANCELLED'],
    ['a cancelled draft', { cancelledAt: now, publishedAt: null }, false, start, 'CANCELLED'],
    ['not published, also after its time', { publishedAt: null }, false, end, 'DRAFT'],
    ['a draft without dates', { publishedAt: null, startsAt: null, endsAt: null }, false, now, 'DRAFT'],
    ['released, also with a later end', {}, true, start, 'RELEASED'],
    ['just before the start', {}, false, before(start), 'PUBLISHED'],
    ['at the start', {}, false, start, 'RUNNING'],
    ['just before the end', {}, false, before(end), 'RUNNING'],
    ['at the end', {}, false, end, 'ENDED'],
  ])('%s', (_case, data, released, at, state) => {
    expect(examState({ ...exam, ...data }, released, at)).toBe(state)
  })
})

describe('resultsFrom (exam-taking 7.9)', () => {
  const later = T('11-13T12:00')
  it.each<[string, Partial<Parameters<typeof resultsFrom>[0]>, Date]>([
    ['24 hours after the end', {}, T('11-11T12:00')],
    ['at the end of a demo exam', { type: 'DEMO' }, end],
    ['at the end of a later own makeup exam', { endsAt: later }, later],
    ['24 hours after the exam, when the own makeup exam ends before that', { endsAt: T('11-10T15:00') }, T('11-11T12:00')],
    ['after the release: at the end of the own makeup exam', { endsAt: T('11-10T15:00'), released: true }, T('11-10T15:00')],
  ])('%s', (_case, data, moment) => {
    expect(resultsFrom({ type: 'MIDTERM', examEndsAt: end, endsAt: end, released: false, ...data })).toEqual(moment)
  })
})

describe('missingFor', () => {
  const full = { startsAt: start, endsAt: end, durationMinutes: 60 }
  it.each<[string, Partial<typeof full> | Record<string, null>, number, string[]]>([
    ['nothing', {}, 1, []],
    ['the start', { startsAt: null }, 1, ['dates']],
    ['the end', { endsAt: null }, 1, ['dates']],
    ['the duration', { durationMinutes: null }, 1, ['duration']],
    ['all questions', {}, 0, ['questions']],
    ['everything', { startsAt: null, endsAt: null, durationMinutes: null }, 0, ['dates', 'duration', 'questions']],
  ])('finds %s', (_case, data, questions, missing) => {
    expect(missingFor({ ...full, ...data }, questions)).toEqual(missing)
  })
})

describe('checkDates', () => {
  const check = (startsAt: Date | null, endsAt: Date | null, durationMinutes: number | null, endChanged = true, at = now) =>
    checkDates({ startsAt, endsAt, durationMinutes }, endChanged, at)

  it('refuses an end at the start, and accepts one a millisecond later', () => {
    expect(check(start, start, null)).toBe('exams.endBeforeStart')
    expect(check(start, before(start), null)).toBe('exams.endBeforeStart')
    expect(check(before(start), start, null)).toBeNull()
  })

  it('refuses a new end that has passed, but not one that was there before', () => {
    expect(check(start, end, 60, true, end)).toBe('exams.endPassed')
    expect(check(start, end, 60, true, before(end))).toBeNull()
    expect(check(start, end, 60, false, end)).toBeNull()
    expect(check(null, end, null, true, end)).toBe('exams.endPassed')
  })

  it('accepts 1 to 600 whole minutes', () => {
    const late = T('11-20T12:00')
    for (const minutes of [0, -1, 601, 1.5, NaN, Infinity]) expect([minutes, check(start, late, minutes)]).toEqual([minutes, 'exams.durationInvalid'])
    for (const minutes of [1, 600]) expect(check(start, late, minutes)).toBeNull()
    expect(check(null, null, 601)).toBe('exams.durationInvalid')
  })

  it('refuses a duration that is longer than the exam', () => {
    expect(check(start, end, 180)).toBeNull()
    expect(check(start, end, 181)).toBe('exams.durationTooLong')
    expect(check(start, before(end), 180)).toBe('exams.durationTooLong')
    expect(check(start, null, 181)).toBeNull()
  })

  it('shows the first problem of the table', () => {
    expect(check(start, T('10-01T08:00'), 0)).toBe('exams.endBeforeStart')
    expect(check(T('10-01T08:00'), T('10-01T09:00'), 0)).toBe('exams.endPassed')
    expect(check(start, end, 601)).toBe('exams.durationInvalid')
  })
})

describe('mergeSettings', () => {
  const seen: Settings = {
    startsAt: start, endsAt: end, durationMinutes: 60, shuffleQuestions: false, shuffleOptions: false, name: null,
  }
  it('saves only what the user changed', () => {
    expect(mergeSettings(seen, seen, { ...seen, startsAt: new Date(start) })).toEqual({})
    expect(mergeSettings(seen, seen, { ...seen, durationMinutes: 90 })).toEqual({ durationMinutes: 90 })
    expect(mergeSettings(seen, seen, { ...seen, startsAt: null })).toEqual({ startsAt: null })
  })

  it('keeps what another person changed meanwhile', () => {
    const saved = { ...seen, shuffleOptions: true, endsAt: T('11-10T13:00') }
    expect(mergeSettings(saved, seen, { ...seen, durationMinutes: 90 })).toEqual({ durationMinutes: 90 })
  })

  it('refuses two different changes of one setting, but not the same change twice', () => {
    const saved = { ...seen, durationMinutes: 45 }
    expect(mergeSettings(saved, seen, { ...seen, durationMinutes: 90 })).toBeNull()
    expect(mergeSettings(saved, seen, { ...seen, durationMinutes: 45 })).toEqual({})
    expect(mergeSettings({ ...seen, startsAt: null }, seen, { ...seen, startsAt: T('11-10T10:00') })).toBeNull()
  })
})

describe('outsideDays', () => {
  const semester = { start: '2026-09-01', end: '2027-01-15' }
  it('knows the days in Hebron, each one once and in order', () => {
    const days = (startsAt?: string, endsAt?: string) =>
      outsideDays({ startsAt: startsAt === undefined ? undefined : new Date(startsAt), endsAt: endsAt === undefined ? null : new Date(endsAt) }, semester)
    expect(days('2026-08-31T21:00:00Z', '2027-01-15T21:59:00Z')).toEqual([])
    expect(days('2027-01-15T22:00:00Z')).toEqual(['2027-01-16'])
    expect(days('2026-08-31T20:59:00Z', '2027-02-01T08:00:00Z')).toEqual(['2026-08-31', '2027-02-01'])
    expect(days('2027-02-01T08:00:00Z', '2027-02-01T10:00:00Z')).toEqual(['2027-02-01'])
    expect(days()).toEqual([])
  })

  it('an end at midnight belongs to the last day', () => {
    const midnight = new Date('2027-01-15T22:00:00Z')
    expect(outsideDays({ endsAt: midnight }, semester)).toEqual([])
    expect(outsideDays({ endsAt: new Date(midnight.getTime() + 60_000) }, semester)).toEqual(['2027-01-16'])
  })
})

describe('reachesNextSemester', () => {
  it('is false for an end at midnight in Hebron, and true a millisecond later', () => {
    const midnight = new Date('2027-01-31T22:00:00Z')
    expect(reachesNextSemester(midnight, '2027-02-01')).toBe(false)
    expect(reachesNextSemester(new Date(midnight.getTime() + 1), '2027-02-01')).toBe(true)
    expect(reachesNextSemester(new Date('2030-01-01'), null)).toBe(false)
  })
})

describe('validShare', () => {
  it.each(['0.01', '1', '2.5', '33.33', '99.99', '100', '100.00', '100.0'])('accepts %s', (value) => {
    expect(validShare(value)).toBe(true)
  })
  it.each(['', '0', '0.00', '-1', '+1', '100.01', '101', '1.234', '0.001', '1.', '.5', '1e1', ' 1', '1\n', '1,5', '٥', '0x1', 'NaN'])(
    'refuses %j',
    (value) => {
      expect(validShare(value)).toBe(false)
    }
  )
})
