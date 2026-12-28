// The made-up academy of `npm run measure:pages`: the development seed with every situation, the class of the phone tests
// with 35 students, and a running exam with 50 long questions. It also finds the addresses of the pages with an ID in them
import { randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import { createExam } from '@/lib/exams'
import { createQuestion } from '@/lib/question-bank'
import { prepareImport } from '@/lib/question-import'
import type { Ids } from '../tests/e2e/pages'
import { lines, makeDocx } from '../tests/unit/question-import/make-docx'
import { sit } from './dev-seed/attempts'
import { publish } from './dev-seed/exams'
import { ACCOUNTS } from './dev-seed/people'
import { as, done, hoursAfter, minutesAfter, seedId, SeedError } from './dev-seed/tools'
import { PHONE_STUDENTS, seedPhoneTest } from './phone-test-data'

export const QUESTIONS = 50
const LONG = 'ما حكم المسح على الخفين للمقيم والمسافر، وكم مدته لكل منهما، وما الدليل على ذلك من السنة النبوية الشريفة؟ '
// As long as a long question of a real exam (the same as in measure:exam)
const content = (number: number) => ({
  text: `سؤال ${number}: ${LONG.repeat(2)}`,
  options: ['يوم وليلة للمقيم وثلاثة أيام للمسافر', 'ثلاثة أيام لكل منهما', 'يوم واحد للمسافر', `لا مدة محددة ${number}`],
  correct: number % 4,
  difficulty: 'MEDIUM' as const,
})
const FILE = ['سؤال من ملف: كم يساوي 2 + 2؟', 'أ) 3', 'ب) 4', 'ج) 5', 'د) 6', 'الإجابة: ب', 'الصعوبة: سهل'].join('\n')

export type Login = { phoneNumber: string; idNumber: string }
export type Academy = {
  logins: { ADMIN: Login; TEACHER: Login; STUDENT: Login; examStudent: Login }
  /** For the pages of admin and teachers: the large class. For the pages of the student: the own things of student 1 */
  staff: Ids
  student: Ids
  /** The exam with 50 questions, which `examStudent` takes now */
  longExam: string
  rows: Record<string, number>
}

export async function measuredAcademy(now: Date): Promise<Academy> {
  const { world, place } = await seedPhoneTest(now)
  const { people, fiqh, tafsir, mainClassId } = world
  const { admin, teacher, first } = people
  const find = async <T>(row: Promise<T | null>, what: string): Promise<T> => {
    const found = await row
    if (!found) throw new SeedError(`measure.missing: ${what}`)
    return found
  }

  // The long exam, in the class of the phones. Its second student is in it now and has answered five questions
  const ctx = as(admin, minutesAfter(now, -60))
  const questionIds = Array.from({ length: QUESTIONS }, () => randomUUID())
  for (const [i, id] of questionIds.entries()) {
    const outcome = await createQuestion(ctx, { id, subjectId: place.subjectId, content: content(i + 1), addAnyway: true })
    if (!outcome.success) throw new SeedError('error' in outcome ? outcome.error : 'questionBank.duplicate')
  }
  const longExam = randomUUID()
  const exam = { id: longExam, offeringId: place.offeringId, type: 'DEMO' as const, name: 'قياس الصفحات: 50 سؤالًا', percentage: null }
  await done((confirmed) => createExam(as(teacher, minutesAfter(now, -60)), { ...exam, confirmed }))
  await publish(world, teacher, longExam, {
    startsAt: hoursAfter(now, -1), endsAt: hoursAfter(now, 48), durationMinutes: 120, questions: questionIds,
  })
  const phone = await find(db.user.findFirst({ where: { phoneNumber: PHONE_STUDENTS.android.phoneNumber }, select: { id: true } }), 'phone student')
  await sit({ id: phone.id, role: 'STUDENT' }, longExam, { startsAt: minutesAfter(now, -5), answered: 5, right: 4 })

  // A Word file that admin has read and not imported yet
  const file = makeDocx(lines(Array.from({ length: 20 }, (_, i) => FILE.replace('2 + 2', `${i + 2} + 2`)).join('\n\n')))
  const { previewId } = await done(() => prepareImport(admin, { subjectId: fiqh.subjectId, fileName: 'قياس الصفحات.docx', file }, now))

  const klass = await db.class.findUniqueOrThrow({ where: { id: place.classId }, select: { name: true, academicYearId: true } })
  const main = await db.class.findUniqueOrThrow({ where: { id: mainClassId }, select: { name: true } })
  const subjectName = async (id: string) => (await db.subject.findUniqueOrThrow({ where: { id }, select: { name: true } })).name
  const edition = await find(db.bookEdition.findFirst({ where: { subjectId: fiqh.subjectId }, select: { id: true, currentFileId: true } }), 'book')
  const question = async (subjectId: string) => {
    const found = await find(db.question.findFirst({
      where: { subjectId, hiddenAt: null }, orderBy: { id: 'asc' }, select: { id: true, versions: { select: { text: true }, take: 1 } },
    }), 'question')
    return { question: found.id, questionText: found.versions[0].text }
  }
  const lectureOf = async (offeringId: string, order: 'asc' | 'desc') =>
    (await find(db.lecture.findFirst({ where: { offeringId }, orderBy: { day: order }, select: { id: true } }), 'lecture')).id
  const enrollment = await find(db.enrollment.findFirst({
    where: { studentId: first.id, offeringId: tafsir.offeringId }, select: { id: true },
  }), 'enrollment')
  const readyExam = await find(db.exam.findFirst({ where: { offeringId: place.offeringId, type: 'MIDTERM' }, select: { id: true } }), 'midterm')
  const fiqhMidterm = await find(db.exam.findFirst({ where: { offeringId: fiqh.offeringId, type: 'MIDTERM' }, select: { id: true } }), 'running midterm')

  const shared = {
    account: first.id, year: klass.academicYearId, klass: place.classId, offering: place.offeringId, student: first.id,
    enrollment: enrollment.id, className: klass.name, subjectName: await subjectName(fiqh.subjectId), studentName: ACCOUNTS.first.fullName,
    subject: fiqh.subjectId, ...(await question(fiqh.subjectId)), preview: previewId,
    foreignLecture: await lectureOf(fiqh.offeringId, 'asc'), readyExam: readyExam.id,
    edition: edition.id, file: edition.currentFileId!,
    practiceSubject: tafsir.subjectId, practice: seedId('practice', 'unfinished'), practiceDone: seedId('practice', 'submitted'),
  }
  const { practiceSubject, practice, practiceDone, ...top } = shared
  const practices = { practiceSubject, practice, practiceDone }
  const staff: Ids = {
    ...top,
    own: {
      klass: place.classId, offering: place.offeringId, student: phone.id, className: klass.name,
      subjectName: await subjectName(place.subjectId), subject: place.subjectId, ...(await question(place.subjectId)),
      lecture: await lectureOf(place.offeringId, 'desc'), earlierLecture: await lectureOf(tafsir.offeringId, 'asc'),
      runningExam: longExam, exam: longExam, examName: exam.name, ...practices,
    },
  }
  const student: Ids = {
    ...top,
    own: {
      ...staff.own, klass: mainClassId, offering: tafsir.offeringId, student: first.id, className: main.name,
      subjectName: await subjectName(tafsir.subjectId), subject: tafsir.subjectId,
      // Student 1 has not started it: the page before the exam, with its questions
      runningExam: fiqhMidterm.id, exam: seedId('demo', 'open'),
    },
  }
  // A database that has been in use for a while knows how large its tables are
  await db.$executeRaw`ANALYZE`
  const rows = {
    accounts: await db.user.count(), classes: await db.class.count(), questions: await db.question.count(),
    exams: await db.exam.count(), lectures: await db.lecture.count(),
    'students in the large class': await db.classMembership.count({ where: { classId: place.classId } }),
  }
  return {
    logins: { ADMIN: ACCOUNTS.admin, TEACHER: ACCOUNTS.teacher, STUDENT: ACCOUNTS.first, examStudent: PHONE_STUDENTS.android },
    staff, student, longExam, rows,
  }
}
