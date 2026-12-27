import { z } from 'zod'

// The only address to which a login may return (exam-taking 17.5). The value from outside is checked as an ID,
// and the address is built here again, so no other site and no other page of this site is possible

const id = z.uuid()

/** Null for everything that is not exactly one ID */
export const readExamId = (value: unknown): string | null => id.safeParse(value).data?.toLowerCase() ?? null

export const examPath = (examId: string) => `/exams/${examId}`
