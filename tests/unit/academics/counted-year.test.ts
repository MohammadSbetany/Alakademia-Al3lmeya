import { describe, expect, it } from 'vitest'
import { countedYear, earlierEnrollments, leftOutSubjects } from '@/lib/academics/rules'
import type { ClassState, StudentState } from '@/lib/academics/state'
import {
  buildClass,
  buildEnrollment,
  buildLink,
  buildMembership,
  buildOffering,
  buildStudent,
  buildYear,
} from './build-state'

const [year1, year2, year3] = [buildYear(2030), buildYear(2031), buildYear(2032)]
const TODAY = '2032-10-01' // In semester 1 of year3
const at = (moment: string) => new Date(moment)

const STAYED = { result: 'STAYED', resultAt: at('2031-06-30T09:00:00Z') } as const
const PASSED = { result: 'PASSED', resultAt: at('2032-06-30T09:00:00Z') } as const
const ENDED = { endedOn: '2030-12-01', endActionId: 'end' }
const LEFT = { ...ENDED, endKind: 'LEFT' } as const
const mainOf = (c: ClassState) => ({ classId: c.id, studyYear: c.studyYear, kind: 'MAIN' as const })
const singleOf = (c: ClassState) => ({ ...mainOf(c), kind: 'SUBJECT_ONLY' as const })
const subjects = (s: StudentState, except?: string) => leftOutSubjects(s, except).map((l) => l.subject)

describe('a repeat (10.2)', () => {
  const a = buildClass(1, year1, ['fiqh@1'])
  const b = buildClass(2, year2, ['fiqh@2'])
  const [ma, mb] = [buildMembership(a, STAYED), buildMembership(b, PASSED)]
  const again = buildOffering('fiqh@1', year3)

  it('takes the year of the first completed enrollment, and lists all of them in order', () => {
    const first = buildEnrollment(ma, a.o['fiqh@1'])
    const second = buildEnrollment(mb, b.o['fiqh@2'], { countedStudyYear: 1, countedYearSource: 'REPEAT' })
    const student = buildStudent([mb, ma], [second, first])
    expect(earlierEnrollments(student, again, TODAY)).toEqual([first, second])
    const c = buildClass(4, year3)
    expect(countedYear(student, again, mainOf(c), TODAY)).toEqual({ year: 1, source: 'REPEAT' })
    expect(countedYear(student, again, singleOf(c), TODAY)).toEqual({ year: 1, source: 'REPEAT' })
  })

  it('is not made by a subject that ended early, or by a mistake', () => {
    const c = buildClass(2, year3)
    for (const m of [ma, buildMembership(a, LEFT), buildMembership(a, { mistakeActionId: 'mistake' })]) {
      const student = buildStudent([m], [buildEnrollment(m, a.o['fiqh@1'], ENDED)])
      expect(earlierEnrollments(student, again, TODAY)).toEqual([])
      expect(countedYear(student, again, mainOf(c), TODAY)?.source).not.toBe('REPEAT')
    }
  })

  it('is not made by the same or a later semester, or while the earlier one is still running', () => {
    const open = buildMembership(a)
    const student = buildStudent([open], [buildEnrollment(open, a.o['fiqh@1'])])
    expect(earlierEnrollments(student, buildOffering('fiqh@1', year1), TODAY)).toEqual([])
    expect(earlierEnrollments(student, buildOffering('fiqh@2', year1), '2031-01-15')).toEqual([])
    expect(earlierEnrollments(student, buildOffering('fiqh@2', year1), '2031-01-16')).toHaveLength(1)
    const later = buildMembership(b, PASSED)
    const taken = buildStudent([later], [buildEnrollment(later, b.o['fiqh@2'])])
    expect(earlierEnrollments(taken, buildOffering('fiqh@1', year1), TODAY)).toEqual([])
  })
})

describe('left-out subjects (10.8 to 10.10)', () => {
  const a = buildClass(1, year1, ['fiqh@1', 'tafsir@1', 'hadith@2'])
  const b = buildClass(1, year2, ['fiqh@1', 'tafsir@1'])

  it('are the subjects of a main class without a counting enrollment', () => {
    const m = buildMembership(a)
    expect(leftOutSubjects(buildStudent([m], [buildEnrollment(m, a.o['fiqh@1'])]))).toEqual([
      { subjectId: 'subject-tafsir', subject: 'tafsir', studyYear: 1, semester: 'FIRST', classId: a.id, className: a.name },
      { subjectId: 'subject-hadith', subject: 'hadith', studyYear: 1, semester: 'SECOND', classId: a.id, className: a.name },
    ])
  })

  it('are listed once, from the first class', () => {
    const [ma, mb] = [buildMembership(a, STAYED), buildMembership(b)]
    const student = buildStudent([mb, ma], [buildEnrollment(ma, a.o['fiqh@1']), buildEnrollment(ma, a.o['hadith@2'])])
    expect(leftOutSubjects(student).map((l) => [l.subject, l.classId])).toEqual([['tafsir', a.id]])
  })

  it('do not contain a subject that the student took with any other class (15.11)', () => {
    const [ma, mb] = [buildMembership(a, STAYED), buildMembership(b, { kind: 'SUBJECT_ONLY' })]
    const taken = [buildEnrollment(ma, a.o['fiqh@1']), buildEnrollment(mb, b.o['tafsir@1'])]
    expect(subjects(buildStudent([ma, mb], taken))).toEqual(['hadith'])
    // When this enrollment itself is judged, the subject is still left out
    expect(subjects(buildStudent([ma, mb], taken), taken[1].id)).toEqual(['tafsir', 'hadith'])
  })

  it('contain a subject again when its enrollment ended early', () => {
    const m = buildMembership(a)
    const ended = buildEnrollment(m, a.o['fiqh@1'], ENDED)
    expect(subjects(buildStudent([m], [ended]))).toEqual(['fiqh', 'tafsir', 'hadith'])
  })

  it('do not come from a class that the student left, a mistake or single subjects', () => {
    const memberships = [
      buildMembership(a, LEFT),
      buildMembership(a, { ...LEFT, ...STAYED }), // A result after leaving
      buildMembership(a, { mistakeActionId: 'mistake' }),
      buildMembership(a, { kind: 'SUBJECT_ONLY' }),
    ]
    for (const m of memberships) expect(subjects(buildStudent([m]))).toEqual([])
  })

  it('do not contain a subject that was removed from the class', () => {
    const removed = buildLink(a.o['tafsir@1'], { removedAt: at('2030-10-01T09:00:00Z') })
    expect(subjects(buildStudent([buildMembership({ ...a, links: [removed] })]))).toEqual([])
    // Removed and added again
    const both = { ...a, links: [removed, buildLink(a.o['tafsir@1'], { addedAt: at('2030-10-02T09:00:00Z') })] }
    expect(subjects(buildStudent([buildMembership(both)]))).toEqual(['tafsir'])
  })

  it('do not contain a subject that was added after the result, also on the same day', () => {
    const add = (addedAt: string) => ({ ...a, links: [buildLink(a.o['fiqh@1'], { addedAt: at(addedAt) })] })
    const leftOut = (addedAt: string, result: object) => subjects(buildStudent([buildMembership(add(addedAt), result)]))
    expect(leftOut('2031-06-30T08:59:59Z', STAYED)).toEqual(['fiqh'])
    expect(leftOut('2031-06-30T09:00:01Z', STAYED)).toEqual([])
    expect(leftOut('2031-07-15T09:00:00Z', STAYED)).toEqual([])
    // Admin withdrew the result, so the student is in the class again
    expect(leftOut('2031-07-15T09:00:00Z', {})).toEqual(['fiqh'])
  })
})

describe('the counted study year', () => {
  const a = buildClass(1, year1, ['fiqh@1', 'tafsir@1'])
  const ma = buildMembership(a, STAYED)
  const student = buildStudent([ma], [buildEnrollment(ma, a.o['fiqh@1'])])
  const second = buildClass(2, year3, ['nahw@1', 'tafsir@1'])

  it('is the year of the class for a main membership (10.4)', () => {
    expect(countedYear(student, second.o['nahw@1'], mainOf(second), TODAY)).toEqual({ year: 2, source: 'CLASS' })
    const inA = buildStudent([buildMembership(a)])
    expect(countedYear(inA, a.o['tafsir@1'], mainOf(a), '2030-10-01')).toEqual({ year: 1, source: 'CLASS' })
  })

  it('is the year where the subject was left out (10.3)', () => {
    const LEFT_OUT = { year: 1, source: 'LEFT_OUT' }
    expect(countedYear(student, second.o['tafsir@1'], mainOf(second), TODAY)).toEqual(LEFT_OUT)
    expect(countedYear(student, second.o['tafsir@1'], singleOf(second), TODAY)).toEqual(LEFT_OUT)
    // Also as a single subject with the same class
    expect(countedYear(student, a.o['tafsir@1'], singleOf(a), TODAY)).toEqual(LEFT_OUT)
  })

  it('must be chosen by admin for another single subject (10.5)', () => {
    expect(countedYear(student, second.o['nahw@1'], singleOf(second), TODAY)).toBeNull()
  })

  it('prefers a repeat to a left-out subject', () => {
    // Taken in study year 1, and a subject of the class of study year 2 that the student did not take there
    const b = buildClass(2, year2, ['fiqh@1'])
    const both = { ...student, memberships: [ma, buildMembership(b, PASSED)] }
    const again = buildOffering('fiqh@1', year3)
    expect(countedYear(both, again, mainOf(second), TODAY)).toEqual({ year: 1, source: 'REPEAT' })
  })

  it('is calculated without the enrollment itself when it exists already (10.6)', () => {
    const m = buildMembership(second, { kind: 'SUBJECT_ONLY' })
    const own = buildEnrollment(m, second.o['tafsir@1'], { countedStudyYear: 4, countedYearSource: 'ADMIN' })
    const taking = { ...student, memberships: [ma, m], enrollments: [...student.enrollments, own] }
    const expected = countedYear(taking, own.offering, singleOf(second), TODAY, own.id)
    expect(expected).toEqual({ year: 1, source: 'LEFT_OUT' })
  })

  it('ignores a class that was marked as a mistake (12.12)', () => {
    const wrong = buildMembership(a, { ...STAYED, mistakeActionId: 'mistake' })
    const ended = buildEnrollment(wrong, a.o['fiqh@1'], ENDED)
    const s = buildStudent([wrong], [ended])
    for (const key of ['fiqh@1', 'tafsir@1']) {
      const offering = buildOffering(key, year3)
      expect(countedYear(s, offering, mainOf(second), TODAY)).toEqual({ year: 2, source: 'CLASS' })
    }
  })
})
