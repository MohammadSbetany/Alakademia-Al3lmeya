'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import {
  addNewQuestion, addQuestions, copyQuestions, correctQuestion, examInput, MAX_QUESTIONS, moveQuestion, refreshQuestion,
  removeQuestion, setPoints, validShare,
} from '@/lib/exams'
import { questionInput, type SaveOutcome } from '@/lib/question-bank'

// The questions of an exam: admin, and the teachers of the offering until the first start (14.1)

const { id, confirmed } = changeInput
const { content, addAnyway } = questionInput

const addedQuestions = z.strictObject({ examId: id, questionIds: z.array(id).min(1).max(MAX_QUESTIONS), confirmed })

export async function addQuestionsAction(raw: unknown): Promise<Outcome<{ added: number }>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, addedQuestions, raw, addQuestions)
}

const copiedQuestions = z.strictObject({ examId: id, fromExamId: id, confirmed })

export async function copyQuestionsAction(raw: unknown): Promise<Outcome<{ added: number }>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, copiedQuestions, raw, copyQuestions)
}

const removedQuestion = z.strictObject({ examId: id, examQuestionId: id, take: z.boolean(), confirmed })

/** `take: false` is "undo" (10.5) */
export async function removeQuestionAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, removedQuestion, raw, removeQuestion)
}

const movedQuestion = z.strictObject({ examId: id, examQuestionId: id, neighbourId: id, up: z.boolean(), confirmed })

export async function moveQuestionAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, movedQuestion, raw, moveQuestion)
}

const seenPoints = z.record(id, z.string().refine(validShare))
  .refine((seen) => Object.keys(seen).length >= 1 && Object.keys(seen).length <= MAX_QUESTIONS)
const newPoints = z.strictObject({ examId: id, seen: seenPoints, points: examInput.share, confirmed })

export async function setPointsAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newPoints, raw, setPoints)
}

const newQuestion = z.strictObject({ examId: id, id, content, addAnyway, confirmed })

/** Adds it to the bank and to the exam (8.5) */
export async function addNewQuestionAction(raw: unknown): Promise<SaveOutcome<{ added: number }>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newQuestion, raw, addNewQuestion)
}

const version = z.int().positive()
const refreshedQuestion = z.strictObject({ examId: id, examQuestionId: id, seenVersion: version, confirmed })

export async function refreshQuestionAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, refreshedQuestion, raw, refreshQuestion)
}

const correctedQuestion = z.strictObject({
  examId: id, examQuestionId: id, seenVersion: version, bankVersion: version.nullable(), content, addAnyway, confirmed,
})

export async function correctQuestionAction(raw: unknown): Promise<SaveOutcome<{ version: number }>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, correctedQuestion, raw, correctQuestion)
}
