import { expect, it } from 'vitest'
import { getAnswers, getReadyExam } from '@/lib/ready-results/view'
import { db, gradeSchool, NOW, sit } from '../grades/school'

it('reads one state while changes run: never a mix of before and after (5.2)', async () => {
  const s = await gradeSchool(2), [a, b] = s.students, o = s.offerings[0], exam = s.exams[o].midterm, names = ['أحمد', 'بلال']
  await sit(a, exam, 2); await sit(b, exam, 2)
  for (const [i, x] of [a, b].entries()) await db.user.update({ where: { id: x.id }, data: { fullName: names[i] } })
  const qs = await db.examQuestion.findMany({ where: { examId: exam }, orderBy: { position: 'asc' } })
  let stop = false, changes = 0, n = 0
  // Every change together: exactly one of the two has full marks, exactly one question is in, and the class name says which
  const change = async () => {
    const first = changes % 2 === 0; n += 1
    await db.$transaction([
      db.enteredGrade.create({ data: { enrollmentId: a.e[0], offeringId: o, examId: exam, number: n, value: first ? '40' : '1', outOf: '40', savedById: s.admin, savedAt: NOW } }),
      db.enteredGrade.create({ data: { enrollmentId: b.e[0], offeringId: o, examId: exam, number: n, value: first ? '1' : '40', outOf: '40', savedById: s.admin, savedAt: NOW } }),
      db.class.update({ where: { id: s.classId }, data: { name: first ? 'صف أحمد' : 'صف بلال' } }),
      db.examQuestion.update({ where: { id: qs[0].id }, data: { state: first ? 'IN' : 'REMOVED' } }), db.examQuestion.update({ where: { id: qs[1].id }, data: { state: first ? 'REMOVED' : 'IN' } }),
    ])
    changes += 1
  }
  await change()
  const writer = (async () => { while (!stop) await change() })()
  const seen = new Set<string>()
  for (let i = 0; i < 150; i++) {
    const v = await getReadyExam(exam, undefined, NOW), f = await getAnswers(exam, NOW); if (typeof v === 'string' || typeof f === 'string') throw new Error('refused')
    const text = v.classes[0].message!, name = names.find((x) => text.includes(`الصف: صف ${x}`))!
    expect(text.match(/\d+\. .*/g)).toEqual([`1. ${name}`]); seen.add(name)
    expect(f.data.questions.length).toBe(1)
    const className = f.data.facts[1][1].slice(1, -1), q = f.data.questions[0].text.lines[0]
    const { questionId } = qs[className === 'صف أحمد' ? 0 : 1]
    expect(q.replaceAll('\u200D\u200B\u200D', '')).toBe((await db.questionVersion.findFirstOrThrow({ where: { questionId } })).text)
  }
  stop = true; await writer
  expect(changes).toBeGreaterThan(20); expect(seen.size).toBe(2)
})
