// Student pages and their actions import the exact files, because operations.ts reads the correct answers
export { createPractice, type Created, type NewPractice } from './create'
export { savePractice, type Saved } from './operations'
export { examName, MAX_QUESTIONS, MIN_QUESTIONS, timeIsOver } from './rules'
