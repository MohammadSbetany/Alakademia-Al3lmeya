import { expect, it } from 'vitest'
import { db } from '@/lib/db'
import { teacherWork } from '@/lib/db/queries/exam-pages'
import { activitiesPage } from '@/lib/db/queries/grade-pages'
import { ACTIVITIES } from '@/lib/grades'
import { enter, gradeSchool, gradeStudent, NOW, release } from '../grades/world'

// A file of its own: the world of the grades makes the year 2026 itself, like the world of the exams

it('the work of a teacher has the offerings where activities grades are missing, only after the final exam', async () => {
  const KEY = 'a@2' // Its final exam ends ten days before NOW
  const s = await gradeSchool(3, [KEY])
  const offeringId = s.c.o[KEY]
  const missing = async (now = NOW, id = s.teacher) =>
    (await teacherWork(db, id, now)).map((work) => [work.kind, work.offeringId, work.kind === 'ACTIVITIES' && work.students])
  expect(await missing(new Date('2027-06-10T11:59:00Z'))).toEqual([])
  expect(await missing()).toEqual([['ACTIVITIES', offeringId, 3]])
  for (const id of [(await gradeSchool(1, [KEY])).teacher, s.admin, s.students[0].id]) {
    expect((await missing(NOW, id)).flat()).not.toContain(offeringId)
  }

  const [first, second, third] = s.students
  await enter(s, first.e[KEY], ACTIVITIES, '0')
  await enter(s, second.e[KEY], ACTIVITIES, '15')
  await enter(s, second.e[KEY], ACTIVITIES, null) // Taken away again
  await release(s, third.e[KEY])
  expect(await missing()).toEqual([['ACTIVITIES', offeringId, 1]])
  // The page behind the link says the same
  const { rows } = (await activitiesPage(db, { id: s.teacher, role: 'TEACHER' }, offeringId, NOW))!
  expect(rows.filter((row) => row.value === null && !row.released).map((row) => row.id)).toEqual([second.e[KEY]])
  await enter(s, second.e[KEY], ACTIVITIES, '15')
  expect(await missing()).toEqual([])

  // A final exam on paper has no dates: after the semester
  await db.exam.update({ where: { id: s.exams[KEY].final }, data: { publishedAt: null, startsAt: null, endsAt: null } })
  await gradeStudent(s)
  expect(await missing(new Date('2027-06-30T20:59:00Z'))).toEqual([])
  expect(await missing(new Date('2027-06-30T21:00:00Z'))).toEqual([['ACTIVITIES', offeringId, 1]])
  await db.offering.update({ where: { id: offeringId }, data: { activitiesPercentage: 0 } })
  expect(await missing(new Date('2027-07-05T09:00:00Z'))).toEqual([])
})
