/** For every answer with a page or a file. The last one stops nginx from collecting the whole file first */
export const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store', 'X-Accel-Buffering': 'no' }

/** Why a page or a file is not given. The reader and the page /books/problem have a message for each */
export type Problem = 'forbidden' | 'hidden' | 'updated' | 'storage'

export const PROBLEM_STATUS: Record<Problem, number> = { forbidden: 403, hidden: 403, updated: 409, storage: 503 }

export const problem = (reason: Problem): Response =>
  Response.json({ reason }, { status: PROBLEM_STATUS[reason], headers: PRIVATE_HEADERS })
