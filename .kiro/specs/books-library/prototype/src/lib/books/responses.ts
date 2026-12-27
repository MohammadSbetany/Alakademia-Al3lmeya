export const PRIVATE = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'x-accel-buffering': 'no' }
export type Problem = 'session' | 'forbidden' | 'hidden' | 'updated' | 'storage'
const STATUS: Record<Problem, number> = { session: 401, forbidden: 403, hidden: 403, updated: 409, storage: 503 }
export const problemStatus = (reason: Problem) => STATUS[reason]
export const problem = (reason: Problem) => Response.json({ reason }, { status: STATUS[reason], headers: PRIVATE })
