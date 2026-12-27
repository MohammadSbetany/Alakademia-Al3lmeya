import { hebronMoment } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { addQuestions, correctQuestion, publishExam, updateExam } from '@/lib/exams'
import { CLASSES, join, klass, offering } from './academics'
import { sit } from './attempts'
import { someQuestions } from './questions'
import { addDays, as, done, pastMoment, SeedError, type World } from './tools'

// For the ready results of admin: a subject of التفسير that two classes of the second study year share, with a midterm
// where only one class has full marks, and a final that was corrected after its results. Its own offering, students and
// class, so that nothing of the other parts changes

const EVENING = 'صف تجريبي سنة ثانية مسائي'

type Sitting = { days: number; from: number; count: number; rightOfEvening: number }

/** Admin sets the dates, chooses the questions and publishes. Then both students take it, and it ends days ago */
async function held(world: World, examId: string, { days, from, count, rightOfEvening }: Sitting): Promise<void> {
  const { now, today, begin, people: { admin, topScorer, secondYearEvening }, tafsir } = world
  const moment = pastMoment(now, begin, '12:00')
  const at = (ago: number, time: string) => hebronMoment(addDays(today, -ago), time)
  const { name, startsAt, endsAt, durationMinutes, shuffleQuestions, shuffleOptions } =
    await db.exam.findUniqueOrThrow({ where: { id: examId } })
  const seen = { name, startsAt, endsAt, durationMinutes, shuffleQuestions, shuffleOptions }
  const wanted = {
    name, startsAt: at(days + 1, '10:00'), endsAt: at(days, '12:00'), durationMinutes: 60,
    shuffleQuestions: false, shuffleOptions: false,
  }
  await done((confirmed) => updateExam(as(admin, moment), { examId, seen, wanted, confirmed }))
  const questionIds = await someQuestions(tafsir.subjectId, from, count)
  await done((confirmed) => addQuestions(as(admin, moment), { examId, questionIds, confirmed }))
  await done(() => publishExam(as(admin, moment), { examId }))
  const sitting = { startsAt: at(days + 1, '11:00'), answered: count, submittedAfter: 30 }
  await sit(topScorer, examId, { ...sitting, right: count })
  await sit(secondYearEvening, examId, { ...sitting, right: rightOfEvening })
}

/** Only the text of one question, so its answer stays right */
async function correct({ now, today, people: { admin } }: World, examId: string): Promise<void> {
  const row = await db.examQuestion.findFirstOrThrow({
    where: { examId }, orderBy: { position: 'asc' }, include: { questionVersion: { include: { answerKey: true } } },
  })
  const { text, options, optionKeys, answerKey } = row.questionVersion
  const content = {
    text: `${text} (بعد التصحيح)`, options: options as string[],
    correct: (optionKeys as number[]).indexOf(answerKey!.correctKey), difficulty: answerKey!.difficulty,
  }
  const input = { examId, examQuestionId: row.id, seenVersion: row.version, content, bankVersion: null, addAnyway: true }
  const moment = pastMoment(now, addDays(today, -2), '10:00')
  await done(async (confirmed) => {
    const outcome = await correctQuestion(as(admin, moment), { ...input, confirmed })
    // Somebody has changed the question at this moment
    if ('reason' in outcome) throw new SeedError('academics.staleData')
    return outcome
  })
}

export async function seedReadyResults(world: World): Promise<void> {
  const { now, begin, people: { admin, topScorer, secondYearEvening }, tafsir, mainClassId } = world
  // Made by an earlier run: whatever happened to it since then stays
  if (await db.class.findFirst({ where: { name: EVENING } })) return

  const ctx = as(admin, pastMoment(now, begin))
  const { academicYearId } = await db.class.findUniqueOrThrow({ where: { id: mainClassId } })
  const { semester } = await db.offering.findUniqueOrThrow({ where: { id: tafsir.offeringId } })
  const morning = await klass(ctx, CLASSES.second, academicYearId, 2)
  const evening = await klass(ctx, EVENING, academicYearId, 2)
  // Not the offering of the first study year
  const shared = await offering(ctx, { classId: evening, subjectId: tafsir.subjectId, semester })
  await offering(ctx, { classId: morning, subjectId: tafsir.subjectId, semester, shared })
  await join(ctx, topScorer, morning, [shared])
  await join(ctx, secondYearEvening, evening, [shared])

  const examId = async (type: 'MIDTERM' | 'FINAL') =>
    (await db.exam.findFirstOrThrow({ where: { offeringId: shared, type }, select: { id: true } })).id
  await held(world, await examId('MIDTERM'), { days: 10, from: 0, count: 10, rightOfEvening: 7 })
  const final = await examId('FINAL')
  await held(world, final, { days: 5, from: 10, count: 8, rightOfEvening: 5 })
  await correct(world, final)
}
