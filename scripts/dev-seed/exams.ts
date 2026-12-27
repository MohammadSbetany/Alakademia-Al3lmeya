import { hebronMoment } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import {
  addQuestions, cancelExam, createExam, giveMakeups, publishExam, saveIntro, updateExam, type IntroInput,
} from '@/lib/exams'
import { requestMakeup } from '@/lib/exams/request-makeup'
import { sit } from './attempts'
import type { Person } from './people'
import { someQuestions } from './questions'
import { addDays, as, done, fullHour, hoursAfter, minutesAfter, pastMoment, seedId, together, type World } from './tools'

// One function for each exam, with everything that happened in it. Together they are in all six states

type Plan = { startsAt: Date; endsAt: Date; durationMinutes: number; questions: string[]; shuffle?: boolean }

/** The midterm or final that every offering has. Null: an earlier run used it, or someone has worked on it */
async function untouched(offeringId: string, type: 'MIDTERM' | 'FINAL'): Promise<string | null> {
  const exam = await db.exam.findFirst({
    where: { offeringId, type, startsAt: null, publishedAt: null, cancelledAt: null, questions: { none: {} } },
    select: { id: true },
  })
  return exam?.id ?? null
}

/** The moment at which all exams were prepared */
const preparedAt = ({ now, begin }: World) => pastMoment(now, begin, '12:00')

/** Admin sets the dates, the teacher chooses the questions and publishes */
export async function publish(world: World, teacher: Person, examId: string, plan: Plan): Promise<void> {
  const { questions, shuffle = false, ...dates } = plan
  const moment = preparedAt(world)
  const { name, startsAt, endsAt, durationMinutes, shuffleQuestions, shuffleOptions } =
    await db.exam.findUniqueOrThrow({ where: { id: examId } })
  const seen = { name, startsAt, endsAt, durationMinutes, shuffleQuestions, shuffleOptions }
  const wanted = { name, ...dates, shuffleQuestions: shuffle, shuffleOptions: shuffle }
  await done((confirmed) => updateExam(as(world.people.admin, moment), { examId, seen, wanted, confirmed }))
  await done((confirmed) => addQuestions(as(teacher, moment), { examId, questionIds: questions, confirmed }))
  await done(() => publishExam(as(teacher, moment), { examId }))
}

const INTRO: IntroInput[] = [
  { id: null, type: 'CHECKBOXES', text: 'قرأت تعليمات الامتحان', boxes: ['أوافق على التعليمات'], required: true },
  { id: null, type: 'OPEN', text: 'هل لديك ملاحظة قبل البدء؟', boxes: [], required: false },
]

/**
 * Running, for both classes: one student is in it now, and one has submitted. The first student has not started it: the
 * project owner can do that, and until then practice is closed for them in this subject.
 */
async function runningMidterm(world: World): Promise<void> {
  const { now, people, fiqh } = world
  const examId = await untouched(fiqh.offeringId, 'MIDTERM')
  if (!examId) return
  const startsAt = hoursAfter(fullHour(now), -3)
  await publish(world, people.teacher, examId, {
    // The longest time that the site allows, so that a running attempt lasts for the whole day
    startsAt, endsAt: hoursAfter(startsAt, 5 * 24), durationMinutes: 600, shuffle: true,
    questions: await someQuestions(fiqh.subjectId, 0, 10),
  })
  await done(() => saveIntro(as(people.admin, preparedAt(world)), { examId, seen: [], questions: INTRO }))
  await sit(people.third, examId, { startsAt: minutesAfter(now, -150), answered: 10, right: 8, submittedAfter: 30 })
  await sit(people.second, examId, { startsAt: minutesAfter(now, -5), answered: 4, right: 3 })
}

/** Published, and starts in ten days */
async function comingFinal(world: World): Promise<void> {
  const { today, people, fiqh } = world
  const examId = await untouched(fiqh.offeringId, 'FINAL')
  if (!examId) return
  const day = addDays(today, 10)
  await publish(world, people.teacher, examId, {
    startsAt: hebronMoment(day, '10:00'), endsAt: hebronMoment(day, '13:00'), durationMinutes: 90,
    questions: await someQuestions(fiqh.subjectId, 10, 15),
  })
}

/**
 * Released: it ended two weeks ago. Two students submitted, one ran out of time, one gave no answer, and one had a makeup
 * exam whose better result replaced the first one.
 */
async function releasedMidterm(world: World): Promise<void> {
  const { today, people, tafsir } = world
  const examId = await untouched(tafsir.offeringId, 'MIDTERM')
  if (!examId) return
  const at = (days: number, time: string) => hebronMoment(addDays(today, days), time)
  await publish(world, people.teacher, examId, {
    startsAt: at(-16, '10:00'), endsAt: at(-14, '12:00'), durationMinutes: 60,
    questions: await someQuestions(tafsir.subjectId, 0, 10),
  })
  await sit(people.first, examId, { startsAt: at(-16, '10:05'), answered: 10, right: 9, submittedAfter: 35 })
  await sit(people.second, examId, { startsAt: at(-16, '11:00'), answered: 10, right: 10, submittedAfter: 28 })
  await sit(people.fourth, examId, { startsAt: at(-15, '18:00'), answered: 6, right: 5 })
  await sit(people.fifth, examId, { startsAt: at(-15, '20:00'), answered: 0, right: 0 })
  await sit(people.sixth, examId, { startsAt: at(-14, '09:00'), answered: 3, right: 2, submittedAfter: 12 })
  await done(() => requestMakeup(as(people.sixth, at(-14, '16:00')), { examId, reason: 'انقطع الإنترنت أثناء الامتحان' }))
  const makeup = { examId, studentIds: [people.sixth.id], startsAt: at(-12, '10:00'), endsAt: at(-11, '12:00') }
  await done((confirmed) => giveMakeups(as(people.admin, at(-13, '09:00')), { ...makeup, confirmed }))
  await sit(people.sixth, examId, { startsAt: at(-12, '16:00'), answered: 10, right: 8, submittedAfter: 40 })
}

/** A draft: it has questions, and no dates */
async function draftFinal(world: World): Promise<void> {
  const { people, tafsir } = world
  const examId = await untouched(tafsir.offeringId, 'FINAL')
  if (!examId) return
  const questionIds = await someQuestions(tafsir.subjectId, 10, 8)
  const teacher = as(people.teacher, preparedAt(world))
  await done((confirmed) => addQuestions(teacher, { examId, questionIds, confirmed }))
}

/** Ended some hours ago. Admin has not decided about a request yet, so the results wait */
async function endedMidterm(world: World): Promise<void> {
  const { now, people, tafsir } = world
  const examId = await untouched(tafsir.eveningOfferingId, 'MIDTERM')
  if (!examId) return
  const endsAt = hoursAfter(fullHour(now), -6)
  await publish(world, people.otherTeacher, examId, {
    startsAt: hoursAfter(endsAt, -24), endsAt, durationMinutes: 60, questions: await someQuestions(tafsir.subjectId, 18, 10),
  })
  await sit(people.transferred, examId, { startsAt: hoursAfter(endsAt, -3), answered: 10, right: 6, submittedAfter: 45 })
  await done(() => requestMakeup(as(people.third, hoursAfter(endsAt, 1)), { examId, reason: 'كنت مريضًا يوم الامتحان' }))
}

/** One can be tried for some days, and one was cancelled */
async function demoExam(world: World, key: 'open' | 'cancelled', name: string): Promise<void> {
  const { now, today, people: { teacher }, tafsir } = world
  const id = seedId('demo', key)
  if (await db.exam.findUnique({ where: { id } })) return
  const exam = { id, offeringId: tafsir.offeringId, type: 'DEMO' as const, name, percentage: null }
  await done((confirmed) => createExam(as(teacher, preparedAt(world)), { ...exam, confirmed }))
  await publish(world, teacher, id, {
    startsAt: hebronMoment(addDays(today, -1), '10:00'), endsAt: hebronMoment(addDays(today, 9), '22:00'),
    durationMinutes: 30, questions: await someQuestions(tafsir.subjectId, 4, 6),
  })
  if (key === 'open') return
  const moment = pastMoment(now, addDays(today, -2))
  await done((confirmed) => cancelExam(as(teacher, moment), { examId: id, confirmed }))
}

export const seedExams = (world: World): Promise<void> => together([
  releasedMidterm(world),
  endedMidterm(world),
  runningMidterm(world),
  comingFinal(world),
  draftFinal(world),
  demoExam(world, 'open', 'مراجعة الوحدة الأولى'),
  demoExam(world, 'cancelled', 'مراجعة ملغاة'),
])
