export const MIN_QUESTIONS = 5
export const MAX_QUESTIONS = 30
export const REPORTS_PER_DAY = 20
export const MAX_REPORT = 500
const DAY = 24 * 60 * 60_000

/** 3.6 and 4.3: 24 hours after the creation, and again 24 hours after the submission */
export const timeIsOver = (from: Date, now: Date): boolean => now.getTime() >= from.getTime() + DAY
