import { describe, expect, it } from 'vitest'
import {
  classLabel,
  endingWith,
  enrollmentStatus,
  isOpen,
  latestMain,
  membershipStatus,
  needsYear3Recitation,
  openMain,
  semesterEnded,
  startDayAllowed,
  subjectWarnings,
} from '@/lib/academics/rules'
import type { MembershipState, StudyYear } from '@/lib/academics/state'
import { buildClass, buildEnrollment, buildMembership, buildOffering, buildStudent, buildYear } from './build-state'

const year = buildYear(2030) // Semester 1 ends on 2031-01-15, semester 2 on 2031-06-30
const at = (day: string) => new Date(`${day}T09:00:00Z`)
const LEFT = { endedOn: '2030-12-01', endKind: 'LEFT', endActionId: 'end' } as const
const PASSED = { result: 'PASSED', resultAt: at('2031-06-30') } as const
const STAYED = { result: 'STAYED', resultAt: at('2031-06-30') } as const
const MISTAKE = { mistakeActionId: 'mistake' }

describe('the status of a membership (17.1)', () => {
  const c = buildClass(1, year)

  it.each<[string, Partial<MembershipState>, string]>([
    ['open, without a result', {}, 'CURRENT'],
    ['moves up', PASSED, 'PASSED'],
    ['stays', STAYED, 'STAYED'],
    ['left', LEFT, 'LEFT'],
    ['removed', { ...LEFT, endKind: 'REMOVED' }, 'LEFT'],
    ['transferred', { ...LEFT, endKind: 'TRANSFERRED' }, 'LEFT'],
    ['moves up, recorded after leaving', { ...LEFT, ...PASSED }, 'PASSED'],
    ['stays, recorded after leaving', { ...LEFT, ...STAYED }, 'STAYED'],
    ['added by mistake', MISTAKE, 'MISTAKE'],
    ['added by mistake, after leaving with a result', { ...LEFT, ...PASSED, ...MISTAKE }, 'MISTAKE'],
  ])('%s', (_case, data, status) => {
    const m = buildMembership(c, data)
    expect(membershipStatus(m)).toBe(status)
    expect(isOpen(m)).toBe(status === 'CURRENT')
  })
})

describe('the status of an enrollment', () => {
  const c = buildClass(1, year, ['fiqh@1', 'nahw@2'])
  const status = (data: Partial<MembershipState>, key: 'fiqh@1' | 'nahw@2', today: string, endedOn?: string) => {
    const m = buildMembership(c, data)
    const e = buildEnrollment(m, c.o[key], { endedOn: endedOn ?? null })
    return enrollmentStatus(buildStudent([m], [e]), e, today)
  }

  it('is active up to the last day of the semester, and completed after it', () => {
    expect(status({}, 'fiqh@1', '2030-08-20')).toBe('ACTIVE') // Before the year starts
    expect(status({}, 'fiqh@1', '2031-01-15')).toBe('ACTIVE')
    expect(status({}, 'fiqh@1', '2031-01-16')).toBe('COMPLETED')
    expect(status({}, 'nahw@2', '2031-01-16')).toBe('ACTIVE')
    expect(semesterEnded(c.o['fiqh@1'], '2031-01-15')).toBe(false)
    expect(semesterEnded(c.o['fiqh@1'], '2031-01-16')).toBe(true)
  })

  it('is completed as soon as the class has a result', () => {
    expect(status(PASSED, 'nahw@2', '2031-05-01')).toBe('COMPLETED')
  })

  it('is ended when it ended early, also with a result', () => {
    expect(status({}, 'fiqh@1', '2031-03-01', '2030-12-01')).toBe('ENDED')
    expect(status(PASSED, 'fiqh@1', '2031-03-01', '2030-12-01')).toBe('ENDED')
  })

  it('is never active in a membership that ended', () => {
    // Left on the last day of semester 1, and looked at on this day
    const left = { ...LEFT, endedOn: '2031-01-15' }
    expect(status(left, 'fiqh@1', '2031-01-15')).toBe('COMPLETED')
    // Admin moved the end of the semester to a later day afterwards
    const longer = { ...year, semesterEnd: { ...year.semesterEnd, FIRST: '2031-02-20' } }
    const m = buildMembership(c, left)
    const e = buildEnrollment(m, { ...c.o['fiqh@1'], year: longer })
    expect(enrollmentStatus(buildStudent([m], [e]), e, '2031-02-01')).toBe('COMPLETED')
    // In an open membership the subject is active again
    const open = buildMembership(c)
    const active = buildEnrollment(open, { ...c.o['fiqh@1'], year: longer })
    expect(enrollmentStatus(buildStudent([open], [active]), active, '2031-02-01')).toBe('ACTIVE')
  })
})

describe('endingWith', () => {
  const c = buildClass(1, year, ['fiqh@1', 'nahw@2'])
  const other = buildClass(2, year, ['sira@2'])
  const m = buildMembership(c)
  const single = buildMembership(other, { kind: 'SUBJECT_ONLY' })
  const first = buildEnrollment(m, c.o['fiqh@1'])
  const second = buildEnrollment(m, c.o['nahw@2'])
  const gone = buildEnrollment(m, buildOffering('hadith@2', year), { endedOn: '2030-10-01' })
  const student = buildStudent([m, single], [first, second, gone, buildEnrollment(single, other.o['sira@2'])])

  it.each([
    ['in semester 1', '2030-12-01', [first, second]],
    ['one day before the end of semester 1', '2031-01-14', [first, second]],
    ['on the last day of semester 1', '2031-01-15', [second]],
    ['after semester 1', '2031-01-16', [second]],
    ['one day before the end of semester 2', '2031-06-29', [second]],
    ['on the last day of semester 2', '2031-06-30', []],
  ])('%s', (_case, day, ending) => {
    expect(endingWith(student, m.id, day)).toEqual(ending)
  })
})

describe('several memberships', () => {
  const [a, b] = [buildClass(1, year), buildClass(1, year)]
  const early = { openedAt: at('2030-09-01') }
  const late = { openedAt: at('2030-11-01') }

  it('finds the open main membership', () => {
    const open = buildMembership(b, late)
    const single = buildMembership(a, { kind: 'SUBJECT_ONLY' })
    const student = buildStudent([buildMembership(a, { ...early, ...LEFT }), single, open])
    expect(openMain(student)).toBe(open)
    expect(openMain(buildStudent([single, buildMembership(a, PASSED), buildMembership(a, MISTAKE)]))).toBeUndefined()
  })

  it('takes the main membership that was opened last, not the one with the latest dates', () => {
    const first = buildMembership(a, { ...early, ...PASSED, resultAt: at('2032-01-01'), startedOn: '2030-09-20' })
    const last = buildMembership(b, { ...late, ...LEFT, startedOn: '2030-09-01' })
    const mistake = buildMembership(b, { openedAt: at('2031-02-01'), ...MISTAKE })
    const single = buildMembership(b, { openedAt: at('2031-03-01'), kind: 'SUBJECT_ONLY' })
    expect(latestMain(buildStudent([last, first, mistake, single]))).toBe(last)
    expect(latestMain(buildStudent([mistake, single]))).toBeUndefined()
  })

  it('shows the label of the open membership, or else of the latest one (17.2)', () => {
    const open = buildMembership(a, early)
    const ended = buildMembership(a, { ...late, ...LEFT })
    expect(classLabel(buildStudent([ended, open]), a.id)).toBe('CURRENT')
    expect(classLabel(buildStudent([ended, buildMembership(a, { ...early, ...PASSED })]), a.id)).toBe('LEFT')
    expect(classLabel(buildStudent([buildMembership(a, { ...late, ...STAYED }), { ...ended, ...early }]), a.id)).toBe('STAYED')
  })

  it('shows no label for a class of a mistake, or of somebody else', () => {
    const mistake = buildMembership(a, { ...late, ...MISTAKE })
    expect(classLabel(buildStudent([mistake]), a.id)).toBeNull()
    expect(classLabel(buildStudent([mistake, buildMembership(a, { ...early, ...LEFT })]), a.id)).toBe('LEFT')
    expect(classLabel(buildStudent([mistake]), b.id)).toBeNull()
  })
})

describe('more than 3 subjects (W1)', () => {
  const offerings = (keys: string[], inYear = year) => keys.map((key) => buildOffering(key, inYear))
  const three = offerings(['fiqh@1', 'hadith@1', 'nahw@1'])
  const [fourth] = offerings(['sira@1'])

  it('has the real count and the subjects of this semester', () => {
    const elsewhere = [...offerings(['tafsir@2']), ...offerings(['aqida@1'], buildYear(2031))]
    const before = [...three, ...elsewhere]
    expect(subjectWarnings(before, [...before, fourth], [fourth])).toEqual([
      { code: 'W1', params: { count: 4, semester: 'FIRST', subjects: ['fiqh', 'hadith', 'nahw', 'sira'] } },
    ])
  })

  it('is not shown for 3 subjects', () => {
    expect(subjectWarnings(three.slice(1), three, three.slice(0, 1))).toEqual([])
    expect(subjectWarnings([], three, three)).toEqual([])
  })

  it('is not shown when the count stays the same or falls', () => {
    const four = [...three, fourth]
    const [other] = offerings(['usul@1'])
    expect(subjectWarnings(four, [...three, other], [other])).toEqual([])
    expect(subjectWarnings([...four, other], four, [])).toEqual([])
  })

  it('is shown for each semester', () => {
    const second = offerings(['a@2', 'b@2', 'c@2', 'd@2'])
    const all = [...three, fourth, ...second]
    expect(subjectWarnings([], all, all).map(({ code, params }) => [code, params])).toEqual([
      ['W1', expect.objectContaining({ semester: 'FIRST', count: 4 })],
      ['W1', expect.objectContaining({ semester: 'SECOND', count: 4 })],
    ])
  })
})

describe('the same subject twice in a semester (W8)', () => {
  const [one, two] = [buildOffering('fiqh@1', year), buildOffering('fiqh@1', year)]
  const W8 = [{ code: 'W8', params: { subject: 'fiqh' } }]

  it('is shown for a new enrollment, once', () => {
    expect(subjectWarnings([one], [one, two], [two])).toEqual(W8)
    expect(subjectWarnings([], [one, two], [one, two])).toEqual(W8)
  })

  it('is not shown for an old one, or in another semester or year', () => {
    const other = buildOffering('nahw@1', year)
    expect(subjectWarnings([one, two], [one, two, other], [other])).toEqual([])
    const later = [buildOffering('fiqh@2', year), buildOffering('fiqh@1', buildYear(2031))]
    expect(subjectWarnings([one], [one, ...later], later)).toEqual([])
  })
})

describe('the year 3 recitation (W11)', () => {
  const inYear = (studyYear: StudyYear, data: Partial<MembershipState> = {}) =>
    buildMembership(buildClass(studyYear, year), data)

  it('is needed only for the first main membership in study year 3', () => {
    const student = buildStudent([inYear(2, PASSED)])
    expect([1, 2, 3, 4].map((to) => needsYear3Recitation(student, to))).toEqual([false, false, true, false])
    expect(needsYear3Recitation({ ...student, year3Passed: true }, 3)).toBe(false)
  })

  it('is not needed after a main membership in study year 3 or 4, also one that ended', () => {
    for (const earlier of [inYear(3, LEFT), inYear(3, STAYED), inYear(4)]) {
      expect(needsYear3Recitation(buildStudent([earlier]), 3)).toBe(false)
    }
  })

  it('does not count a mistake, single subjects or the membership that is opened again', () => {
    expect(needsYear3Recitation(buildStudent([inYear(3, MISTAKE)]), 3)).toBe(true)
    expect(needsYear3Recitation(buildStudent([inYear(3, { kind: 'SUBJECT_ONLY' })]), 3)).toBe(true)
    const reopened = inYear(3, LEFT)
    expect(needsYear3Recitation(buildStudent([reopened]), 3, reopened.id)).toBe(true)
  })
})

describe('the allowed start days', () => {
  it.each([
    ['today', '2030-11-01', '2030-11-01', true],
    ['today, before the year starts', '2030-08-20', '2030-08-20', true],
    ['today, after the year has ended', '2031-08-01', '2031-08-01', true],
    ['the first day of the year', '2030-09-01', '2030-11-01', true],
    ['an earlier day in the year', '2030-10-15', '2030-11-01', true],
    ['the day before the year', '2030-08-31', '2030-11-01', false],
    ['an earlier day, when the year has not started', '2030-08-19', '2030-08-20', false],
    ['tomorrow', '2030-11-02', '2030-11-01', false],
    ['the first day of the year, when it has not started', '2030-09-01', '2030-08-20', false],
  ])('%s', (_case, day, today, allowed) => {
    expect(startDayAllowed(day, year.startDate, today)).toBe(allowed)
  })
})
