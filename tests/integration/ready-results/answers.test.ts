import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { answersFileName, answersPdf, getAnswers } from '@/lib/ready-results'
import { klass } from '../academics/world'
import { content, newQuestion, newVersion, putIn } from '../exams/world'
import { enter, gradeSchool, NOW, sit, type School } from '../grades/world'
import { packed, readPdf } from './helpers/pdf'
import { rename, viewOf } from './helpers/read'

async function answersOf(examId: string, now = NOW) {
  const answers = await getAnswers(examId, now)
  if (typeof answers === 'string') throw new Error(answers)
  return answers
}
/** For example '1 text: ج third option' */
const linesOf = async (examId: string) => (await answersOf(examId)).data.questions
  .map(({ number, text, answer }) => `${number} ${text.lines.join('|')}: ${answer.letter} ${answer.text.lines.join('|')}`)

/** The midterm with three questions of its own */
async function examWith(s: School) {
  const { subjectId } = await db.offering.findUniqueOrThrow({ where: { id: s.c.o['a@1'] } })
  const exam = s.exams['a@1'].midterm
  await db.examQuestion.updateMany({ where: { examId: exam }, data: { state: 'REMOVED' } })
  const add = (text: string, correct: number) => newQuestion({ subjectId, admin: s.admin }, content(text, { correct }))
  const ids = [await add('Q1', 3), await add('Q2', 0), await add('Q3', 2)]
  const rows: string[] = []
  for (const id of ids) rows.push(await putIn(exam, id))
  return { exam, ids, rows }
}

describe('the questions of the file', () => {
  it('follow the exam: its order, its versions, and what was removed or returned (4.2, 5.1)', async () => {
    const s = await gradeSchool(0)
    const { exam, ids, rows } = await examWith(s)
    const all = ['1 Q1: د رابع Q1', '2 Q2: أ أول Q2', '3 Q3: ج ثالث Q3']
    // newKeys() gives each question another order of the keys, and the letters never follow the keys
    expect(await linesOf(exam)).toEqual(all)
    expect((await answersOf(exam)).data.questions[0].options.map(({ letter, text }) => `${letter} ${text.lines[0]}`))
      .toEqual(['أ أول Q1', 'ب ثان Q1', 'ج ثالث Q1', 'د رابع Q1'])
    const { answersMark } = await viewOf(exam)

    const state = (state: 'IN' | 'REMOVED') => db.examQuestion.update({ where: { id: rows[1] }, data: { state } })
    await state('REMOVED')
    expect(await linesOf(exam)).toEqual(['1 Q1: د رابع Q1', '2 Q3: ج ثالث Q3'])
    expect((await viewOf(exam)).answersMark).not.toBe(answersMark)
    await state('IN')
    expect(await linesOf(exam)).toEqual(all)

    // Only the bank has the new version, until the exam is corrected
    const version = await newVersion(s, ids[0], content('Q1 corrected', { correct: 1 }))
    expect(await linesOf(exam)).toEqual(all)
    await db.examQuestion.update({ where: { id: rows[0] }, data: { version } })
    expect((await linesOf(exam))[0]).toBe('1 Q1 corrected: ب ثان Q1 corrected')
  })

  it('may all be removed. Then the file has only its beginning', async () => {
    const s = await gradeSchool(0)
    const exam = s.exams['a@1'].midterm
    await db.examQuestion.updateMany({ where: { examId: exam }, data: { state: 'REMOVED' } })
    const { data } = await answersOf(exam)
    expect(data.questions).toEqual([])
    const made = await answersPdf(data)
    expect(made).toHaveProperty('bytes')
  })
})

describe('the beginning of the file', () => {
  it('names the academy, the exam, the subject, the classes, the semester and the year (4.1)', async () => {
    const s = await gradeSchool(0, ['a@1', 'b@2'])
    const { subject } = await db.offering.findUniqueOrThrow({ where: { id: s.c.o['a@1'] }, include: { subject: true } })
    const answers = await answersOf(s.exams['a@1'].midterm)
    expect(answers).toMatchObject({ subject: subject.name, type: 'MIDTERM', year: '2026-2027' })
    expect(answersFileName(answers)).toBe(`${subject.name} - امتحان نصفي - 2026-2027.pdf`)
    const { questions, ...beginning } = answers.data
    expect(questions).toHaveLength(2)
    expect(beginning).toEqual({
      academy: 'الأكاديمية العلمية للعلوم الشرعية', title: 'إجابات امتحان نصفي', note: null, day: '2027-06-20',
      facts: [['المادة', subject.name], ['الصفوف', `\u2068${s.c.name}\u2069`], ['الفصل', 'الفصل الأول'], ['العام الأكاديمي', '\u20662026-2027\u2069']],
      correct: 'الإجابة الصحيحة:', page: 'صفحة {number} من {count}', letters: ['أ', 'ب', 'ج', 'د'],
    })
    const final = (await answersOf(s.exams['b@2'].final)).data
    expect([final.title, final.facts[2][1]]).toEqual(['إجابات امتحان نهائي', 'الفصل الثاني'])
  })

  it('names only the classes that the offering serves, and has no such line without one', async () => {
    const s = await gradeSchool(0)
    const [offeringId, exam] = [s.c.o['a@1'], s.exams['a@1'].midterm]
    const other = await klass(s.yearId, 1, [])
    const { subjectId, semester } = await db.offering.findUniqueOrThrow({ where: { id: offeringId } })
    await db.classSubject.create({ data: { classId: other.id, offeringId, subjectId, semester } })
    const classes = async () => (await answersOf(exam)).data.facts.find(([label]) => label === 'الصفوف')?.[1]
    expect((await classes())!.split('، ').sort()).toEqual([s.c.name, other.name].map((name) => `\u2068${name}\u2069`).sort())
    await db.classSubject.updateMany({ where: { offeringId }, data: { removedAt: NOW } })
    expect(await classes()).toBeUndefined()
  })

  it.each([['shuffleQuestions', true], ['shuffleOptions', true], ['shuffleOptions', false]] as const)(
    'says that the order may differ only when the exam shuffles: %s %s (4.3)', async (field, value) => {
      const s = await gradeSchool(0)
      const exam = s.exams['a@1'].midterm
      await db.exam.update({ where: { id: exam }, data: { [field]: value } })
      expect((await answersOf(exam)).data.note).toBe(value ? 'قد يختلف ترتيب الأسئلة أو الخيارات عمّا ظهر في الامتحان' : null)
    })
})

it('has no person, grade, point or difficulty, in its texts and in its properties (4.4)', async () => {
  const s = await gradeSchool(2)
  const { exam } = await examWith(s)
  await sit(s.students[0].id, exam, 20)
  await enter(s, s.students[1].e['a@1'], exam, '37.25')
  for (const [i, id] of [s.admin, s.teacher, ...s.students.map((student) => student.id)].entries()) await rename(id, `Person${i}`)

  const { data } = await answersOf(exam)
  const made = await answersPdf(data)
  if (made === 'BUSY' || !('bytes' in made)) throw new Error('no file')
  const { pages, info, outside } = await readPdf(made.bytes)
  expect(outside).toEqual([])
  const text = packed(pages.join(' '))
  for (const part of ['Q1', 'Q2', 'Q3', '2026-2027']) expect(text).toContain(part)
  const everything = `${JSON.stringify(data)} ${JSON.stringify(info)} ${text} ${Buffer.from(made.bytes).toString('latin1')}`
  expect(everything).not.toMatch(/Person|37\.25|EASY|MEDIUM|HARD|\/Author/)
})

describe('nothing is read', () => {
  it('before the release, and after the exam was cancelled, also for admin (6.4, 6.5)', async () => {
    const s = await gradeSchool(0)
    const exam = s.exams['a@1'].midterm // Released on 2026-11-11 at 12:00
    expect(await getAnswers(exam, new Date('2026-11-11T11:59:59.999Z'))).toBe('NOT_READY')
    expect(typeof await getAnswers(exam, new Date('2026-11-11T12:00:00Z'))).toBe('object')
    expect(typeof await getAnswers(exam.toUpperCase(), NOW)).toBe('object')
    await db.exam.update({ where: { id: exam }, data: { cancelledAt: NOW } })
    expect(await getAnswers(exam, NOW)).toBe('NOT_READY')
  })

  it('of another kind of exam, or of an ID that does not exist', async () => {
    const s = await gradeSchool(0)
    const { midterm } = s.exams['a@1']
    await db.exam.update({ where: { id: midterm }, data: { type: 'ADDITIONAL', name: 'إضافي' } })
    for (const id of [midterm, randomUUID(), 'x', '', null, undefined, [midterm], { id: midterm }]) {
      expect(await getAnswers(id, NOW)).toBe('NOT_FOUND')
    }
  })
})
