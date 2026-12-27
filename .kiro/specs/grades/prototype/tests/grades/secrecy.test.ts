import { expect, it } from 'vitest'
import { loadFacts, loadStudentFacts } from '@/lib/db/queries/grade-facts'
import { saveActivities } from '@/lib/grades/activities'
import { teacherRow } from '@/lib/grades/staff-view'
import { partialText, partName } from '@/lib/grades/student-view'
import { isReady, subjectGrade } from '@/lib/grades/subject'
import { at, db, exam, fill, gradeSchool, makeup, NOW, page, release, sit } from './school'

/** One school in which almost everything about the student is hidden, in every way that this spec knows */
async function hiddenWorld() {
  const s = await gradeSchool(3, ['فقه@1', 'سيرة@1', 'تفسير@2']), [me, other, third] = s.students, [o1, o2, o3] = s.offerings
  // 1: final. 2: the results of the final exam come out in an hour. 3: my own makeup exam is open, so I do not see the result that the others see
  await fill(s, me, 0, [2, 1], '15'); await fill(s, other, 0, [1, 1], '9'); await release(s, o1, NOW, [me.e[0]])
  await db.exam.update({ where: { id: s.exams[o2].final }, data: { startsAt: new Date(NOW.getTime() - 25 * 3_600_000), endsAt: new Date(NOW.getTime() - 23 * 3_600_000) } })
  await fill(s, me, 1, [2, 1], '13'); await fill(s, me, 2, [1, 2], '11'); await fill(s, third, 1, [2, 2], '20')
  await makeup(s, me.id, s.exams[o3].midterm, new Date(NOW.getTime() - 3_600_000), 4)
  const { subjectId } = await db.offering.findUniqueOrThrow({ where: { id: o2 } })
  const draft = await exam(s.admin, o2, subjectId, 'ADDITIONAL', '15', '2027-06-20', 'اختبار مفاجئ')
  await db.exam.update({ where: { id: draft }, data: { publishedAt: null } })
  let r = 0
  /** Changes only what this student must not know now (12.3, 12.7, 14.5) */
  const change = async () => {
    r += 1
    const secret = [[me.e[1], s.exams[o2].final, o2], [me.e[2], s.exams[o3].midterm, o3]] as const
    await db.$executeRaw`ALTER TABLE answer_keys DISABLE TRIGGER refuse_update`
    for (const [, examId] of secret) await db.$executeRaw`UPDATE answer_keys k SET correct_key = correct_key % 2 + 1 FROM exam_questions q WHERE q.question_id = k.question_id AND q.exam_id = ${examId}::uuid AND q.position <= ${r % 2 + 1}`
    await db.$executeRaw`ALTER TABLE answer_keys ENABLE TRIGGER refuse_update`
    for (const [enrollmentId, examId, offeringId] of secret) {
      await db.enteredGrade.create({ data: { enrollmentId, offeringId, examId, number: r, value: r % 3 === 0 ? null : r % 13 * 3, outOf: 40, savedById: s.admin, savedAt: NOW } })
      await db.enteredGrade.create({ data: { enrollmentId, offeringId, number: 1 + r, value: r % 4 === 3 ? null : 20 - r % 10 * 2, outOf: 20, savedById: s.teacher, savedAt: NOW } })
      await db.examResultDecision.create({ data: { enrollmentId, offeringId, examId, number: r, kind: 'KEPT', points: 0, total: 10 + r, decidedById: s.admin, decidedAt: NOW } })
    }
    await db.exam.update({ where: { id: draft }, data: { name: `اختبار ${r}`, percentage: 5 * (r % 20) } })
    // The other students: grades, releases
    await db.enteredGrade.create({ data: { enrollmentId: other.e[0], offeringId: o1, number: 1 + r, value: r % 20, outOf: 20, savedById: s.teacher, savedAt: NOW } })
    if (r === 1) await db.gradeRelease.create({ data: { enrollmentId: other.e[0], releasedAt: NOW, releasedById: s.admin } })
    if (r === 2) await sit(third, s.exams[o1].midterm, 1, third.e[0])
  }
  return { s, me, change }
}
async function saysNothing(change: () => Promise<void>, response: () => Promise<unknown>): Promise<boolean> {
  const all: string[] = []
  for (let i = 0; i < 4; i++) { all.push(JSON.stringify(await response())); await change() }
  return new Set(all).size === 1
}

it('a response to a student does not change when only hidden data changes, and planted mistakes are found', async () => {
  const world = await hiddenWorld()
  const { me, s } = world, facts = () => loadStudentFacts(db, [me.id], NOW)
  const mine = { ...world, all: async (f: (x: Awaited<ReturnType<typeof facts>>) => unknown) => f(await facts()) }
  const first = await page(me.id)
  expect(JSON.stringify(first)).toContain('75') // The page is not empty: the final grade is there
  const real: Record<string, () => Promise<unknown>> = {
    'the page with averages': () => page(me.id),
    'a refused action': () => saveActivities(at(me.id, 'STUDENT', NOW), { offeringId: s.offerings[1], percentage: '20', grades: [{ id: me.e[1], value: '3', seen: [null] }] }),
  }
  const mistakes: Record<string, () => Promise<unknown>> = {
    'the sum of staff': () => mine.all((x) => x.map((e) => { const g = subjectGrade(e); return partialText(g.value, g.of) })),
    'ready for the release': () => mine.all((x) => x.map((e) => isReady(e))),
    'the number of missing parts': () => mine.all((x) => x.map((e) => subjectGrade(e).missing.length)),
    'the parts with a draft': () => mine.all((x) => x.map((e) => subjectGrade(e).parts.map(partName))),
    'only the order': () => mine.all((x) => x.toSorted((a, b) => Number(subjectGrade(b).value.n * subjectGrade(a).value.d - subjectGrade(a).value.n * subjectGrade(b).value.d)).map((e) => e.offering.subject)),
    'the row of a teacher': () => mine.all((x) => x.map(teacherRow)),
    'when it was saved': () => mine.all((x) => x.map((e) => [...e.entered.values()].map((v) => v.number))),
  }
  for (const [name, response] of Object.entries({ ...real, ...mistakes })) {
    expect([name, await saysNothing(world.change, response)]).toEqual([name, name in real])
  }
})

it('a teacher learns nothing from an exam before its results are released', async () => {
  const s = await gradeSchool(1, ['فقه@1']), [me] = s.students, [o] = s.offerings
  await fill(s, me, 0, [2, 1], '15')
  await db.exam.update({ where: { id: s.exams[o].final }, data: { startsAt: new Date(NOW.getTime() - 25 * 3_600_000), endsAt: new Date(NOW.getTime() - 23 * 3_600_000) } })
  let r = 0
  const change = async () => {
    r += 1
    await db.enteredGrade.create({ data: { enrollmentId: me.e[0], offeringId: o, examId: s.exams[o].final, number: r, value: r, outOf: 40, savedById: s.admin, savedAt: NOW } })
    await db.$executeRaw`ALTER TABLE answer_keys DISABLE TRIGGER refuse_update`
    await db.$executeRaw`UPDATE answer_keys k SET correct_key = correct_key % 2 + 1 FROM exam_questions q WHERE q.question_id = k.question_id AND q.exam_id = ${s.exams[o].final}::uuid AND q.position <= ${r % 2 + 1}`
    await db.$executeRaw`ALTER TABLE answer_keys ENABLE TRIGGER refuse_update`
  }
  const row = async () => (await loadFacts(db, me.e, NOW)).map(teacherRow)
  expect((await row())[0].grade).toBe('علامة جزئية: 55 من 60 حتى الآن')
  expect(await saysNothing(change, row)).toBe(true)
  expect(await saysNothing(change, async () => (await loadFacts(db, me.e, NOW)).map((e) => subjectGrade(e).complete ? subjectGrade(e).value.n.toString() : ''))).toBe(false)
})
