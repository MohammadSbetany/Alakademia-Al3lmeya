import { describe, expect, it } from 'vitest'
import { mainSituation, resultByHandWarnings, subjectOnlyChanges, subjectOnlyResult, subjectsToRepeat } from '@/lib/grades/situation'
import { buildClass, buildLink, buildOffering, buildYear } from '../academics/build-state'
import { newStudent, PASSED, STAYED, type TestStudent } from './build-student'

const Y1 = buildYear(2030)
const Y2 = buildYear(2031)
const TODAY = '2032-06-01'

/** 'NOT_YET', 'PASSED', or 'WAITS' with the failed subjects */
function situation(s: TestStudent) {
  const x = mainSituation(s.state(), s.facts, TODAY)
  return [x.state, ...(x.state === 'WAITS' ? x.failed.map((f) => f.fact.offering.subject) : [])].join(' ')
}
function student(second: number | null | undefined) {
  const s = newStudent()
  const c = buildClass(1, Y1, ['a@1', 'b@2'])
  const m = s.join(c)
  s.take(m, 'a@1', 60)
  s.take(m, 'b@2', second)
  return { s, m, c }
}

describe('the main class (10.1)', () => {
  it('is passed when every grade of the year is final and none is below the pass mark', () => {
    expect(situation(student(60).s)).toBe('PASSED')
    expect(situation(student(59).s)).toBe('WAITS subject-b')
    expect(situation(student(null).s)).toBe('NOT_YET')
    expect(situation(student(undefined).s)).toBe('NOT_YET')
  })

  it('needs a semester 2 subject of this class (10.7)', () => {
    const s = newStudent()
    s.take(s.join(buildClass(1, Y1, ['a@1'])), 'a@1', 90)
    expect(situation(s)).toBe('NOT_YET')
    s.take(s.join(buildClass(2, Y1, ['c@2']), { kind: 'SUBJECT_ONLY' }), 'c@2', 90)
    expect(situation(s)).toBe('NOT_YET')
  })

  it('needs the final grades of other classes in the same academic year too, but not of other years', () => {
    const { s } = student(60)
    const other = s.join(buildClass(2, Y1, ['c@2', 'd@1']), { kind: 'SUBJECT_ONLY' })
    const c = s.take(other, 'c@2', null)
    s.take(other, 'd@1', undefined, { endedOn: '2030-10-01' })
    s.take(s.join(buildClass(1, Y2, ['e@1']), { kind: 'SUBJECT_ONLY' }), 'e@1', undefined)
    expect(situation(s)).toBe('NOT_YET')
    c.releasedAt = new Date()
    expect(situation(s)).toBe('PASSED')
    s.take(s.join(buildClass(2, Y1, ['f@2']), { mistakeActionId: 'x' }), 'f@2', undefined, { mistake: true })
    expect(situation(s)).toBe('PASSED')
  })

  it('waits for a failed subject of an older year, until a better grade counts', () => {
    const s = newStudent()
    const old = s.join(buildClass(1, Y1, ['a@1', 'b@2']), PASSED)
    s.take(old, 'a@1', 40)
    s.take(old, 'b@2', 80)
    const m = s.join(buildClass(2, Y2, ['c@1', 'd@2', 'a@2']))
    s.take(m, 'c@1', 80)
    s.take(m, 'd@2', 80)
    expect(situation(s)).toBe('WAITS subject-a')
    const repeat = s.take(m, 'a@2', 60, { countedYearSource: 'REPEAT', countedStudyYear: 1 })
    expect(situation(s)).toBe('PASSED')
    repeat.releasedAt = null
    expect(situation(s)).toBe('NOT_YET')
  })

  it('waits for a repeat that is worse than the first grade', () => {
    const { s, m, c } = student(60)
    c.links.push(buildLink(buildOffering('a@2', Y1)))
    s.take(m, 'a@2', 30, { countedYearSource: 'REPEAT' })
    expect(situation(s)).toBe('WAITS subject-a')
  })

  it('is not stopped by a left-out subject (10.8), and has nothing to do with a result, an end or a mistake', () => {
    const { s, m, c } = student(60)
    c.links.push(buildLink(buildOffering('z@2', Y1)))
    expect(situation(s)).toBe('PASSED')
    for (const closed of [PASSED, STAYED, { endedOn: '2031-05-01' }, { mistakeActionId: 'x' }]) {
      const before = { ...m }
      Object.assign(m, closed)
      expect(situation(s)).toBe('NOT_YET')
      Object.assign(m, before)
    }
  })
})

describe('a single subject (10.11)', () => {
  function single(...grades: (number | null | undefined)[]) {
    const s = newStudent()
    const m = s.join(buildClass(1, Y1, grades.map((_, i) => `s${i}@1`)), { kind: 'SUBJECT_ONLY' })
    grades.forEach((grade, i) => s.take(m, `s${i}@1`, grade))
    return { s, m }
  }

  it('is passed when all are passed, and has no result while a grade is not final', () => {
    const result = (...grades: Parameters<typeof single>) => {
      const { s, m } = single(...grades)
      return subjectOnlyResult(s.facts, m.id)
    }
    expect([result(60, 90), result(59, 90), result(90, null), result(90, undefined), result()]).toEqual(['PASSED', 'STAYED', null, null, null])
  })

  it('is not stopped by a subject that ended early or was a mistake', () => {
    for (const data of [{ endedOn: '2030-10-01' }, { mistake: true }]) {
      const { s, m } = single(60, undefined)
      expect(subjectOnlyResult(s.facts, m.id)).toBeNull()
      Object.assign(s.facts[1], data)
      expect(subjectOnlyResult(s.facts, m.id)).toBe('PASSED')
    }
  })

  it('changes by itself, but never against admin, and never for a main class, an end or a mistake', () => {
    const { s, m } = single(70)
    const changes = (byHand: string[] = []) => subjectOnlyChanges(s.state(), s.facts, new Set(byHand)).map((x) => [x.from, x.to])
    expect(changes()).toEqual([[null, 'PASSED']])
    Object.assign(m, STAYED)
    expect(changes()).toEqual([['STAYED', 'PASSED']])
    expect(changes([m.id])).toEqual([])
    Object.assign(m, PASSED)
    expect(changes()).toEqual([])
    s.facts[0].releasedAt = null
    expect(changes()).toEqual([['PASSED', null]])
    for (const closed of [{ mistakeActionId: 'x' }, { mistakeActionId: null, endedOn: '2030-12-01' }, { endedOn: null, kind: 'MAIN' }]) {
      Object.assign(m, closed)
      expect(changes()).toEqual([])
    }
  })
})

describe('the warnings for a result that admin records by hand (10.10)', () => {
  type Class = ReturnType<typeof student>
  const warnings = ({ s, m }: Pick<Class, 's' | 'm'>, result: 'PASSED' | 'STAYED') =>
    resultByHandWarnings(s.state(), s.facts, m, result, TODAY).map((w) => (w.code === 'W53' ? `W53 ${w.params.subjects.join(' ')}` : w.code))

  it('name every subject of the year whose grade is not final, also a single one', () => {
    expect(warnings(student(undefined), 'PASSED')).toEqual(['W53 subject-b'])
    const { s, m } = student(null)
    s.take(s.join(buildClass(2, Y1, ['c@2']), { kind: 'SUBJECT_ONLY' }), 'c@2', undefined)
    expect(warnings({ s, m }, 'PASSED')).toEqual(['W53 subject-b subject-c'])
    expect(warnings(student(60), 'PASSED')).toEqual([])
  })

  it('say that the student failed nothing, only when admin keeps the student', () => {
    expect([warnings(student(60), 'STAYED'), warnings(student(59), 'STAYED'), warnings(student(59), 'PASSED')]).toEqual([['W54'], [], []])
  })

  it('say that a single subject has another result by its grade', () => {
    const single = (grade: number | null) => {
      const s = newStudent()
      const m = s.join(buildClass(1, Y1, ['a@1']), { kind: 'SUBJECT_ONLY' })
      s.take(m, 'a@1', grade)
      return { s, m }
    }
    expect([warnings(single(60), 'PASSED'), warnings(single(60), 'STAYED')]).toEqual([[], ['W54']])
    expect([warnings(single(59), 'PASSED'), warnings(single(59), 'STAYED')]).toEqual([['W54'], []])
    expect(warnings(single(null), 'PASSED')).toEqual(['W53 subject-a'])
  })
})

describe('the subjects to repeat (academic-structure 15.15)', () => {
  const toRepeat = (s: TestStudent) => [...subjectsToRepeat(s.state(), s.facts, TODAY)].sort()

  it('are those below the pass mark, not those that are passed or have no final grade', () => {
    const s = newStudent()
    const m = s.join(buildClass(1, Y1, ['a@1', 'b@1', 'c@2', 'd@2']), STAYED)
    const failed = s.take(m, 'a@1', 59)
    s.take(m, 'b@1', 60)
    s.take(m, 'c@2', null)
    s.take(m, 'd@2', undefined)
    expect(toRepeat(s)).toEqual([failed.offering.subjectId])
  })

  it('do not contain a subject that the student takes again already, until that grade is failed too', () => {
    const s = newStudent()
    const failed = s.take(s.join(buildClass(1, Y1, ['a@1']), STAYED), 'a@1', 40)
    const again = s.take(s.join(buildClass(1, Y2, ['a@1']), { kind: 'SUBJECT_ONLY' }), 'a@1', 30, { countedYearSource: 'REPEAT' })
    expect(toRepeat(s)).toEqual([failed.offering.subjectId])
    again.releasedAt = null
    expect(toRepeat(s)).toEqual([])
  })
})
