import { describe, expect, it } from 'vitest'
import { studentGrades } from '@/lib/grades/averages'
import { gradeText } from '@/lib/grades/display'
import { whole, type Fraction } from '@/lib/grades/fraction'
import { buildClass, buildLink, buildOffering, buildYear } from '../academics/build-state'
import { newStudent, PASSED, STAYED, type TestStudent } from './build-student'

const Y1 = buildYear(2030)
const Y2 = buildYear(2031)
const Y3 = buildYear(2032)
const TODAY = '2033-08-01'

const text = (value: Fraction | null) => value && gradeText(value, whole(100))
/** For example ['1 finished 80', '1.1 80 (2/2)', '1.2 …'] */
const shown = (s: TestStudent, today = TODAY) => {
  const { years, overall, finishedYears } = studentGrades(s.state(), s.facts, today)
  return {
    lines: years.flatMap((y) => [
      `${y.studyYear} ${y.finished ? 'finished' : 'partial'} ${text(y.value)}${y.onlySemester ? ` only ${y.onlySemester}` : ''}`,
      ...y.semesters.map((x) => `${y.studyYear}.${x.semester === 'FIRST' ? 1 : 2} ${text(x.value)} (${x.count}/${x.total})`),
    ]),
    overall: text(overall), finishedYears,
  }
}
const row = (s: TestStudent, subject: string) =>
  studentGrades(s.state(), s.facts, TODAY).years.flatMap((y) => y.semesters.flatMap((x) => x.subjects)).find((r) => r.subject === `subject-${subject}`)!

/** Year 1 with two semesters, all final */
function firstYear(result: object = PASSED) {
  const s = newStudent()
  const m = s.join(buildClass(1, Y1, ['a@1', 'b@1', 'c@2']), result)
  s.take(m, 'a@1', 50)
  s.take(m, 'b@1', 85)
  s.take(m, 'c@2', 75)
  return { s, m }
}

describe('averages', () => {
  it('give each subject the same weight, and each semester half of the year (9.5)', () => {
    const s = newStudent()
    const m = s.join(buildClass(1, Y1, ['a@1', 'b@1', 'c@1', 'd@2']), PASSED)
    for (const [key, grade] of [['a@1', 85], ['b@1', 75], ['c@1', 92], ['d@2', 80]] as const) s.take(m, key, grade)
    // (252 / 3 + 80) / 2, and not the average of the four subjects (83)
    expect(shown(s)).toEqual({ lines: ['1 finished 82', '1.1 84 (3/3)', '1.2 80 (1/1)'], overall: '82', finishedYears: [1] })
  })

  it('round only what is shown, also between the levels (5.3)', () => {
    const s = newStudent()
    const m = s.join(buildClass(1, Y1, ['a@1', 'b@1', 'c@1', 'd@2']), PASSED)
    // Semesters 80 1/3 and 80, year 80 1/6. The text would hide a rounded semester, so compare exactly
    for (const [key, grade] of [['a@1', 80], ['b@1', 80], ['c@1', 81], ['d@2', 80]] as const) s.take(m, key, grade)
    expect(studentGrades(s.state(), s.facts, TODAY).overall).toEqual({ n: 481n, d: 6n })
  })

  it('are partial with an unfinished or left-out subject, and without a number before the first final grade (9.6)', () => {
    const s = newStudent()
    const m = s.join(buildClass(1, Y1, ['a@1', 'b@1', 'c@1', 'd@2', 'e@2']))
    s.take(m, 'a@1', 70)
    s.take(m, 'b@1', null)
    s.take(m, 'd@2', undefined)
    s.take(m, 'e@2', undefined)
    expect(shown(s)).toEqual({ lines: ['1 partial 70', '1.1 70 (1/3)', '1.2 null (0/2)'], overall: null, finishedYears: [] })
  })

  it('never use an enrollment that ended early or was a mistake (8.8)', () => {
    const { s, m } = firstYear()
    s.take(m, 'a@1', 100, { endedOn: '2030-12-01' })
    s.take(m, 'b@1', 100, { mistake: true })
    expect(shown(s).lines[1]).toBe('1.1 67.5 (2/2)')
  })

  it.each([['ended early', { endedOn: '2030-12-01' }], ['was a mistake', { mistake: true }]])(
    'do not wait for a subject whose only enrollment %s (8.8)', (_name, data) => {
      const { s } = firstYear()
      const before = shown(s)
      s.take(s.join(buildClass(2, Y1, ['z@1']), { kind: 'SUBJECT_ONLY' }), 'z@1', undefined, { ...data, countedStudyYear: 1 })
      expect(shown(s)).toEqual(before)
    }
  )
})

describe('a repeated subject', () => {
  it('counts with the latest final grade, in the first year and semester, also when it is lower (9.1, 9.2)', () => {
    for (const [grade, average] of [[75, '80'], [40, '62.5']] as const) {
      const { s } = firstYear()
      const second = s.join(buildClass(2, Y2, ['x@1']))
      s.take(second, 'x@1', 90)
      const repeat = s.join(buildClass(1, Y2, ['a@2']), { kind: 'SUBJECT_ONLY' })
      s.take(repeat, 'a@2', grade, { countedYearSource: 'REPEAT' })
      expect(shown(s).lines).toEqual([
        `1 finished ${average === '80' ? '77.5' : '68.8'}`, `1.1 ${average} (2/2)`, '1.2 75 (1/1)', '2 partial 90', '2.1 90 (1/1)',
      ])
      expect(row(s, 'a').earlier.map((x) => x.grade.value)).toEqual([whole(50)])
    }
  })

  it('leaves the old grade while the new one is not final (9.3)', () => {
    for (const grade of [null, undefined]) {
      const { s } = firstYear()
      const latest = s.take(s.join(buildClass(1, Y2, ['a@1']), { kind: 'SUBJECT_ONLY' }), 'a@1', grade, { countedYearSource: 'REPEAT' })
      expect(shown(s).lines.slice(0, 2)).toEqual(['1 finished 71.3', '1.1 67.5 (2/2)'])
      expect(row(s, 'a').latest).toBe(latest)
    }
  })

  it('in the same year counts too, in the semester of the first one', () => {
    const s = newStudent()
    const m = s.join(buildClass(1, Y1, ['a@1', 'a@2', 'b@2']))
    s.take(m, 'a@1', 40)
    s.take(m, 'b@2', 80)
    s.take(m, 'a@2', 70, { countedYearSource: 'REPEAT' })
    expect(shown(s).lines).toEqual(['1 partial 75', '1.1 70 (1/1)', '1.2 80 (1/1)'])
  })

  it('of the same semester counts with the enrollment that was created last (9.1)', () => {
    const { s, m } = firstYear()
    const other = s.join(buildClass(1, Y1, ['a@1']), { kind: 'SUBJECT_ONLY' })
    s.take(other, 'a@1', 60, { createdAt: new Date('2027-01-01') })
    expect(row(s, 'a').counting!.grade.value).toEqual(whole(50))
    s.take(m, 'a@1', 65, { createdAt: new Date('2027-02-01') })
    expect(row(s, 'a').counting!.grade.value).toEqual(whole(65))
  })
})

describe('a study year', () => {
  it('that is repeated keeps the subjects that the student does not take again (9.4), and its latest result decides (9.7)', () => {
    const { s } = firstYear(STAYED)
    const again = s.join(buildClass(1, Y2, ['a@1']), { openedAt: new Date('2030-08-01T00:00:00Z') })
    s.take(again, 'a@1', 95, { countedYearSource: 'REPEAT' })
    expect(shown(s)).toEqual({ lines: ['1 partial 82.5', '1.1 90 (2/2)', '1.2 75 (1/1)'], overall: null, finishedYears: [] })
    Object.assign(again, PASSED)
    expect(shown(s)).toMatchObject({ overall: '82.5', finishedYears: [1] })
    // A main class by mistake has no say
    Object.assign(again, { mistakeActionId: 'x' })
    expect(shown(s).finishedYears).toEqual([])
  })

  it('is not finished any more when the student passed it once and stayed later (9.7)', () => {
    const { s } = firstYear(PASSED)
    s.join(buildClass(1, Y2), { ...STAYED, openedAt: new Date('2031-08-01T00:00:00Z') })
    expect(shown(s)).toMatchObject({ overall: null, finishedYears: [] })
  })

  it('with one semester has the grade of that semester (9.8)', () => {
    const s = newStudent()
    const m = s.join(buildClass(2, Y1, ['a@2', 'b@2']), PASSED)
    s.take(m, 'a@2', 70)
    s.take(m, 'b@2', 75)
    expect(shown(s)).toEqual({ lines: ['2 finished 72.5 only SECOND', '2.2 72.5 (2/2)'], overall: '72.5', finishedYears: [2] })
  })

  it('counts in the overall grade only when it is finished (9.9)', () => {
    const { s } = firstYear()
    const second = s.join(buildClass(2, Y2, ['x@1', 'y@2']), PASSED)
    s.take(second, 'x@1', 90)
    const y = s.take(second, 'y@2', null)
    expect(shown(s)).toMatchObject({ overall: '71.3', finishedYears: [1] })
    y.releasedAt = new Date()
    // (71.25 + 90) / 2 = 80.625
    expect(shown(s)).toMatchObject({ overall: '80.6', finishedYears: [1, 2] })
  })

  it('that the student did not study here is never finished by a single subject (9.11)', () => {
    const { s } = firstYear()
    s.take(s.join(buildClass(3, Y2, ['z@1']), { kind: 'SUBJECT_ONLY', ...PASSED }), 'z@1', 100)
    expect(shown(s)).toMatchObject({ overall: '71.3', finishedYears: [1] })
    expect(shown(s).lines.slice(3)).toEqual(['3 partial 100', '3.1 100 (1/1)'])
  })
})

describe('a left-out subject', () => {
  it('keeps its year unfinished, until its grade is final in the semester where the class had it (9.2, 9.7)', () => {
    const { s, m } = firstYear()
    m.class.links.push(buildLink(buildOffering('late@1', Y1)))
    expect(shown(s)).toMatchObject({ overall: null, lines: ['1 partial 71.3', '1.1 67.5 (2/3)', '1.2 75 (1/1)'] })
    const second = s.join(buildClass(2, Y2, ['late@2']))
    s.take(second, 'late@2', 90, { countedYearSource: 'LEFT_OUT', countedStudyYear: 1 })
    const done = { overall: '75', lines: ['1 finished 75', '1.1 75 (3/3)', '1.2 75 (1/1)'] }
    expect(shown(s)).toMatchObject(done)
    // The class loses the subject later, or it is added to another semester after the result: the place stays
    m.class.links.at(-1)!.removedAt = new Date()
    expect(shown(s)).toMatchObject(done)
    m.class.links.unshift(buildLink(buildOffering('late@2', Y1), { addedAt: new Date('2031-08-01') }))
    expect(shown(s)).toMatchObject(done)
    // A repeat of it has the same place
    s.take(s.join(buildClass(3, Y3, ['late@2'])), 'late@2', 75, { countedYearSource: 'REPEAT', countedStudyYear: 1 })
    expect(shown(s).lines.slice(0, 3)).toEqual(['1 finished 72.5', '1.1 70 (3/3)', '1.2 75 (1/1)'])
  })

  it('has the place of the class that has it now, when the first class lost it (9.2)', () => {
    const { s, m } = firstYear(STAYED)
    m.class.links.push(buildLink(buildOffering('late@1', Y1), { removedAt: new Date('2030-10-01') }))
    s.join(buildClass(1, Y2, ['late@2']), { ...PASSED, openedAt: new Date('2031-08-01') })
    expect(shown(s).lines).toEqual(['1 partial 71.3', '1.1 67.5 (2/2)', '1.2 75 (1/2)'])
    s.take(s.join(buildClass(2, Y3, ['late@1'])), 'late@1', 85, { countedYearSource: 'LEFT_OUT', countedStudyYear: 1 })
    expect(shown(s).lines.slice(0, 3)).toEqual(['1 finished 73.8', '1.1 67.5 (2/2)', '1.2 80 (2/2)'])
  })

  it('keeps its place when the student takes it in a repeat of the same study year, and the first class loses it later (9.2)', () => {
    const { s, m } = firstYear(STAYED)
    m.class.links.push(buildLink(buildOffering('late@1', Y1)))
    const again = s.join(buildClass(1, Y2, ['late@2']), { ...PASSED, openedAt: new Date('2031-08-01T00:00:00Z') })
    s.take(again, 'late@2', 90, { countedYearSource: 'LEFT_OUT' })
    const lines = ['1 finished 75', '1.1 75 (3/3)', '1.2 75 (1/1)']
    expect(shown(s).lines).toEqual(lines)
    m.class.links.at(-1)!.removedAt = new Date()
    expect(shown(s).lines).toEqual(lines)
  })
})
