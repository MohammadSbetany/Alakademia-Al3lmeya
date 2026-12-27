import type { Prisma } from '@/generated/prisma/client'

type Tx = Prisma.TransactionClient
/** One entry for each attempt. `makeupId`: in this makeup exam, not in the exam itself */
export type StartedStudent = { studentId: string; makeupId: string | null }

// Spec 7 (exam-taking) puts its queries in here. Until then nobody can start an exam

/** 10.12: the one check for "a student started this exam or its makeup exam" */
let findStarted = async (_tx: Tx, _examId: string): Promise<StartedStudent[]> => []
export const startedStudents = (tx: Tx, examId: string) => findStarted(tx, examId)
/** Only for tests */
export const setStarted = (query: typeof findStarted) => {
  findStarted = query
}

/** 16.7: which of these questions before the exam a student answered */
let findAnswered = async (_tx: Tx, _ids: string[]): Promise<Set<string>> => new Set()
export const answeredIntro = (tx: Tx, ids: string[]) => findAnswered(tx, ids)
/** Only for tests */
export const setAnswered = (query: typeof findAnswered) => {
  findAnswered = query
}
