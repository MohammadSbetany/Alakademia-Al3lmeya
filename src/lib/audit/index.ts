import type { Prisma } from '@/generated/prisma/client'
import { createAuditLog, createAuditLogs } from '@/lib/db/queries/audit-logs'

export type AuditAction =
  | 'account_created'
  | 'account_deactivated'
  | 'account_reactivated'
  | 'account_name_updated'
  | 'account_phone_updated'
  | 'account_id_updated'
  | 'admin_created'
  | 'login_rate_limited'
  | 'login_failed'
  | 'system_initialized'
  | 'database_restored' // From the terminal, without a user
  // Academic structure
  | 'academic_year_created'
  | 'academic_year_updated'
  | 'academic_year_deleted'
  | 'subject_created'
  | 'subject_updated'
  | 'subject_deleted'
  | 'class_created'
  | 'class_updated'
  | 'class_deleted'
  | 'class_subject_added'
  | 'class_subject_removed'
  | 'teacher_assigned'
  | 'teacher_unassigned'
  | 'class_student_added'
  | 'class_student_left'
  | 'class_student_removed'
  | 'class_student_added_by_mistake'
  | 'class_student_restored'
  | 'class_student_transferred'
  | 'enrollment_created'
  | 'enrollment_ended'
  | 'enrollment_restored'
  | 'enrollment_study_year_changed'
  | 'year_result_recorded'
  | 'year_result_changed'
  | 'year_result_withdrawn'
  | 'year3_recitation_recorded'
  | 'year3_recitation_changed'
  | 'year3_recitation_cancelled'
  // Books
  | 'book_published'
  | 'book_file_replaced'
  | 'book_file_restored'
  | 'book_edition_added'
  | 'book_edition_updated'
  | 'book_edition_hidden'
  | 'book_edition_shown'
  // Lectures and attendance
  | 'lecture_created'
  | 'lecture_updated'
  | 'lecture_cancelled'
  | 'lecture_added_by_mistake'
  | 'lecture_restored'
  | 'attendance_recorded'
  | 'attendance_changed'
  | 'attendance_cleared'
  // Question bank and exams
  | 'question_created'
  | 'question_updated'
  | 'question_hidden'
  | 'question_shown'
  | 'questions_imported'
  | 'questions_import_hidden'
  | 'exam_created'
  | 'exam_updated'
  | 'exam_questions_changed'
  | 'exam_corrected'
  | 'exam_published'
  | 'exam_unpublished'
  | 'exam_cancelled'
  | 'exam_restored'
  | 'makeup_requested'
  | 'makeup_rejected'
  | 'makeup_granted'
  | 'makeup_updated'
  | 'makeup_withdrawn'
  | 'exam_intro_changed'
  // Practice exams
  | 'question_reported'
  | 'question_reports_closed'
  | 'question_reports_reopened'
  // Taking exams
  | 'exam_attempt_started'
  | 'exam_attempt_submitted'
  // Grades
  | 'grade_percentages_changed'
  | 'pass_mark_changed'
  | 'activities_grade_recorded'
  | 'activities_grade_changed'
  | 'activities_grade_cleared'
  | 'admin_grade_saved'
  | 'admin_grade_removed'
  | 'exam_result_accepted'
  | 'exam_result_declined'
  | 'subject_grade_released'
  | 'subject_grade_release_ended'
  | 'subject_grade_recalculated'
  | 'recitation_hizb_changed'
  | 'semester_recitation_recorded'
  | 'semester_recitation_changed'
  | 'semester_recitation_cancelled'
  // Commands of the operator, without a user and an address
  | 'login_secret_changed'
  | 'all_sessions_ended'

/** These never save a warning. A new action is not here, so it needs a name in the list of the continued warnings to compile */
type WithoutWarnings =
  | Exclude<Extract<AuditAction, `account_${string}`>, 'account_created' | 'account_phone_updated' | 'account_id_updated'> | 'admin_created' | `login_${string}` | 'system_initialized' | 'database_restored' | 'all_sessions_ended'
  | 'academic_year_created' | `subject_${'created' | 'updated'}` | `${'academic_year' | 'subject' | 'class'}_deleted` | 'teacher_unassigned' | `year3_recitation_${string}` | `book_${string}`
  | `question_${string}` | `questions_${string}` | 'exam_published' | 'exam_intro_changed' | 'makeup_requested' | 'makeup_rejected'
  | `exam_attempt_${string}` | `activities_grade_${string}` | 'exam_result_declined' | 'recitation_hizb_changed' | `semester_recitation_${string}`
export type ActionWithWarnings = Exclude<AuditAction, WithoutWarnings>

/**
 * `tx` is the transaction that makes the change, so both are saved or neither is.
 * Never put ID numbers or HMAC values in `details`:
 * an audit entry can never be changed or deleted.
 */
export async function recordAuditLog(
  tx: Prisma.TransactionClient,
  userId: string | null,
  action: AuditAction,
  details: Prisma.InputJsonObject,
  ipAddress: string | null
): Promise<void> {
  await createAuditLog(tx, { userId, action, details, ipAddress })
}

export type AuditEntry = {
  userId: string | null
  action: AuditAction
  details: Prisma.InputJsonObject
  ipAddress: string | null
}

/** Many entries with one query, for example one for each student. The rules of recordAuditLog apply. */
export async function recordAuditLogs(tx: Prisma.TransactionClient, entries: AuditEntry[]): Promise<void> {
  await createAuditLogs(tx, entries)
}
