import type { Outcome } from '@/lib/academics'
import type { StoredContent } from './content'

/** With the correct answer, so only for admin and the teachers of the subject */
export type BankQuestion = StoredContent & { id: string; version: number; hidden: boolean }

/** The question that stops a save. duplicate: 3.7. similar: 3.8, `addAnyway` goes on. changed: 4.8, somebody saved first */
export type Twin = { success: false; reason: 'duplicate' | 'similar' | 'changed'; question: BankQuestion }
export type SaveOutcome<T> = Outcome<T> | Twin
