import { describe, expect, it } from 'vitest'
import { adminRow, teacherRow } from '@/lib/grades/staff-view'
import { studentPage, studentSubject, withRecitations, type OwnRecitation, type StudentSubject } from '@/lib/grades/student-view'
import { buildClass, buildYear } from '../academics/build-state'
import { buildFact, type Case, type ExamCase } from './build-facts'
import { newStudent, STAYED } from './build-student'

/** 'FINAL 81 ناجح | امتحان نصفي 34/40 | …': everything that the student gets */
function text(view: StudentSubject | null): string {
  if (!view) return 'nothing'
  if (view.state === 'MOVED') return 'MOVED'
  const passed = view.passed === null ? '' : view.passed ? ' passed' : ' failed'
  return [
    `${view.state} ${view.grade ?? '-'}${passed}`,
    ...view.parts.map((p) => `${p.name} ${p.grade ?? '-'}/${p.percentage}${p.notSubmitted ? ' NOT_SUBMITTED' : ''}${p.notCounted ? ' NOT_COUNTED' : ''}`),
  ].join(' | ')
}
const student = (c: Case) => text(studentSubject(buildFact(c)))
const teacher = (c: Case) => teacherRow(buildFact(c))!
const partial = (sum: string, of: string) => `علامة جزئية: ${sum} من ${of} حتى الآن`

const midterm: ExamCase = { result: ['17', '20'] }
const final: ExamCase = { result: ['45', '60'] }
const hidden: ExamCase = { result: ['45', '60'], released: false }

describe('what a student sees of one subject (12.2, 12.3)', () => {
  it('exam grades with the release of the exam, everything with the release of the grade', () => {
    const activities: Case['activities'] = ['17', '20']
    expect(student({ exams: [{}, {}] })).toBe('PARTIAL - | امتحان نصفي -/40 | امتحان نهائي -/40 | الأنشطة -/20')
    expect(student({ exams: [midterm, hidden], activities })).toBe(
      `PARTIAL ${partial('34', '40')} | امتحان نصفي 34/40 | امتحان نهائي -/40 | الأنشطة -/20`)
    // Complete, but not released: no result, and no sign that it is ready
    expect(student({ exams: [midterm, final], activities })).toBe(
      `PARTIAL ${partial('64', '80')} | امتحان نصفي 34/40 | امتحان نهائي 30/40 | الأنشطة -/20`)
    expect(student({ exams: [midterm, final], activities, released: true })).toBe(
      'FINAL 81 passed | امتحان نصفي 34/40 | امتحان نهائي 30/40 | الأنشطة 17/20')
    expect(student({ exams: [midterm, final], share: '10', activities, released: true })).toMatch(/^FINAL 72.5 من 90 passed/)
  })

  it('an admin grade only with the results of its exam, or with the final grade', () => {
    const admin: ExamCase['admin'] = ['10', '40']
    const nothing = student({ exams: [midterm, {}] })
    expect(student({ exams: [midterm, { admin }] })).toBe(nothing)
    expect(student({ exams: [midterm, { ...hidden, admin }] })).toBe(nothing)
    // An own makeup exam is open, so this student does not know the result that the others see
    expect(student({ exams: [midterm, { ...final, visible: false, admin }] })).toBe(nothing)
    expect(student({ exams: [midterm, { ...final, admin }] })).toContain('امتحان نهائي 10/40')
    expect(student({ exams: [midterm, { admin }], activities: ['20', '20'], released: true })).toContain('FINAL 64 passed')
  })

  it('0 for nothing submitted, with the reason (12.4)', () => {
    expect(student({ exams: [midterm, { result: 0 }] })).toBe(
      `PARTIAL ${partial('34', '80')} | امتحان نصفي 34/40 | امتحان نهائي 0/40 NOT_SUBMITTED | الأنشطة -/20`)
    // Also when the part does not count
    expect(student({ exams: [midterm, { result: 0, share: '0' }] })).toContain('امتحان نهائي 0/0 NOT_SUBMITTED NOT_COUNTED')
  })

  it('a final grade just below the pass mark never looks like the pass mark (5.6)', () => {
    const half: ExamCase = { result: ['10', '20'] }
    expect(student({ exams: [half, half], activities: ['19.96', '20'], released: true })).toMatch(/^FINAL 59.9 failed/)
    expect(student({ exams: [half, half], activities: ['20', '20'], released: true })).toMatch(/^FINAL 60 passed/)
  })

  it('a part with 0% out of 100, and outside of the grade (2.6)', () => {
    expect(student({ exams: [midterm, { ...final, share: '0' }], activities: ['5', '20'], released: true })).toBe(
      'FINAL 39 من 60 failed | امتحان نصفي 34/40 | امتحان نهائي 75/0 NOT_COUNTED | الأنشطة 5/20')
    expect(student({ exams: [midterm, { ...hidden, share: '0' }] })).toContain('امتحان نهائي -/0 NOT_COUNTED')
    // With nothing else, there is no partial grade "0 of 0"
    expect(student({ exams: [{}, { ...final, share: '0' }] })).toMatch(/^PARTIAL - \|/)
  })

  it('a draft of an additional exam only when it is a part of the final grade (QE 9.7)', () => {
    const base = student({ exams: [midterm, final] })
    const draft: ExamCase = { name: 'مفاجئ', share: '15', published: false }
    expect(student({ exams: [midterm, final, draft] })).toBe(base)
    expect(student({ exams: [midterm, final, { ...draft, admin: ['5', '15'] }] })).toBe(base)
    expect(student({ exams: [midterm, final, { ...draft, published: true }] })).toBe(`${base.replace(' | الأنشطة', ' | مفاجئ -/15 | الأنشطة')}`)

    const all: Case = { activities: ['17', '20'], released: true }
    expect(student({ ...all, exams: [midterm, final, { ...draft, admin: ['5', '15'] }] })).toContain('مفاجئ 5/15')
    // Prepared after the release: the student learns nothing of it
    expect(student({ ...all, exams: [midterm, final, { ...draft, share: '0' }] })).toBe(student({ ...all, exams: [midterm, final] }))
  })

  it('after leaving: what was submitted, and the activities (8.9)', () => {
    const left: Case = { endedOn: '2026-12-01', activities: ['17', '20'] }
    expect(student({ ...left, exams: [midterm, { result: 0, endDay: '2026-11-20' }] })).toBe(
      `PARTIAL ${partial('51', '60')} | امتحان نصفي 34/40 | امتحان نهائي -/40 | الأنشطة 17/20`)
    expect(student({ ...left, exams: [midterm, { ...hidden, admin: ['9', '40'] }] })).toContain('امتحان نهائي -/40')
  })

  it('only a sentence after a transfer, and nothing of a mistake (8.10, 12.6)', () => {
    const exams = [midterm, final]
    expect(student({ exams, endedOn: '2026-12-01', transferredTo: true })).toBe('MOVED')
    expect(student({ exams, mistake: true, activities: ['17', '20'], released: true })).toBe('nothing')
  })

  it('a moved grade like any other, and moved activities only at the release', () => {
    const from = buildFact({ id: 'old', exams: [midterm, { admin: ['8', '40'] }], activities: ['17', '20'], endedOn: '2026-12-01', transferredTo: true })
    const moved = student({ exams: [{}, {}], from, startedOn: '2026-12-01' })
    expect(moved).toBe(`PARTIAL ${partial('34', '40')} | امتحان نصفي 34/40 | امتحان نهائي -/40 | الأنشطة -/20`)
    // A hidden admin grade over it leaves no sign: the moved one does not disappear (12.3, 14.5)
    expect(student({ exams: [{ admin: ['1', '40'] }, {}], from, startedOn: '2026-12-01' })).toBe(moved)
  })
})

describe('the row of a teacher (13.2, 13.3)', () => {
  it('has the activities at once, and exam grades after the release of the results', () => {
    const row = teacher({ exams: [midterm, { ...hidden, admin: ['9', '40'] }], activities: ['17', '20'] })
    expect(row).toMatchObject({ grade: partial('51', '60'), passed: null, released: false })
    expect(row.parts.map((p) => p.grade)).toEqual(['34', null, '17'])
    expect(teacher({ exams: [midterm, { admin: ['9', '40'] }], activities: ['17', '20'], released: true }))
      .toMatchObject({ grade: '60', passed: true, released: true })
  })

  it('has exactly these fields, for every kind of grade', () => {
    const from = buildFact({ id: 'old', className: 'صف قديم', exams: [midterm], endedOn: '2026-12-01', transferredTo: true })
    const row = teacher({ exams: [{}, { ...final, admin: ['9', '40'] }], activities: ['17', '20'], from, startedOn: '2026-12-01' })
    expect(Object.keys(row).sort()).toEqual(['enrollmentId', 'grade', 'parts', 'passed', 'released', 'studentId'])
    for (const p of row.parts) {
      expect(Object.keys(p).sort()).toEqual(['grade', 'key', 'moved', 'name', 'notCounted', 'notSubmitted', 'percentage'])
    }
    expect(row.parts.map((p) => p.moved)).toEqual([true, false, false])
    expect(JSON.stringify(row)).not.toMatch(/صف قديم|someone|ADMIN|MOVED/)
  })

  it('is missing for a student who is not on the list of a teacher (8.10, AS 19.3)', () => {
    expect(teacherRow(buildFact({ exams: [midterm], mistake: true }))).toBeNull()
    expect(teacherRow(buildFact({ exams: [midterm], endedOn: '2026-12-01' }))).toBeNull()
  })
})

describe('the row of admin (13.4)', () => {
  const row = (c: Case) => adminRow(buildFact(c))
  it('has the source of each grade and the old class', () => {
    const from = buildFact({ id: 'old', className: 'صف قديم', exams: [midterm], endedOn: '2026-12-01', transferredTo: true })
    const { parts, grade } = row({ exams: [{}, { admin: ['9', '40'] }], activities: ['17', '20'], from, startedOn: '2026-12-01' })
    expect(grade).toBe(partial('60', '100'))
    expect(parts.map((p) => [p.source, p.movedFrom, p.entry])).toEqual([['MOVED', 'صف قديم', '0 40'], ['ADMIN', null, '1 40'], ['ACTIVITIES', null, '1 20']])
  })

  it('has the state', () => {
    const complete: Case = { exams: [midterm, final], activities: ['17', '20'] }
    expect([
      row({}), row(complete), row({ ...complete, released: true }), row({ ...complete, endedOn: '2026-12-01' }), row({ ...complete, mistake: true }),
    ].map((x) => x.state)).toEqual(['NOT_READY', 'READY', 'FINAL', 'ENDED', 'MISTAKE'])
  })
})

it('one decimal with halves up is the same for the student, the teacher and admin (5.5)', () => {
  const c: Case = { exams: [{ admin: ['30.25', '40'] }, final], activities: ['17.25', '20'], released: true }
  const shown = '77.5 passed | امتحان نصفي 30.3/40 | امتحان نهائي 30/40 | الأنشطة 17.3/20'
  expect(student(c)).toBe(`FINAL ${shown}`)
  for (const row of [teacher(c), adminRow(buildFact(c))]) {
    expect(`${row.grade} passed | ${row.parts.map((p) => `${p.name} ${p.grade}/${p.percentage}`).join(' | ')}`).toBe(shown)
  }
})

describe('"علاماتي" (12.1, 12.5)', () => {
  /** Year 1, and a repeat of one subject in the next year */
  function repeating(grade: number | undefined) {
    const s = newStudent()
    const old = s.join(buildClass(1, buildYear(2026), ['fiqh@1', 'sira@2']), STAYED)
    const again = s.join(buildClass(1, buildYear(2027), ['fiqh@1']))
    s.take(old, 'fiqh@1', 50).className = 'old'
    s.take(old, 'sira@2', 80).className = 'old'
    s.take(again, 'fiqh@1', grade).className = 'again'
    return studentPage(s.state(), s.facts, '2028-06-01')
  }

  it('is newest first, with the counting grade and the older ones', () => {
    const page = repeating(75)
    expect(page).toMatchObject({ overall: null, finishedYears: [], years: [{ studyYear: 1, partial: true, grade: '77.5' }] })
    const [second, first] = page.years[0].semesters
    expect([second.semester, first.semester]).toEqual(['SECOND', 'FIRST'])
    expect(second.subjects).toMatchObject([{ repeated: false, newer: null, earlier: [], view: { grade: '80' } }])
    expect(first.subjects).toMatchObject([{
      className: 'again', repeated: true, newer: null, view: { grade: '75', passed: true },
      earlier: [{ className: 'old', year: '2026-2027', view: { grade: '50', passed: false } }],
    }])
  })

  it('keeps the older grade beside a repeat that is not final, and calls only the newer one a repeat (9.3)', () => {
    expect(repeating(undefined).years[0].semesters.at(-1)!.subjects).toMatchObject([{
      className: 'old', repeated: false, view: { grade: '50' }, newer: { className: 'again', view: { state: 'PARTIAL', grade: null } }, earlier: [],
    }])
  })
})

describe('the semester recitation beside the grades (11.10)', () => {
  /** The class of this membership, with one failed recitation */
  function page(data: object) {
    const s = newStudent()
    const m = s.join(buildClass(1, buildYear(2026), ['fiqh@1']), data)
    if (!('mistakeActionId' in data)) s.take(m, 'fiqh@1', 80)
    const recitation: OwnRecitation = { classId: m.class.id, studyYear: 1, semester: 'FIRST', numbers: [59, 60], result: 'NOT_PASSED', year: '2026-2027' }
    return withRecitations(studentPage(s.state(), s.facts, '2027-06-01'), s.state(), [recitation]).years
  }

  it('is shown on its own, and changes no average', () => {
    expect(page({})).toMatchObject([{ grade: '80', semesters: [{ grade: '80', recitation: [expect.stringContaining('59')] }] }])
  })

  it('is not shown for a class that was a mistake (AS 12.10)', () => {
    expect(page({ mistakeActionId: 'x' })).toEqual([])
  })
})
