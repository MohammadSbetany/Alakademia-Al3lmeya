import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { studentQuestions } from '@/lib/db/queries/exam-view'
import { pickForPractice } from '@/lib/db/queries/practice-questions'
import { content, newQuestion, newVersion, publish, putIn, school, T } from './world'

describe('studentQuestions', () => {
  it('has only the texts, the points and the keys, in the order of the exam', async () => {
    const s = await school()
    const contents = [content('سؤال أول'), content('سؤال ثان'), content('سؤال ثالث'), content('سؤال رابع')]
    const ids: string[] = []
    for (const c of contents) ids.push(await newQuestion(s, c))
    const inExam = [
      await putIn(s.midterm, ids[2], { points: '2.5' }), await putIn(s.midterm, ids[0]),
      await putIn(s.midterm, ids[1], { state: 'REMOVED' }), await putIn(s.midterm, ids[3], { state: 'DROPPED' }),
    ]
    await putIn(s.final, ids[1])
    await newVersion(s, ids[0], content('نص جديد في البنك')) // The exam keeps its own version (8.9)

    const versions = await db.questionVersion.findMany({ where: { questionId: { in: ids }, number: 1 } })
    const expected = [[inExam[0], ids[2], '2.5'], [inExam[1], ids[0], '1']].map(([id, questionId, points]) => {
      const v = versions.find((row) => row.questionId === questionId)!
      return { id, text: v.text, points, options: v.options.map((text, i) => ({ key: v.optionKeys[i], text })) }
    })
    const found = await studentQuestions(db, s.midterm)
    expect(found).toEqual(expected) // toEqual also refuses every other field
    const sent = JSON.stringify(found)
    for (const id of ids) expect(sent).not.toContain(id)
    expect(await studentQuestions(db, randomUUID())).toEqual([])
  })
})

describe('pickForPractice (12.6)', () => {
  it('gives every question of the subject that is not hidden, with its current version and nothing else', async () => {
    const [s, other] = [await school(), await school()]
    const ids = [await newQuestion(s), await newQuestion(s), await newQuestion(s)]
    await newQuestion(s, content(), { hiddenAt: T('11-01T08:00') })
    await newQuestion(other)
    await newVersion(s, ids[0], content())
    // Questions of exams are not left out, and look like the others
    await putIn(s.midterm, ids[1])
    await publish(s.midterm)
    await putIn(s.final, ids[2])
    const picked = await pickForPractice(db, s.subjectId, 10)
    expect(picked.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))).toEqual([
      { id: ids[0], version: 2 }, { id: ids[1], version: 1 }, { id: ids[2], version: 1 },
    ])
    expect(await pickForPractice(db, randomUUID(), 10)).toEqual([])
  })

  it('gives not more than asked, each question once and with the same chance', async () => {
    const s = await school()
    const seen = new Map<string, number>()
    for (let i = 0; i < 6; i++) seen.set(await newQuestion(s), 0)
    for (let i = 0; i < 300; i++) {
      const picked = await pickForPractice(db, s.subjectId, 2)
      expect(new Set(picked.map(({ id }) => id)).size).toBe(2)
      for (const { id } of picked) seen.set(id, seen.get(id)! + 1)
    }
    // 100 is expected. 50 and 150 are 6 standard deviations away
    for (const count of seen.values()) expect(Math.abs(count - 100)).toBeLessThan(50)
    expect(await pickForPractice(db, s.subjectId, 0)).toEqual([])
  })
})
