import type { Outcome } from '@/lib/academics'
import type { StoredContent } from './content'

/** With the correct answer, so only for admin and the teachers of the subject */
export type BankQuestion = StoredContent & { id: string; version: number; hidden: boolean }

/**
 * The question that stops a save. duplicate: 3.7. similar: 3.8, `addAnyway` goes on. changed: 4.8, somebody saved first.
 * changedInBank: a correction in an exam would overwrite a version of the bank that the page did not show.
 */
export type Twin = {
  success: false
  reason: 'duplicate' | 'similar' | 'changed' | 'changedInBank'
  question: BankQuestion
}
export type SaveOutcome<T> = Outcome<T> | Twin
