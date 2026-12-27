import type { Prisma } from '@/generated/prisma/client'

export type StartedStudent = { studentId: string; makeupId: string | null }

/**
 * 10.12: the one check for "a student started this exam or makeup exam": one entry per attempt.
 * Spec 7 puts its query here. A test replaces it with setStarted()
 */
let find: (tx: Prisma.TransactionClient, examId: string) => Promise<StartedStudent[]> = async () => []
export const startedStudents = (tx: Prisma.TransactionClient, examId: string) => find(tx, examId)
export const setStarted = (query: typeof find) => { find = query }

/** 16.7: which of these rows a student answered. Spec 7 puts its query here */
let findAnswered: (tx: Prisma.TransactionClient, ids: string[]) => Promise<Set<string>> = async () => new Set()
export const answeredIntro = (tx: Prisma.TransactionClient, ids: string[]) => findAnswered(tx, ids)
export const setAnswered = (query: typeof findAnswered) => { findAnswered = query }
