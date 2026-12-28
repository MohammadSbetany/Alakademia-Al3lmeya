import { describe, expect, it } from 'vitest'
import { planUndo, type UndoPlan } from '@/lib/academics/corrections'
import type { ClassState, EnrollmentState, MembershipState, StudentState } from '@/lib/academics/state'
import {
  buildClass, buildEnrollment, buildLink, buildMembership, buildStudent, buildYear,
} from './build-state'

const year = buildYear(2030)
const TODAY = '2031-02-10' // Semester 1 has ended
const RECORDED = new Date('2031-02-09T09:00:00Z')
const LEFT = { endedOn: '2030-12-01', endKind: 'LEFT', endActionId: 'leaving' } as const
const ENDED = { endedOn: '2030-12-01', endedAt: RECORDED, endActionId: 'leaving' }
const NONE = new Map<string, Date>()

function planned(plan: ReturnType<typeof planUndo>): UndoPlan {
  if ('error' in plan) throw new Error(plan.error)
  return plan
}
const names = (enrollments: EnrollmentState[]) =>
  enrollments.map((e) => `${e.offering.subject}${e.offering.semester === 'FIRST' ? 1 : 2}`)
const codes = (plan: UndoPlan) => plan.warnings.map((w) => w.code).join(' ')

/** A student who left on December 1. Semester 1 and semester 2 ended with it */
function leaving(data: Partial<MembershipState> = {}, c: ClassState = buildClass(1, year, ['fiqh@1', 'hadith@2'])) {
  const m = buildMembership(c, { ...LEFT, ...data })
  const enrollments = c.links.map(({ offering }) => buildEnrollment(m, offering, ENDED))
  const undo = (student: Partial<StudentState> = {}, moved = NONE) =>
    planUndo(buildStudent([m], enrollments, student), m, moved, TODAY)
  return { c, m, enrollments, undo }
}

describe('what is undone', () => {
  it('is nothing for an open membership, and for one that only has a result', () => {
    for (const data of [{}, { result: 'PASSED', resultAt: RECORDED } as const]) {
      const m = buildMembership(buildClass(1, year), data)
      expect(planUndo(buildStudent([m]), m, NONE, TODAY)).toEqual({ error: 'academics.staleData' })
    }
  })

  it('is the last action only: what ended before stays ended', () => {
    const { m, enrollments, undo } = leaving()
    enrollments.push(buildEnrollment(m, enrollments[0].offering, { ...ENDED, endActionId: 'earlier' }))
    const plan = planned(undo())
    expect([plan.opens, names(plan.reopens), plan.movesBack, plan.gone]).toEqual([true, ['fiqh1', 'hadith2'], [], []])
    expect(codes(plan)).toBe('')
  })

  it('is the mark before the leaving below it, and the class is left again', () => {
    const { m, enrollments, undo } = leaving({ mistakeActionId: 'mark' })
    const completed = buildEnrollment(m, buildClass(1, year, ['nahw@1']).o['nahw@1'], { ...ENDED, endActionId: 'mark' })
    enrollments.push(completed)
    const plan = planned(undo())
    expect([plan.opens, plan.reopens]).toEqual([false, [completed]])
  })

  it.each([
    ['a mark on an open class', { mistakeActionId: 'mark', endedOn: null, endKind: null, endActionId: null }, true],
    ['a mark on a class with a result', { mistakeActionId: 'mark', endedOn: null, result: 'PASSED' }, false],
    ['a leaving below a result', { result: 'STAYED' }, false],
  ] as const)('%s: the class is open afterwards: %s', (_, data, opens) => {
    expect(planned(leaving(data).undo()).opens).toBe(opens)
  })
})

describe('a subject that was removed from the class (12.5)', () => {
  const removed = (removedAt: string, addedAgain = false) => {
    const setup = leaving()
    setup.c.links[1].removedAt = new Date(removedAt)
    if (addedAgain) setup.c.links.push(buildLink(setup.c.links[1].offering))
    return planned(setup.undo())
  }

  it('stays ended when it was removed at the same moment or later', () => {
    for (const moment of ['2031-02-09T09:00:00Z', '2031-02-09T10:00:00Z']) {
      const plan = removed(moment)
      expect([names(plan.reopens), names(plan.gone)]).toEqual([['fiqh1'], ['hadith2']])
    }
  })

  it('comes back when it was removed before the end was recorded, or is in the class again', () => {
    for (const plan of [removed('2031-02-09T08:59:59Z'), removed('2031-02-09T10:00:00Z', true)]) {
      expect([names(plan.reopens), plan.gone]).toEqual([['fiqh1', 'hadith2'], []])
    }
  })

  it('does not open a subject-only membership that would be empty', () => {
    const setup = leaving({ kind: 'SUBJECT_ONLY' })
    for (const link of setup.c.links) link.removedAt = RECORDED
    expect(setup.undo()).toMatchObject({
      error: 'academics.note.subjectGone', params: { subject: expect.stringMatching(/fiqh.*hadith/) },
    })
    setup.c.links[0].removedAt = null
    expect(names(planned(setup.undo()).reopens)).toEqual(['fiqh1'])
    // A completed subject also keeps it from being empty
    setup.c.links[0].removedAt = RECORDED
    setup.enrollments[0] = { ...setup.enrollments[0], endedOn: null, endedAt: null, endActionId: null }
    expect(planned(setup.undo())).toMatchObject({ opens: true, reopens: [] })
  })

  it('closes nothing for single subjects: a student can have some with several classes', () => {
    const { m, enrollments, undo } = leaving({ kind: 'SUBJECT_ONLY' })
    const other = buildMembership(buildClass(2, year, ['nahw@2']), { kind: 'SUBJECT_ONLY' })
    const open = buildEnrollment(other, other.class.links[0].offering)
    const plan = planned(undo({ memberships: [m, other], enrollments: [...enrollments, open] }))
    expect([plan.opens, plan.closes, plan.closeMoves, plan.closeEnds, codes(plan)]).toEqual([true, undefined, [], [], ''])
  })

  it('opens an empty main membership, and takes the mark from an empty subject-only one that was left', () => {
    const main = leaving()
    for (const link of main.c.links) link.removedAt = RECORDED
    expect(planned(main.undo())).toMatchObject({ opens: true, reopens: [] })
    const marked = leaving({ kind: 'SUBJECT_ONLY', mistakeActionId: 'leaving' })
    for (const link of marked.c.links) link.removedAt = RECORDED
    expect(planned(marked.undo())).toMatchObject({ opens: false, reopens: [] })
  })
})

/** A transfer from class A to class B: fiqh moved, tafsir has a twin, and nahw is new */
function transfer(data: Partial<MembershipState> = {}) {
  const a = buildClass(1, year, ['fiqh@1', 'tafsir@1', 'hadith@2'])
  const b = buildClass(2, year, ['tafsir@1', 'nahw@2'])
  b.links.push(buildLink(a.o['fiqh@1']))
  const transferred = { endedOn: '2030-12-01', endActionId: 'transfer' }
  const old = buildMembership(a, { ...transferred, endKind: 'TRANSFERRED' })
  const now = buildMembership(b, { startedOn: '2030-12-01', ...data })
  const fiqh = buildEnrollment(now, a.o['fiqh@1'])
  const ended = { ...transferred, endedAt: RECORDED }
  const enrollments = [
    fiqh,
    buildEnrollment(old, a.o['tafsir@1'], ended),
    buildEnrollment(old, a.o['hadith@2'], ended),
    buildEnrollment(now, b.o['tafsir@1'], { startActionId: 'transfer' }),
    buildEnrollment(now, b.o['nahw@2'], { startActionId: 'transfer' }),
  ]
  const undo = () => planUndo(buildStudent([old, now], enrollments), old, new Map([[fiqh.id, RECORDED]]), TODAY)
  return { a, b, old, now, enrollments, undo }
}

describe('the undo of a transfer', () => {
  it('gives back everything, and ends what the transfer started, completed subjects too', () => {
    const { now, undo } = transfer()
    const plan = planned(undo())
    expect(names(plan.reopens)).toEqual(['tafsir1', 'hadith2'])
    expect(names(plan.movesBack)).toEqual(['fiqh1'])
    expect(plan.closes).toBe(now)
    expect([names(plan.closeEnds), plan.closeMoves]).toEqual([['tafsir1', 'nahw2'], []])
    expect(plan.warnings).toEqual([
      { code: 'W10', params: { class: now.class.name } },
      // The old class has these days again, and the new one keeps them
      { code: 'W55', params: { class: now.class.name, from: '2030-12-01', to: '2031-02-09' } },
    ])
  })

  it('gives no W8 for a moved subject that the student already takes twice', () => {
    const { old, now, enrollments } = transfer()
    const single = buildMembership(buildClass(1, year, ['fiqh@1']), { kind: 'SUBJECT_ONLY' })
    const student = buildStudent([old, now, single], [...enrollments, buildEnrollment(single, single.class.links[0].offering)])
    const plan = planned(planUndo(student, old, new Map([[enrollments[0].id, RECORDED]]), TODAY))
    expect(names(plan.movesBack)).toEqual(['fiqh1'])
    expect(codes(plan)).toBe('W10 W55')
  })

  it('moves what came later into the class if it has the subject, and ends the rest', () => {
    const { a, b, now, enrollments, undo } = transfer()
    const [shared, other] = Object.values(buildClass(1, year, ['sira@2', 'usul@2']).o)
    a.links.push(buildLink(shared))
    b.links.push(buildLink(shared), buildLink(other))
    enrollments.push(buildEnrollment(now, shared), buildEnrollment(now, other))
    const plan = planned(undo())
    expect([names(plan.closeMoves), names(plan.closeEnds)]).toEqual([['sira2'], ['tafsir1', 'nahw2', 'usul2']])
  })

  it('leaves a subject of the other class that was completed there and did not start with the transfer', () => {
    const { b, now, enrollments, undo } = transfer()
    const later = buildClass(1, year, ['sira@1']).o['sira@1']
    b.links.push(buildLink(later))
    enrollments.push(buildEnrollment(now, later))
    const plan = planned(undo())
    expect([...names(plan.closeMoves), ...names(plan.closeEnds)]).not.toContain('sira1')
  })

  it('names a moved subject that was removed from the class after the transfer', () => {
    const { a, undo } = transfer()
    a.links[0].removedAt = RECORDED
    const plan = planned(undo())
    expect([names(plan.gone), plan.movesBack]).toEqual([['fiqh1'], []])
    // A completed subject that had been removed before the transfer was recorded was there, so it comes back
    a.links[0].removedAt = new Date('2031-02-01T09:00:00Z')
    const before = planned(undo())
    expect([before.gone, names(before.movesBack)]).toEqual([[], ['fiqh1']])
  })

  it('brings a moved subject back that ended only with the mark on the other class (example C)', () => {
    const { enrollments, undo } = transfer({ mistakeActionId: 'mark' })
    for (const e of enrollments) if (!e.endedOn) Object.assign(e, { ...ENDED, endActionId: 'mark' })
    const plan = planned(undo())
    expect([names(plan.movesBack), plan.closes, codes(plan)]).toEqual([['fiqh1'], undefined, ''])
    // But not one that admin ended there alone
    enrollments[0].endActionId = 'other'
    expect(planned(undo()).movesBack).toEqual([])
  })
})

describe('refuses', () => {
  it('a second open membership in the same class (7.8), main or subject-only', () => {
    for (const kind of ['MAIN', 'SUBJECT_ONLY'] as const) {
      const { c, m, undo } = leaving({ kind })
      const open = (data: Partial<MembershipState>) => undo({ memberships: [m, buildMembership(c, { kind, ...data })] })
      expect(open({})).toEqual({ error: 'academics.alreadyInClass' })
      expect(planned(open(LEFT)).opens).toBe(true)
    }
  })

  it('a subject that the student takes with another class now (12.4)', () => {
    const { m, enrollments, undo } = leaving()
    const single = buildMembership(buildClass(1, year), { kind: 'SUBJECT_ONLY' })
    const again = buildEnrollment(single, enrollments[0].offering)
    expect(undo({ memberships: [m, single], enrollments: [...enrollments, again] })).toEqual({
      error: 'academics.alreadyInOffering',
    })
  })
})

describe('warnings (12.3)', () => {
  it('W1 and W8 only for what comes back', () => {
    const { m, enrollments, undo } = leaving()
    const other = buildClass(1, year, ['fiqh@1', 'nahw@1', 'sira@1'])
    const single = buildMembership(other, { kind: 'SUBJECT_ONLY' })
    const taken = Object.values(other.o).map((offering) => buildEnrollment(single, offering))
    const plan = planned(undo({ memberships: [m, single], enrollments: [...enrollments, ...taken] }))
    expect(plan.warnings).toEqual([
      { code: 'W1', params: { count: 4, semester: 'FIRST', subjects: ['fiqh', 'fiqh', 'nahw', 'sira'] } },
      { code: 'W8', params: { subject: 'fiqh' } },
    ])
    expect(plan.closes).toBeUndefined()
  })

  it('W9 for an account that is not active', () => {
    expect(codes(planned(leaving().undo({ active: false })))).toBe('W9')
  })

  it('W11 for a class of year 3 that is open again, which does not count as an earlier one', () => {
    const c = buildClass(3, year)
    expect(codes(planned(leaving({}, c).undo()))).toBe('W11')
    expect(codes(planned(leaving({}, c).undo({ year3Passed: true })))).toBe('')
    expect(codes(planned(leaving({ result: 'PASSED' }, c).undo()))).toBe('')
    expect(codes(planned(leaving({ kind: 'SUBJECT_ONLY' }, buildClass(3, year, ['fiqh@1'])).undo()))).toBe('')
  })
})
