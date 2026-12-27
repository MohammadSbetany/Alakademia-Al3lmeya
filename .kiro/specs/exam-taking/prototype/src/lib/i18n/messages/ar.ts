import { academicsMessages as a } from './academics'
import { messages as base } from './base-ar'
import { examTakingMessages as t } from './exam-taking'
import { lecturesMessages as l } from './lectures'
import { examsMessages as e } from './exams'
export const messages = {
  ...base, ...a, ...l, ...e, ...t,
  ui: { ...base.ui, ...a.ui }, auth: { ...base.auth, ...a.auth }, warning: { ...a.warning, ...l.warning, ...e.warning },
} as const
