import type { ChangeContext, Outcome } from '@/lib/academics/change'
import type { ContentInput } from '@/lib/question-bank/content'
import type { SaveOutcome } from '@/lib/question-bank/operations'
import type { IntroInput } from '@/lib/exams/intro'
import type { Settings } from '@/lib/exams/rules'
import type { MessageKey } from '@/lib/i18n'
import * as bank from '@/lib/question-bank/operations'
import * as files from '@/lib/question-import/operations'
import * as exams from '@/lib/exams/operations'
import * as makeups from '@/lib/exams/makeups'
import * as intro from '@/lib/exams/intro'

// The operations of the design, checked against the code
type Confirmed = { confirmed: string[] } // Fingerprints of the warnings that admin saw
type Op<I, T = null> = (ctx: ChangeContext, input: I) => Promise<Outcome<T>>
/** Can also answer with the question that stops the save: duplicate (3.7), similar (3.8), changed (4.8) */
type Save<I, T> = (ctx: ChangeContext, input: I) => Promise<SaveOutcome<T>>
type Period = { startsAt: Date; endsAt: Date }
type Refused = { studentId: string; name: string; error: MessageKey }
type Edit = { seenVersion: number; content: ContentInput; addAnyway: boolean }

type Bank = {
  createQuestion: Save<{ id: string; subjectId: string; content: ContentInput; addAnyway: boolean }, { id: string }>
  editQuestion: Save<{ id: string } & Edit, { version: number }>
  setHidden: Op<{ id: string; hidden: boolean }>
}
type Import = {
  prepareImport: (admin: { id: string }, input: { subjectId: string; fileName: string; file: Buffer }, now: Date) => Promise<Outcome<{ previewId: string }>>
  importQuestions: Op<{ previewId: string; changed: number[] }, { imported: number; skipped: number }> // changed: other than selected at first
  hideImport: Op<{ importId: string }, { hidden: number }>
}
type Exams = {
  createExam: Op<{ id: string; offeringId: string; name: string; type: 'ADDITIONAL' | 'DEMO'; percentage: string | null }, { id: string }>
  updateExam: Op<{ examId: string; seen: Settings; wanted: Settings } & Confirmed> // W27 W28 W29 W30 W35
  addQuestions: Op<{ examId: string; questionIds: string[] } & Confirmed, { added: number }> // W28 W35, also below
  copyQuestions: Op<{ examId: string; fromExamId: string } & Confirmed, { added: number }>
  addNewQuestion: Save<{ examId: string; id: string; content: ContentInput; addAnyway: boolean } & Confirmed, { added: number }>
  removeQuestion: Op<{ examId: string; examQuestionId: string; take: boolean } & Confirmed> // take: false is "تراجع"
  moveQuestion: Op<{ examId: string; examQuestionId: string; neighbourId: string } & Confirmed>
  setPoints: Op<{ examId: string; seen: Record<string, string>; points: string } & Confirmed>
  correctQuestion: Save<{ examId: string; examQuestionId: string; alsoInBank: boolean } & Edit & Confirmed, { version: number }>
  refreshQuestion: Op<{ examId: string; examQuestionId: string; seenVersion: number }>
  publishExam: Op<{ examId: string }>
  unpublishExam: Op<{ examId: string }>
  cancelExam: Op<{ examId: string } & Confirmed> // W31
  restoreExam: Op<{ examId: string }>
}
type Makeups = {
  giveMakeups: Op<{ examId: string; studentIds: string[] } & Period & Confirmed, { given: string[]; refused: Refused[] }> // W30 W32 W33 W34 W9
  changeMakeup: Op<{ makeupId: string; seen: Period } & Period & Confirmed> // W29 W30 W32
  withdrawMakeup: Op<{ makeupId: string } & Confirmed> // W36
  requestMakeup: Op<{ examId: string; reason: string }> // The only operation of a student
  rejectRequest: Op<{ requestId: string; note: string }>
}
type Intro = { saveIntro: Op<{ examId: string; seen: string[]; questions: IntroInput[] }, { ids: string[] }> }

export const checked: [Bank, Import, Exams, Makeups, Intro] = [bank, files, exams, makeups, intro]
