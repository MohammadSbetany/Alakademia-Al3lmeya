import { describe, expect, it } from 'vitest'
import { planMain, type MainPlan } from '@/lib/academics/main-membership'
import type { ClassState, OfferingState } from '@/lib/academics/state'
import {
  buildClass, buildEnrollment, buildLink, buildMembership, buildOffering, buildStudent, buildYear,
} from './build-state'

const [year1, year2] = [buildYear(2030), buildYear(2031)]
const NOVEMBER = '2030-11-10'

/** The class has `offering` too, for example one that it shares with another class */
const share = (c: ClassState, offering: OfferingState) => c.links.push(buildLink(offering))

function planned(plan: ReturnType<typeof planMain>): MainPlan {
  if ('error' in plan) throw new Error(plan.error)
  return plan
}

/** What a plan does with each subject, for example 'fiqh1 y2:CLASS' */
const name = (o: OfferingState) => `${o.subject}${o.semester === 'FIRST' ? 1 : 2}`
const moves = (p: MainPlan) => p.moves.map((m) => `${name(m.enrollment.offering)} y${m.year}`)
const ends = (p: MainPlan) => p.ends.map((e) => name(e.offering))
const creates = (p: MainPlan) =>
  p.creates.map((e) => `${name(e.offering)} y${e.year}:${e.source}${e.from ? ' linked' : ''}`)
const codes = (p: MainPlan) => p.warnings.map((w) => w.code).join(' ')

/** Example B of the design: fiqh is shared, tafsir has a twin, hadith and aqida are only in the old class */
function exampleB() {
  const a = buildClass(1, year1, ['fiqh@1', 'tafsir@1', 'hadith@1', 'aqida@2'])
  const b = buildClass(2, year1, ['tafsir@1', 'nahw@1', 'sira@2'])
  share(b, a.o['fiqh@1'])
  const old = buildMembership(a)
  const enrollments = Object.values(a.o).map((offering) => buildEnrollment(old, offering))
  return { a, b, old, enrollments, student: buildStudent([old], enrollments) }
}

describe('a student without another class', () => {
  const target = buildClass(1, year1, ['fiqh@1', 'hadith@1', 'tafsir@2'])

  it('gets only the selected subjects, for the study year of the class', () => {
    const selected = [target.o['fiqh@1'].id, target.o['tafsir@2'].id]
    const plan = planned(planMain(buildStudent(), target, selected, NOVEMBER))
    expect(creates(plan)).toEqual(['fiqh1 y1:CLASS', 'tafsir2 y1:CLASS'])
    expect(plan.creates.every((e) => e.kind === 'MAIN' && e.class === target)).toBe(true)
    expect([plan.closes, plan.moves, plan.ends, plan.warnings]).toEqual([undefined, [], [], []])
  })

  it('can also start without a subject, and gets a subject that was selected twice once', () => {
    expect(planned(planMain(buildStudent(), target, [], NOVEMBER)).creates).toEqual([])
    const twice = [target.o['fiqh@1'].id, target.o['fiqh@1'].id]
    expect(planned(planMain(buildStudent(), target, twice, NOVEMBER)).creates).toHaveLength(1)
  })

  it('starts in year 4 without earlier years', () => {
    const c = buildClass(4, year1, ['fiqh@1'])
    const plan = planned(planMain(buildStudent(), c, [c.o['fiqh@1'].id], NOVEMBER))
    expect([creates(plan), codes(plan)]).toEqual([['fiqh1 y4:CLASS'], ''])
  })

  it('keeps the subjects that the student takes with this class already (7.14)', () => {
    const single = buildMembership(target, { kind: 'SUBJECT_ONLY' })
    const taken = buildEnrollment(single, target.o['fiqh@1'], { countedYearSource: 'ADMIN', countedStudyYear: 3 })
    const all = Object.values(target.o).map((o) => o.id)
    const plan = planned(planMain(buildStudent([single], [taken]), target, all, NOVEMBER))
    expect(creates(plan)).toEqual(['hadith1 y1:CLASS', 'tafsir2 y1:CLASS'])
    expect([plan.closes, plan.moves, plan.ends]).toEqual([undefined, [], []])
  })
})

describe('refuses', () => {
  const target = buildClass(1, year1, ['fiqh@1'])

  it.each(['ADMIN', 'TEACHER'] as const)('an account of a %s', (role) => {
    expect(planMain(buildStudent([], [], { role }), target, [], NOVEMBER)).toEqual({ error: 'academics.notStudent' })
  })

  it('a student who is in the class, but not one who left it or was there by mistake', () => {
    expect(planMain(buildStudent([buildMembership(target)]), target, [], NOVEMBER)).toEqual({
      error: 'academics.alreadyInClass',
    })
    const left = buildMembership(target, { endedOn: '2030-10-01', endKind: 'LEFT', endActionId: 'end' })
    const mistake = buildMembership(target, { mistakeActionId: 'mistake' })
    expect(planned(planMain(buildStudent([left, mistake]), target, [], NOVEMBER)).closes).toBeUndefined()
  })

  it('a date before the start of the membership that closes', () => {
    const old = buildMembership(buildClass(1, year1), { startedOn: '2030-10-05' })
    const plan = (date: string) => planMain(buildStudent([old]), target, [], NOVEMBER, { date })
    expect(plan('2030-10-04')).toEqual({ error: 'academics.transferDateInvalid' })
    expect(planned(plan('2030-10-05')).closes).toBe(old)
  })

  it('a subject that is not in the class, or was removed from it', () => {
    const removed = buildOffering('hadith@1', year1)
    const c = { ...target, links: [...target.links, buildLink(removed, { removedAt: new Date() })] }
    for (const id of [removed.id, 'unknown']) {
      expect(planMain(buildStudent(), c, [id], NOVEMBER)).toEqual({ error: 'academics.staleData' })
    }
  })
})

describe('a transfer (7.5)', () => {
  it('moves the shared offering, links the twin, ends the rest and starts what is selected', () => {
    const { b, old, enrollments, student } = exampleB()
    const plan = planned(planMain(student, b, [b.o['nahw@1'].id, b.o['sira@2'].id], NOVEMBER))
    expect(plan.closes).toBe(old)
    expect(moves(plan)).toEqual(['fiqh1 y2'])
    expect(ends(plan)).toEqual(['tafsir1', 'hadith1', 'aqida2'])
    expect(creates(plan)).toEqual(['tafsir1 y2:CLASS linked', 'nahw1 y2:CLASS', 'sira2 y2:CLASS'])
    expect(plan.creates[0].from).toBe(enrollments[1])
    // 4 old subjects and 3 new ones, but never more than 3 at the end
    expect(codes(plan)).toBe('')
  })

  it.each([
    ['2030-12-01', ['fiqh1 y2'], ['tafsir1', 'hadith1', 'aqida2'], ['tafsir1 y2:CLASS linked']],
    ['2031-01-14', ['fiqh1 y2'], ['tafsir1', 'hadith1', 'aqida2'], ['tafsir1 y2:CLASS linked']],
    ['2031-01-15', [], ['aqida2'], []],
    ['2031-01-16', [], ['aqida2'], []],
  ])('is judged on the transfer date %s, not on the day when it is recorded', (date, moved, ended, started) => {
    const { b, student } = exampleB()
    const plan = planned(planMain(student, b, [], '2031-02-10', { date }))
    expect([moves(plan), ends(plan), creates(plan)]).toEqual([moved, ended, started])
  })

  it('does not start a completed subject again, and shows no W1 for the subjects that end', () => {
    const { b, student } = exampleB()
    const all = b.links.map((link) => link.offering.id)
    const late = planned(planMain(student, b, all, '2031-02-10', { date: '2031-01-20' }))
    // fiqh is completed in the shared offering. tafsir is completed in the twin, so taking it again is double
    expect(creates(late)).toEqual(['tafsir1 y2:CLASS', 'nahw1 y2:CLASS', 'sira2 y2:CLASS'])
    expect(late.warnings).toEqual([
      {
        code: 'W1',
        params: { count: 5, semester: 'FIRST', subjects: ['fiqh', 'hadith', 'nahw', 'tafsir', 'tafsir'] },
      },
      { code: 'W8', params: { subject: 'tafsir' } },
    ])
    const early = planned(planMain(student, b, all, '2031-02-10', { date: '2030-12-01' }))
    expect(codes(early)).toBe('')
  })

  it('has no twin in another semester or another academic year', () => {
    const { student } = exampleB()
    const sameYear = buildClass(2, year1, ['tafsir@2'])
    const nextYear = buildClass(2, year2, ['tafsir@1'])
    for (const c of [sameYear, nextYear]) {
      const plan = planned(planMain(student, c, [], NOVEMBER))
      expect([ends(plan).length, creates(plan)]).toEqual([4, []])
    }
  })

  it('leaves the subjects with other classes alone', () => {
    const { b, old, enrollments } = exampleB()
    const other = buildClass(3, year1, ['nahw@2'])
    const single = buildMembership(other, { kind: 'SUBJECT_ONLY' })
    const taken = buildEnrollment(single, other.o['nahw@2'], { countedYearSource: 'ADMIN' })
    const plan = planned(planMain(buildStudent([old, single], [...enrollments, taken]), b, [], NOVEMBER))
    expect([...ends(plan), ...moves(plan)]).not.toContain('nahw2')
    expect(plan.closes).toBe(old)
  })

  it('keeps a year that did not come from the class', () => {
    const { b, old, enrollments } = exampleB()
    const rule = { countedStudyYear: 1, countedYearSource: 'REPEAT' } as const
    const student = buildStudent([old], enrollments.map((e) => ({ ...e, ...rule })))
    const plan = planned(planMain(student, b, [], NOVEMBER))
    expect([moves(plan), creates(plan)]).toEqual([['fiqh1 y1'], ['tafsir1 y1:REPEAT linked']])
  })
})

describe('the counted study year after the old class has ended', () => {
  const setup = () => {
    const a = buildClass(1, year1, ['fiqh@1'])
    const old = buildMembership(a)
    return { a, old, student: buildStudent([old], [buildEnrollment(old, a.o['fiqh@1'])]) }
  }

  it('is no repeat for a subject that ends early, and one for a completed subject', () => {
    const { student } = setup()
    const b = buildClass(2, year1, ['fiqh@2'])
    const plan = (date: string) =>
      creates(planned(planMain(student, b, [b.o['fiqh@2'].id], '2031-02-10', { date })))
    expect(plan('2030-12-01')).toEqual(['fiqh2 y2:CLASS'])
    expect(plan('2031-01-15')).toEqual(['fiqh2 y1:REPEAT'])
  })

  it('is the new study year for the repeat of a subject that moves and is completed', () => {
    const { a, student } = setup()
    const b = buildClass(2, year1, ['fiqh@2'])
    share(b, a.o['fiqh@1'])
    const plan = planned(planMain(student, b, [b.o['fiqh@2'].id], '2031-02-10', { date: '2030-12-01' }))
    expect([moves(plan), creates(plan)]).toEqual([['fiqh1 y2'], ['fiqh2 y2:REPEAT']])
  })

  it('ignores the subjects that the old class only had, but not those of a finished class', () => {
    const a = buildClass(1, year1, ['fiqh@1', 'hadith@1'])
    const b = buildClass(2, year2, ['hadith@1'])
    const selected = [b.o['hadith@1'].id]
    // A transfer: the old class has ended, so nothing of it is left out
    const transfer = planned(planMain(buildStudent([buildMembership(a)]), b, selected, '2031-09-10'))
    expect(creates(transfer)).toEqual(['hadith1 y2:CLASS'])
    const passed = buildMembership(a, { result: 'PASSED', resultAt: new Date('2031-06-30T09:00:00Z') })
    const next = planned(planMain(buildStudent([passed]), b, selected, '2031-09-10'))
    expect(creates(next)).toEqual(['hadith1 y1:LEFT_OUT'])
  })
})

describe('single subjects with other classes', () => {
  const target = buildClass(2, year2, ['nahw@1'])
  const other = buildClass(1, year2, ['fiqh@1', 'hadith@1'])
  const TODAY = '2031-09-10'
  const plan = (singles: Parameters<typeof planMain>[4], student = buildStudent()) =>
    planMain(student, target, [target.o['nahw@1'].id], TODAY, singles)

  it('take the year that admin chose, and need one without a rule', () => {
    const single = { class: other, offering: other.o['fiqh@1'] }
    expect(plan({ singles: [single] })).toEqual({ error: 'academics.studyYearRequired' })
    const chosen = planned(plan({ singles: [{ ...single, countedStudyYear: 3 }] }))
    expect([creates(chosen), codes(chosen)]).toEqual([['nahw1 y2:CLASS', 'fiqh1 y3:ADMIN'], ''])
    expect(chosen.creates[1]).toMatchObject({ kind: 'SUBJECT_ONLY', class: other })
  })

  it('take the year of the rule, and warn about another choice (W18)', () => {
    const old = buildClass(1, year1, ['fiqh@1'])
    const stayed = buildMembership(old, { result: 'STAYED', resultAt: new Date('2031-06-30T09:00:00Z') })
    const student = buildStudent([stayed], [buildEnrollment(stayed, old.o['fiqh@1'])])
    const single = { class: other, offering: other.o['fiqh@1'] }
    for (const singles of [[single], [{ ...single, countedStudyYear: 1 as const }]]) {
      const same = planned(plan({ singles }, student))
      expect([creates(same)[1], codes(same)]).toEqual(['fiqh1 y1:REPEAT', ''])
    }
    const different = planned(plan({ singles: [{ ...single, countedStudyYear: 2 }] }, student))
    expect(creates(different)[1]).toBe('fiqh1 y2:ADMIN')
    expect(different.warnings).toEqual([{ code: 'W18', params: { studyYear: 1 } }])
  })

  it('belong to the main membership when they are with the new class itself', () => {
    const c = buildClass(2, year2, ['nahw@1'])
    const mine = planned(planMain(buildStudent(), c, [], TODAY, { singles: [{ class: c, offering: c.o['nahw@1'] }] }))
    expect([creates(mine), mine.creates[0].kind]).toEqual([['nahw1 y2:CLASS'], 'MAIN'])
  })

  it('need a class that has the subject now, and are refused twice', () => {
    const gone = buildOffering('sira@1', year2)
    const c = { ...other, links: [...other.links, buildLink(gone, { removedAt: new Date() })] }
    const required = { error: 'academics.classRequired' }
    expect(plan({ singles: [{ class: c, offering: gone, countedStudyYear: 1 }] })).toEqual(required)
    expect(plan({ singles: [{ class: target, offering: other.o['fiqh@1'] }] })).toEqual(required)
    const twice = { class: other, offering: other.o['fiqh@1'], countedStudyYear: 1 as const }
    expect(plan({ singles: [twice, twice] })).toEqual({ error: 'academics.alreadyInOffering' })
  })
})

describe('warnings', () => {
  it('W1 with the real count of the semester, over all classes', () => {
    const c = buildClass(1, year1, ['fiqh@1', 'hadith@1', 'tafsir@1', 'nahw@2'])
    const all = Object.values(c.o).map((o) => o.id)
    expect(codes(planned(planMain(buildStudent(), c, all, NOVEMBER)))).toBe('')
    const other = buildClass(1, year1, ['sira@1'])
    const single = buildMembership(other, { kind: 'SUBJECT_ONLY' })
    const student = buildStudent([single], [buildEnrollment(single, other.o['sira@1'])])
    expect(planned(planMain(student, c, all, NOVEMBER)).warnings).toEqual([
      { code: 'W1', params: { count: 4, semester: 'FIRST', subjects: ['fiqh', 'hadith', 'sira', 'tafsir'] } },
    ])
  })

  it('W8 for the same subject and semester in another offering', () => {
    const [c, other] = [buildClass(1, year1, ['fiqh@1']), buildClass(1, year1, ['fiqh@1'])]
    const single = buildMembership(other, { kind: 'SUBJECT_ONLY' })
    const student = buildStudent([single], [buildEnrollment(single, other.o['fiqh@1'])])
    expect(planned(planMain(student, c, [c.o['fiqh@1'].id], NOVEMBER)).warnings).toEqual([
      { code: 'W8', params: { subject: 'fiqh' } },
    ])
  })

  it('W9 for an account that is not active', () => {
    const student = buildStudent([], [], { active: false })
    expect(codes(planned(planMain(student, buildClass(1, year1), [], NOVEMBER)))).toBe('W9')
  })

  it('W11 for year 3 without the recitation, and not for a student who was in year 3 before', () => {
    const c = buildClass(3, year2)
    const warnings = (student = buildStudent()) => codes(planned(planMain(student, c, [], '2031-09-10')))
    expect(warnings()).toBe('W11')
    expect(warnings(buildStudent([], [], { year3Passed: true }))).toBe('')
    const stayed = { result: 'STAYED', resultAt: new Date('2031-06-30T09:00:00Z') } as const
    expect(warnings(buildStudent([buildMembership(buildClass(3, year1), stayed)]))).toBe('')
  })

  it('W12 for a transfer into another academic year, but not after a year result', () => {
    const [a, b] = [buildClass(1, year1), buildClass(1, year2)]
    expect(codes(planned(planMain(buildStudent([buildMembership(a)]), b, [], '2031-09-10')))).toBe('W12')
    const passed = buildMembership(a, { result: 'PASSED', resultAt: new Date('2031-06-30T09:00:00Z') })
    expect(codes(planned(planMain(buildStudent([passed]), b, [], '2031-09-10')))).toBe('')
  })
})
