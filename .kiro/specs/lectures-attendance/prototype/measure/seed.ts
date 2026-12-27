import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { it } from 'vitest'
import { hebronNow, toColumn } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { insertLectures } from '@/lib/db/queries/lectures'
it('seed', async () => {
  const { day } = hebronNow(new Date())
  const person = async (role: 'ADMIN' | 'TEACHER' | 'STUDENT', fullName: string) => { const id = randomUUID(); await db.user.create({ data: { id, fullName, phoneNumber: '0599000000', idNumberHmac: id, idNumberLast4: '0000', role } }); return id }
  const admin = await person('ADMIN', 'المدير'), teacher = await person('TEACHER', 'المعلم'), stranger = await person('TEACHER', 'معلم آخر')
  const y = await db.academicYear.create({ data: { startDate: toColumn('2026-09-01'), endDate: toColumn('2027-06-30'), semester1Start: toColumn('2026-09-01'), semester1End: toColumn('2027-01-15'), semester2Start: toColumn('2027-02-01'), semester2End: toColumn('2027-06-30') } })
  const subject = await db.subject.create({ data: { name: 'فقه' } })
  const o = await db.offering.create({ data: { subjectId: subject.id, academicYearId: y.id, semester: 'FIRST' } })
  await db.teacherAssignment.create({ data: { offeringId: o.id, teacherId: teacher, startedById: admin, startedOn: toColumn('2026-09-01') } })
  const c = await db.class.create({ data: { name: 'السنة الأولى أ', academicYearId: y.id, studyYear: 1 } })
  const first = ['محمد', 'أحمد', 'عبد الرحمن', 'يوسف', 'إبراهيم', 'خالد', 'عمر', 'علي'], last = ['التميمي', 'أبو سنينة', 'الجعبري', 'القواسمي', 'النتشة']
  for (let i = 0; i < 40; i++) {
    const s = await person('STUDENT', `${first[i % 8]} عبد الله ${first[(i * 3 + 1) % 8]} ${last[i % 5]}`)
    const a = await db.studentAction.create({ data: { studentId: s, createdAt: new Date() } })
    const m = await db.classMembership.create({ data: { studentId: s, classId: c.id, kind: 'MAIN', startedOn: toColumn('2026-09-01'), startActionId: a.id, openedAt: new Date() } })
    await db.enrollment.create({ data: { studentId: s, membershipId: m.id, offeringId: o.id, countedStudyYear: 1, countedYearSource: 'CLASS', startedOn: toColumn('2026-09-01'), startActionId: a.id } })
  }
  const lectures = Array.from({ length: 12 }, (_, i) => ({ id: randomUUID(), offeringId: o.id, day, start: `00:${String(i).padStart(2, '0')}`, end: '23:59' }))
  await insertLectures(db, lectures, new Date())
  writeFileSync('measure/seed.json', JSON.stringify({ admin, teacher, stranger, lectures, offeringId: o.id }))
})
