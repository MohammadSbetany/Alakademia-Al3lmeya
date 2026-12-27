import { afterEach, expect, it, vi } from 'vitest'
import { db } from '@/lib/db'
import { getAnswers, getMarks, getReadyExam, getReadyResults } from '@/lib/ready-results'
import { gradeSchool, NOW, sit } from '../grades/world'
import { rename, viewOf } from './helpers/read'

/** Runs inside the transaction of the page, after its other queries */
const inside = vi.hoisted(() => ({ run: async (_: { user: { updateMany(args: object): Promise<unknown> } }) => {} }))
vi.mock('@/lib/db/queries/ready-results', async (original) => {
  const real = await original<typeof import('@/lib/db/queries/ready-results')>()
  const answerVersions: typeof real.answerVersions = async (tx, ids) => {
    await inside.run(tx as never)
    return real.answerVersions(tx, ids)
  }
  const findAnswers: typeof real.findAnswers = async (tx, ...rest) => {
    await inside.run(tx as never)
    return real.findAnswers(tx, ...rest)
  }
  return { ...real, answerVersions, findAnswers }
})
afterEach(() => { inside.run = async () => {} })

it('reads one state while changes run, never a mix of before and after (5.2)', async () => {
  const s = await gradeSchool(2)
  const [a, b] = s.students
  const [offeringId, exam] = [s.c.o['a@1'], s.exams['a@1'].midterm]
  for (const [i, { id }] of s.students.entries()) {
    await sit(id, exam, 20)
    await rename(id, ['ألف', 'باء'][i])
  }
  const [first, second] = await db.examQuestion.findMany({ where: { examId: exam }, orderBy: { position: 'asc' } })

  // Every change together: one of the two has full marks, one question is in, and the name of the class says which
  let changes = 0
  const enter = (enrollmentId: string, value: string) => db.enteredGrade.create({
    data: { enrollmentId, offeringId, examId: exam, number: changes + 1, value, outOf: '40', savedById: s.admin, savedAt: NOW },
  })
  const setQuestion = (id: string, there: boolean) =>
    db.examQuestion.update({ where: { id }, data: { state: there ? 'IN' : 'REMOVED' } })
  async function change() {
    const odd = changes % 2 === 0
    await db.$transaction([
      enter(a.e['a@1'], odd ? '40' : '1'), enter(b.e['a@1'], odd ? '1' : '40'),
      db.class.update({ where: { id: s.c.id }, data: { name: odd ? 'صف ألف' : 'صف باء' } }),
      setQuestion(first.id, odd), setQuestion(second.id, !odd),
    ])
    changes += 1
  }
  await change()
  const states = [await viewOf(exam)]
  const files = [JSON.stringify(await getAnswers(exam, NOW))]
  await change()
  states.push(await viewOf(exam))
  files.push(JSON.stringify(await getAnswers(exam, NOW)))
  expect(files.map((file) => /صف (ألف|باء)/.exec(file)?.[1])).toEqual(['ألف', 'باء'])
  // The mark has everything: the names, the class, the notes and the content of the file
  const marks = states.map((view) => view.mark)
  expect(new Set(marks).size).toBe(2)
  expect(states.map((view) => view.classes[0].message!.match(/\u200F(?:1\. |الصف: صف )(.*)/g)!.length)).toEqual([2, 2])

  let stop = false
  const writer = (async () => { while (!stop) await change() })()
  const seen = new Set<string>()
  const seenFiles = new Set<string>()
  try {
    for (let i = 0; i < 60; i++) {
      const [view, list, own, answers] = await Promise.all([
        getReadyExam(exam, undefined, NOW), getReadyResults({ exam: 'MIDTERM' }, NOW), getMarks([exam], null, NOW), getAnswers(exam, NOW),
      ])
      seenFiles.add(JSON.stringify(answers))
      if (typeof view === 'string') throw new Error(view)
      for (const mark of [view.mark, list.exams[0].mark, own[exam]]) seen.add(mark)
    }
  } finally {
    stop = true
    await writer
  }
  expect(changes).toBeGreaterThan(20)
  expect([...seen].sort()).toEqual([...marks].sort())
  expect([...seenFiles].sort()).toEqual(files.sort())
})

it('cannot change anything (5.7)', async () => {
  const s = await gradeSchool(1)
  const exam = s.exams['a@1'].midterm
  inside.run = async (tx) => { await tx.user.updateMany({ data: { fullName: 'changed' } }) }
  const refused = /read-only transaction/
  await expect(getReadyExam(exam, undefined, NOW)).rejects.toThrow(refused)
  await expect(getReadyResults({}, NOW)).rejects.toThrow(refused)
  await expect(getMarks([exam], null, NOW)).rejects.toThrow(refused)
  await expect(getAnswers(exam, NOW)).rejects.toThrow(refused)
  expect(await db.user.count({ where: { fullName: 'changed' } })).toBe(0)
})
