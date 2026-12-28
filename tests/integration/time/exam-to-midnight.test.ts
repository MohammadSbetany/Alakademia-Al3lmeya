import { describe, expect, it } from 'vitest'
import { hebronMoment } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { ownExam } from '@/lib/db/queries/own-exams'
import { leaves } from '../exam-taking/world'
import { factOf, gradeSchool, gradeStudent, NOW, parts, transfer } from '../grades/world'

// An exam that ends at 00:00 ended with the day before (exam-taking 1.2, grades 3.2): on the new day nobody could take it
const MIDNIGHT = hebronMoment('2026-11-11', '00:00')
const evening = { startsAt: hebronMoment('2026-11-10', '20:00'), endsAt: MIDNIGHT }

const KEY = 'a@1'

/** A school with a midterm on November 10, from 20:00 to this end */
async function schoolUntil(endsAt: Date) {
  const s = await gradeSchool(0)
  const examId = s.exams[KEY].midterm
  await db.exam.update({ where: { id: examId }, data: { ...evening, endsAt } })
  const state = async (studentId: string) => (await ownExam(db, studentId, examId, hebronMoment('2026-11-11', '10:00')))?.state ?? 'none'
  return { s, state }
}

describe('an exam that ends at midnight', () => {
  it('belongs to a student who left on its day, and not to one who came on the new day', async () => {
    const { s, state } = await schoolUntil(MIDNIGHT)
    const left = await gradeStudent(s)
    await leaves(left.id, '2026-11-10')
    const inTime = await gradeStudent(s, [KEY], '2026-11-10')
    const late = await gradeStudent(s, [KEY], '2026-11-11')
    expect([await state(left.id), await state(inTime.id), await state(late.id)]).toEqual(['MISSED', 'MISSED', 'none'])
    // No 0 for an exam that nobody could take any more
    expect(await parts(inTime.e[KEY])).toMatch(/^ZERO 0\/20,/)
    expect(await parts(late.e[KEY])).toMatch(/^NO GRADE,/)
    expect((await factOf(late.e[KEY], NOW)).offering.exams[0].endDay).toBe('2026-11-10')
  })

  it('ends on the new day when it runs one minute longer', async () => {
    const { s, state } = await schoolUntil(hebronMoment('2026-11-11', '00:01'))
    const came = await gradeStudent(s, [KEY], '2026-11-11')
    expect(await state(came.id)).toBe('MISSED')
    expect(await parts(came.e[KEY])).toMatch(/^ZERO 0\/20,/)
  })

  it('moves the 0 of the old class when the exam of the new class was over before (8.2)', async () => {
    const from = await gradeSchool(1)
    const to = await gradeSchool(0, [KEY], { tag: from.tag })
    await db.exam.update({ where: { id: to.exams[KEY].midterm }, data: evening })
    const moved = await transfer(from, from.students[0], to, '2026-11-11')
    expect(await parts(moved.e[KEY])).toMatch(/^MOVED 0\/20,/)
  })
})
