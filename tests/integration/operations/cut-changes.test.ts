import { expect, it } from 'vitest'
import { importQuestions, prepareImport } from '@/lib/question-import'
import { lines, makeDocx } from '../../unit/question-import/make-docx'
import { klass, member, user, year } from '../academics/world'
import { answersOf, at, attempt, begin, student } from '../exam-taking/world'
import { as, published, school, T } from '../exams/world'
import { lecture, mark, save, teach } from '../lectures/world'
import { dataOf } from '../question-bank/bank'
import { connectThroughProxy, cutAt } from './cut-world'

connectThroughProxy()

/**
 * Repeats the change, and cuts one query later each time. All of it is saved with its last query, or nothing. After a lost answer
 * the person tries again, and must get a success without a second change
 */
async function savesAllOrNothing(change: () => Promise<{ success: boolean }>) {
  let changes = 0
  for (let query = 1; ; query++) {
    const { cut, answer, saved } = await cutAt(query, change)
    if (saved) changes += 1
    if (!cut) {
      expect(answer).toMatchObject({ success: true })
      expect(query).toBeGreaterThan(5)
      return expect(changes).toBe(1)
    }
    expect(answer).toBeNull()
  }
}

it('the attendance of a lecture', async () => {
  const teacher = { id: await user('TEACHER'), role: 'TEACHER' as const }
  const c = await klass(await year(2035), 1, ['فقه@1'])
  const students = await Promise.all([1, 2, 3].map(() => user('STUDENT')))
  for (const id of students) await member(id, c, c.all, '2035-09-01')
  await teach(c.all[0], teacher.id)
  const l = await lecture(c.all[0], '2035-10-05 10:00-11:00')
  await savesAllOrNothing(() => save(l, teacher, students.map((id) => mark(id, 'PRESENT')), { when: '2035-10-05T07:30:00Z' }))
}, 60_000)

it('an import of questions', async () => {
  const s = await school(0)
  const now = T('11-20T09:00')
  const question = (text: string) => `${text}\nأ) سنة\nب) فرض\nج) مكروهة\nد) مباحة\nالإجابة: ب\nالصعوبة: سهل`
  const file = makeDocx(lines(['أول', 'ثان', 'ثالث'].map(question).join('\n\n')))
  const { previewId } = dataOf(await prepareImport({ id: s.admin }, { subjectId: s.subjectId, fileName: 'x.docx', file }, now))
  await savesAllOrNothing(() => importQuestions(as(s.admin, 'ADMIN', now), { previewId, changed: [] }))
}, 60_000)

it('an answer in an exam, and the submission with the last answer', async () => {
  const s = await school(1)
  await published(s, 2)
  const [id] = s.students
  const { attemptId, page } = await begin(id, s.midterm, at('09:20'))
  const [first, second] = page.ids
  const [one, two] = [page.choice(first, 3), page.choice(second, 4)]
  await savesAllOrNothing(() => page.send(student(id, at('09:25')), [one]))
  await savesAllOrNothing(() => page.send(student(id, at('09:26')), [two], { submit: true }))
  expect(await answersOf(attemptId)).toEqual({ [first]: 3, [second]: 4 })
  expect(await attempt(attemptId)).toMatchObject({ endKind: 'SUBMITTED', endsAt: at('09:26') })
}, 60_000)
