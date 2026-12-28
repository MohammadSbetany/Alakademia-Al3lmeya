import { describe, expect, it } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { ownerDb } from './setup/owner-db'

const TIMESTAMP = 'timestamp(3) with time zone'

const EXPECTED_COLUMNS = {
  users: [
    'id: uuid',
    'full_name: text',
    'phone_number: text',
    'id_number_hmac: text',
    'id_number_last4: text',
    'role: "Role"',
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
    `updated_at: ${TIMESTAMP}`,
    `deactivated_at: ${TIMESTAMP}, nullable`,
    'search_name: text, default fold_text(full_name)', // Generated
  ],
  sessions: [
    'id: uuid',
    'user_id: uuid',
    'token_hash: text',
    'ip_address: text, nullable',
    `expires_at: ${TIMESTAMP}`,
    'remember_me: boolean, default false',
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
  ],
  login_attempts: [
    'id: uuid',
    'phone_number: text',
    'id_number_hmac: text',
    'ip_address: text, nullable',
    `attempted_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
    'successful: boolean, nullable',
  ],
  rate_limit_locks: [
    'id: uuid',
    'identifier: text',
    `locked_until: ${TIMESTAMP}`,
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
  ],
  audit_logs: [
    'id: uuid',
    'user_id: uuid, nullable',
    'action: text',
    'details: jsonb',
    'ip_address: text, nullable',
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
  ],
  academic_years: [
    'id: uuid',
    'start_date: date',
    'end_date: date',
    'semester1_start: date',
    'semester1_end: date',
    'semester2_start: date',
    'semester2_end: date',
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
    `updated_at: ${TIMESTAMP}`,
    'pass_mark: smallint, default 60',
  ],
  book_editions: [
    'id: uuid',
    'subject_id: uuid',
    'start_year_id: uuid, nullable',
    'title: text, nullable',
    'current_file_id: uuid',
    `hidden_at: ${TIMESTAMP}, nullable`,
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
    `updated_at: ${TIMESTAMP}`,
  ],
  book_files: [
    'id: uuid',
    'edition_id: uuid',
    'original_name: text',
    'size_bytes: integer',
    'page_count: integer',
    'content_hash: text',
    'uploaded_by_id: uuid',
    `uploaded_at: ${TIMESTAMP}`,
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
  ],
  book_upload_parts: ['upload_id: uuid', 'part: smallint', 'etag: text', 'sha256: text'],
  book_uploads: [
    'id: uuid',
    'subject_id: uuid',
    'uploaded_by_id: uuid',
    'original_name: text',
    'size_bytes: integer',
    'storage_upload_id: text, nullable',
    'content_hash: text, nullable',
    'page_count: integer, nullable',
    'pages_ready: integer, default 0',
    `removed_at: ${TIMESTAMP}, nullable`,
    `last_activity_at: ${TIMESTAMP}`,
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
    'pages_bytes: integer, default 0',
  ],
  class_memberships: [
    'id: uuid',
    'student_id: uuid',
    'class_id: uuid',
    'kind: "MembershipKind"',
    'started_on: date',
    'start_action_id: uuid',
    `opened_at: ${TIMESTAMP}`,
    'ended_on: date, nullable',
    'end_kind: "EndKind", nullable',
    'end_action_id: uuid, nullable',
    'result: "YearResult", nullable',
    `result_at: ${TIMESTAMP}, nullable`,
    'result_action_id: uuid, nullable',
    'mistake_action_id: uuid, nullable',
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
    `updated_at: ${TIMESTAMP}`,
  ],
  class_subjects: [
    'id: uuid',
    'class_id: uuid',
    'offering_id: uuid',
    'subject_id: uuid',
    'semester: "Semester"',
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
    `removed_at: ${TIMESTAMP}, nullable`,
  ],
  classes: [
    'id: uuid',
    'name: text',
    'academic_year_id: uuid',
    'study_year: smallint',
    'next_class_id: uuid, nullable',
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
    `updated_at: ${TIMESTAMP}`,
  ],
  enrollment_moves: [
    'id: uuid',
    'enrollment_id: uuid',
    'from_membership_id: uuid',
    'to_membership_id: uuid',
    'moved_on: date',
    'action_id: uuid',
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
  ],
  enrollments: [
    'id: uuid',
    'student_id: uuid',
    'membership_id: uuid',
    'offering_id: uuid',
    'counted_study_year: smallint',
    'counted_year_source: "CountedYearSource"',
    'started_on: date',
    'start_action_id: uuid',
    'transferred_from_id: uuid, nullable',
    'ended_on: date, nullable',
    'end_kind: "EndKind", nullable',
    'end_action_id: uuid, nullable',
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
    `updated_at: ${TIMESTAMP}`,
  ],
  offerings: [
    'id: uuid',
    'subject_id: uuid',
    'academic_year_id: uuid',
    'semester: "Semester"',
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
    `updated_at: ${TIMESTAMP}`,
    'activities_percentage: numeric(5,2), default 20',
  ],
  reading_positions: [
    'user_id: uuid',
    'edition_id: uuid',
    'page: integer',
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
    `updated_at: ${TIMESTAMP}`,
  ],
  student_actions: [
    'id: uuid',
    'student_id: uuid',
    'reason: text, nullable',
    'recorded_by_id: uuid, nullable',
    `created_at: ${TIMESTAMP}`,
  ],
  subjects: [
    'id: uuid',
    'name: text',
    `stopped_at: ${TIMESTAMP}, nullable`,
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
    `updated_at: ${TIMESTAMP}`,
    'search_name: text, default fold_text(name)', // Generated
  ],
  teacher_assignments: [
    'id: uuid',
    'offering_id: uuid',
    'teacher_id: uuid',
    'started_on: date',
    'started_by_id: uuid',
    'ended_on: date, nullable',
    'ended_by_id: uuid, nullable',
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
    `updated_at: ${TIMESTAMP}`,
  ],
  year3_recitation_changes: [
    'id: uuid',
    'recitation_id: uuid',
    'old_result: "RecitationResult"',
    'old_recited_on: date',
    'cancelled: boolean',
    'changed_by_id: uuid',
    `created_at: ${TIMESTAMP}`,
  ],
  year3_recitations: [
    'id: uuid',
    'student_id: uuid',
    'result: "RecitationResult"',
    'recited_on: date',
    'recorded_by_id: uuid',
    `created_at: ${TIMESTAMP}`,
    `updated_at: ${TIMESTAMP}`,
    `cancelled_at: ${TIMESTAMP}, nullable`,
  ],
  questions: [
    'id: uuid',
    'subject_id: uuid',
    'version: integer',
    'exact_key: text',
    'similar_key: text',
    'search_text: text',
    `hidden_at: ${TIMESTAMP}, nullable`,
    'added_by_id: uuid',
    'import_id: uuid, nullable',
    'import_number: integer, nullable',
    `created_at: ${TIMESTAMP}`,
    `updated_at: ${TIMESTAMP}`,
  ],
  question_versions: [
    'question_id: uuid',
    'number: integer',
    'text: text',
    'options: text[]',
    'option_keys: smallint[]',
    'exact_key: text',
    'similar_key: text',
    'only_for_exam_id: uuid, nullable',
    'saved_by_id: uuid',
    `created_at: ${TIMESTAMP}`,
  ],
  answer_keys: ['question_id: uuid', 'number: integer', 'correct_key: smallint', 'difficulty: "Difficulty"'],
  question_imports: [
    'id: uuid',
    'subject_id: uuid',
    'file_name: text',
    'file_hash: text',
    'count: integer',
    'created_by_id: uuid',
    `created_at: ${TIMESTAMP}`,
  ],
  import_previews: [
    'id: uuid',
    'subject_id: uuid',
    'created_by_id: uuid',
    'file_name: text',
    'file_hash: text',
    'items: jsonb',
    `created_at: ${TIMESTAMP}`,
  ],
  exams: [
    'id: uuid',
    'offering_id: uuid',
    'type: "ExamType"',
    'name: text, nullable',
    'percentage: numeric(5,2)',
    `starts_at: ${TIMESTAMP}, nullable`,
    `ends_at: ${TIMESTAMP}, nullable`,
    'duration_minutes: smallint, nullable',
    'shuffle_questions: boolean, default false',
    'shuffle_options: boolean, default false',
    `published_at: ${TIMESTAMP}, nullable`,
    `cancelled_at: ${TIMESTAMP}, nullable`,
    `released_at: ${TIMESTAMP}, nullable`,
    `corrected_at: ${TIMESTAMP}, nullable`,
    'created_by_id: uuid, nullable',
    `created_at: ${TIMESTAMP}`,
    `updated_at: ${TIMESTAMP}`,
  ],
  exam_questions: [
    'id: uuid',
    'exam_id: uuid',
    'question_id: uuid',
    'version: integer',
    'position: integer',
    'points: numeric(5,2)',
    `state: "ExamQuestionState", default 'IN'::"ExamQuestionState"`,
    `added_at: ${TIMESTAMP}`,
    `text_corrected_at: ${TIMESTAMP}, nullable`,
    `updated_at: ${TIMESTAMP}`,
  ],
  exam_makeups: [
    'id: uuid',
    'exam_id: uuid',
    'student_id: uuid',
    `starts_at: ${TIMESTAMP}`,
    `ends_at: ${TIMESTAMP}`,
    `withdrawn_at: ${TIMESTAMP}, nullable`,
    'created_by_id: uuid',
    `created_at: ${TIMESTAMP}`,
    `updated_at: ${TIMESTAMP}`,
  ],
  makeup_requests: [
    'id: uuid',
    'exam_id: uuid',
    'student_id: uuid',
    'reason: text',
    'decision: "MakeupDecision", nullable',
    'note: text, nullable',
    `decided_at: ${TIMESTAMP}, nullable`,
    'decided_by_id: uuid, nullable',
    'makeup_id: uuid, nullable',
    `created_at: ${TIMESTAMP}`,
    `updated_at: ${TIMESTAMP}`,
  ],
  exam_intro_questions: [
    'id: uuid',
    'series_id: uuid',
    'exam_id: uuid',
    'position: integer',
    'type: "IntroType"',
    'text: text',
    'boxes: text[]',
    'required: boolean',
    `retired_at: ${TIMESTAMP}, nullable`,
    `created_at: ${TIMESTAMP}`,
  ],
  practice_exams: [
    'id: uuid',
    'student_id: uuid',
    'subject_id: uuid',
    'day: date',
    'day_number: smallint',
    'question_count: smallint',
    `created_at: ${TIMESTAMP}`,
    `submitted_at: ${TIMESTAMP}, nullable`,
    'score: smallint, nullable',
    `replaced_at: ${TIMESTAMP}, nullable`,
  ],
  practice_questions: [
    'practice_exam_id: uuid',
    'place: smallint',
    'question_id: uuid',
    'version: integer',
    'option_key: smallint, nullable',
  ],
  question_reports: [
    'id: uuid',
    'student_id: uuid',
    'question_id: uuid',
    'version: integer',
    'day: date',
    'text: text',
    `created_at: ${TIMESTAMP}`,
    `closed_at: ${TIMESTAMP}, nullable`,
    'closed_by_id: uuid, nullable',
    'exam_id: uuid, nullable',
  ],
  exam_attempts: [
    'id: uuid',
    'exam_id: uuid',
    'student_id: uuid',
    'makeup_id: uuid, nullable',
    'enrollment_id: uuid',
    `started_at: ${TIMESTAMP}`,
    `ends_at: ${TIMESTAMP}`,
    'end_kind: "AttemptEnd", nullable',
    `ends_set_at: ${TIMESTAMP}`,
    'question_order: uuid[]',
    'option_seed: uuid, nullable',
    'page_number: integer, default 0',
  ],
  exam_answers: [
    'attempt_id: uuid',
    'exam_question_id: uuid',
    'exam_id: uuid',
    'option_key: smallint',
    'page: integer',
    'place: integer',
    `saved_at: ${TIMESTAMP}`,
  ],
  exam_intro_answers: ['attempt_id: uuid', 'intro_question_id: uuid', 'text: text, nullable', 'boxes: smallint[]'],
  lectures: [
    'id: uuid',
    'offering_id: uuid',
    'day: date',
    'start_time: time(0) without time zone',
    'end_time: time(0) without time zone',
    `status: "LectureStatus", default 'SCHEDULED'::"LectureStatus"`,
    `created_at: ${TIMESTAMP}`,
    `updated_at: ${TIMESTAMP}`,
  ],
  attendance: [
    'lecture_id: uuid',
    'student_id: uuid',
    'enrollment_id: uuid',
    'membership_id: uuid',
    'status: "AttendanceStatus", nullable',
    `created_at: ${TIMESTAMP}`,
    `updated_at: ${TIMESTAMP}`,
  ],
  attendance_values: [
    'id: uuid',
    'lecture_id: uuid',
    'student_id: uuid',
    'status: "AttendanceStatus", nullable',
    'saved_by_id: uuid',
    `saved_at: ${TIMESTAMP}`,
  ],
  entered_grades: [
    'id: uuid',
    'enrollment_id: uuid',
    'offering_id: uuid',
    'exam_id: uuid, nullable',
    'number: integer',
    'value: numeric(5,2), nullable',
    'out_of: numeric(5,2)',
    'saved_by_id: uuid',
    `saved_at: ${TIMESTAMP}`,
  ],
  exam_result_decisions: [
    'id: uuid',
    'enrollment_id: uuid',
    'offering_id: uuid',
    'exam_id: uuid',
    'number: integer',
    'kind: "ExamDecision"',
    'attempt_id: uuid, nullable',
    'moved_from_id: uuid, nullable',
    'points: numeric(7,2)',
    'total: numeric(7,2)',
    'decided_by_id: uuid',
    `decided_at: ${TIMESTAMP}`,
  ],
  grade_releases: [
    'id: uuid',
    'enrollment_id: uuid',
    `released_at: ${TIMESTAMP}`,
    'released_by_id: uuid',
    `ended_at: ${TIMESTAMP}, nullable`,
    'ended_by_id: uuid, nullable',
  ],
  required_hizb: [
    'study_year: smallint',
    'semester: "Semester"',
    'numbers: smallint[]',
    'updated_by_id: uuid',
    `updated_at: ${TIMESTAMP}`,
  ],
  semester_recitations: [
    'id: uuid',
    'student_id: uuid',
    'academic_year_id: uuid',
    'semester: "Semester"',
    'class_id: uuid',
    'study_year: smallint',
    'hizb_numbers: smallint[]',
    'result: "RecitationResult"',
    'recited_on: date',
    'recorded_by_id: uuid',
    `created_at: ${TIMESTAMP}`,
    `updated_at: ${TIMESTAMP}`,
    `cancelled_at: ${TIMESTAMP}, nullable`,
  ],
  semester_recitation_changes: [
    'id: uuid',
    'recitation_id: uuid',
    'old_result: "RecitationResult"',
    'old_recited_on: date',
    'cancelled: boolean',
    'changed_by_id: uuid',
    `created_at: ${TIMESTAMP}`,
  ],
  site_state: ['name: text', 'value: text', `updated_at: ${TIMESTAMP}`],
  backup_notes: ['name: text', 'bytes: bigint', `saved_at: ${TIMESTAMP}`],
}

const EXPECTED_INDEXES = [
  'academic_years (id) primary key',
  'answer_keys (question_id, number) primary key',
  'attendance (lecture_id, student_id) primary key',
  'attendance (student_id)',
  'attendance_values (id) primary key',
  'attendance_values (lecture_id, student_id, saved_at)',
  'audit_logs (created_at)',
  'audit_logs (id) primary key',
  'audit_logs (user_id, created_at)',
  'backup_notes (name) primary key',
  'book_editions (id) primary key',
  'book_editions (start_year_id)',
  'book_editions (subject_id, start_year_id) unique',
  'book_files (edition_id)',
  'book_files (id) primary key',
  'book_files (id, edition_id) unique',
  'book_upload_parts (upload_id, part) primary key',
  'book_uploads (id) primary key',
  'book_uploads (last_activity_at)',
  'book_uploads (subject_id)',
  'class_memberships (class_id)',
  'class_memberships (id) primary key',
  'class_memberships (id, student_id) unique',
  'class_memberships (student_id, opened_at)',
  'class_subjects (class_id)',
  'class_subjects (id) primary key',
  'class_subjects (offering_id)',
  'classes (academic_year_id, study_year, name) unique',
  'classes (id) primary key',
  'classes (next_class_id)',
  'enrollment_moves (enrollment_id)',
  'enrollment_moves (from_membership_id)',
  'enrollment_moves (id) primary key',
  'enrollment_moves (to_membership_id)',
  'enrollments (id) primary key',
  'enrollments (id, offering_id) unique',
  'enrollments (membership_id)',
  'enrollments (offering_id)',
  'enrollments (student_id)',
  'enrollments (transferred_from_id)',
  'entered_grades (enrollment_id, exam_id, number) unique',
  'entered_grades (exam_id)',
  'entered_grades (id) primary key',
  'exam_answers (attempt_id, exam_question_id) primary key',
  'exam_answers (exam_question_id)',
  'exam_attempts (enrollment_id)',
  'exam_attempts (exam_id, student_id, started_at)',
  'exam_attempts (id) primary key',
  'exam_attempts (id, exam_id) unique',
  'exam_attempts (makeup_id) unique',
  'exam_attempts (student_id, ends_at)',
  'exam_intro_answers (attempt_id, intro_question_id) primary key',
  'exam_intro_answers (intro_question_id)',
  'exam_intro_questions (exam_id)',
  'exam_intro_questions (id) primary key',
  'exam_makeups (exam_id, student_id)',
  'exam_makeups (id) primary key',
  'exam_makeups (id, exam_id, student_id) unique',
  'exam_makeups (student_id)',
  'exam_questions (exam_id, question_id) unique',
  'exam_questions (id) primary key',
  'exam_questions (id, exam_id) unique',
  'exam_questions (question_id, version)',
  'exam_result_decisions (enrollment_id, exam_id, number) unique',
  'exam_result_decisions (exam_id)',
  'exam_result_decisions (id) primary key',
  'exams (id) primary key',
  'exams (id, offering_id) unique',
  'exams (offering_id)',
  'exams (starts_at)',
  'grade_releases (enrollment_id)',
  'grade_releases (id) primary key',
  'import_previews (created_at)',
  'import_previews (id) primary key',
  'lectures (day)',
  'lectures (id) primary key',
  'lectures (offering_id, day)',
  'login_attempts (attempted_at)',
  'login_attempts (id) primary key',
  'login_attempts (id_number_hmac, attempted_at)',
  'login_attempts (ip_address, attempted_at)',
  'login_attempts (phone_number, attempted_at)',
  'login_attempts (phone_number, id_number_hmac, attempted_at)',
  'makeup_requests (created_at)',
  'makeup_requests (exam_id, student_id) unique',
  'makeup_requests (id) primary key',
  'makeup_requests (makeup_id) unique',
  'offerings (academic_year_id, semester, subject_id)',
  'offerings (id) primary key',
  'offerings (id, subject_id, semester) unique',
  'offerings (subject_id)',
  'practice_exams (id) primary key',
  'practice_exams (student_id, day, day_number) unique',
  'practice_exams (student_id, submitted_at)',
  'practice_exams (subject_id)',
  'practice_questions (practice_exam_id, place) primary key',
  'practice_questions (practice_exam_id, question_id) unique',
  'question_imports (id) primary key',
  'question_imports (subject_id, created_at)',
  'question_reports (id) primary key',
  'question_reports (question_id)',
  'question_reports (student_id, day)',
  'question_reports (student_id, question_id, version, exam_id) unique',
  'question_versions (exact_key)',
  'question_versions (question_id, number) primary key',
  'questions (id) primary key',
  'questions (id, version) unique',
  'questions (import_id)',
  'questions (subject_id, created_at)',
  'questions (subject_id, exact_key) unique',
  'rate_limit_locks (id) primary key',
  'rate_limit_locks (identifier) unique',
  'reading_positions (edition_id)',
  'reading_positions (user_id, edition_id) primary key',
  'required_hizb (study_year, semester) primary key',
  'semester_recitation_changes (id) primary key',
  'semester_recitation_changes (recitation_id)',
  'semester_recitations (class_id)',
  'semester_recitations (id) primary key',
  'semester_recitations (student_id)',
  'sessions (id) primary key',
  'sessions (token_hash) unique',
  'sessions (user_id) unique',
  'site_state (name) primary key',
  'student_actions (id) primary key',
  'student_actions (student_id, created_at)',
  'subjects (id) primary key',
  'subjects (name) unique',
  'teacher_assignments (id) primary key',
  'teacher_assignments (offering_id)',
  'teacher_assignments (teacher_id)',
  'users (id) primary key',
  'users (id_number_hmac) unique',
  'users (phone_number, id_number_hmac)',
  'year3_recitation_changes (id) primary key',
  'year3_recitation_changes (recitation_id)',
  'year3_recitations (id) primary key',
  'year3_recitations (student_id, recited_on)',
]

const EXPECTED_FOREIGN_KEYS = [
  'answer_keys: FOREIGN KEY (question_id, number) REFERENCES question_versions(question_id, number) ON UPDATE CASCADE ON DELETE RESTRICT',
  'attendance: FOREIGN KEY (enrollment_id) REFERENCES enrollments(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'attendance: FOREIGN KEY (lecture_id) REFERENCES lectures(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'attendance: FOREIGN KEY (membership_id, student_id) REFERENCES class_memberships(id, student_id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'attendance: FOREIGN KEY (student_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'attendance_values: FOREIGN KEY (lecture_id, student_id) REFERENCES attendance(lecture_id, student_id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'attendance_values: FOREIGN KEY (saved_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'audit_logs: FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'book_editions: FOREIGN KEY (current_file_id, id) REFERENCES book_files(id, edition_id) ON UPDATE CASCADE ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED',
  'book_editions: FOREIGN KEY (start_year_id) REFERENCES academic_years(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'book_editions: FOREIGN KEY (subject_id) REFERENCES subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'book_files: FOREIGN KEY (edition_id) REFERENCES book_editions(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'book_files: FOREIGN KEY (uploaded_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'book_upload_parts: FOREIGN KEY (upload_id) REFERENCES book_uploads(id) ON UPDATE CASCADE ON DELETE CASCADE',
  'book_uploads: FOREIGN KEY (subject_id) REFERENCES subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'book_uploads: FOREIGN KEY (uploaded_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'class_memberships: FOREIGN KEY (class_id) REFERENCES classes(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'class_memberships: FOREIGN KEY (end_action_id) REFERENCES student_actions(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'class_memberships: FOREIGN KEY (mistake_action_id) REFERENCES student_actions(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'class_memberships: FOREIGN KEY (result_action_id) REFERENCES student_actions(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'class_memberships: FOREIGN KEY (start_action_id) REFERENCES student_actions(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'class_memberships: FOREIGN KEY (student_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'class_subjects: FOREIGN KEY (class_id) REFERENCES classes(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'class_subjects: FOREIGN KEY (offering_id, subject_id, semester) REFERENCES offerings(id, subject_id, semester) ON UPDATE CASCADE ON DELETE RESTRICT',
  'classes: FOREIGN KEY (academic_year_id) REFERENCES academic_years(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'classes: FOREIGN KEY (next_class_id) REFERENCES classes(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'enrollment_moves: FOREIGN KEY (action_id) REFERENCES student_actions(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'enrollment_moves: FOREIGN KEY (enrollment_id) REFERENCES enrollments(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'enrollment_moves: FOREIGN KEY (from_membership_id) REFERENCES class_memberships(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'enrollment_moves: FOREIGN KEY (to_membership_id) REFERENCES class_memberships(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'enrollments: FOREIGN KEY (end_action_id) REFERENCES student_actions(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'enrollments: FOREIGN KEY (membership_id, student_id) REFERENCES class_memberships(id, student_id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'enrollments: FOREIGN KEY (offering_id) REFERENCES offerings(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'enrollments: FOREIGN KEY (start_action_id) REFERENCES student_actions(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'enrollments: FOREIGN KEY (transferred_from_id) REFERENCES enrollments(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'entered_grades: FOREIGN KEY (enrollment_id, offering_id) REFERENCES enrollments(id, offering_id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'entered_grades: FOREIGN KEY (exam_id, offering_id) REFERENCES exams(id, offering_id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'entered_grades: FOREIGN KEY (offering_id) REFERENCES offerings(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'entered_grades: FOREIGN KEY (saved_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_answers: FOREIGN KEY (attempt_id, exam_id) REFERENCES exam_attempts(id, exam_id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_answers: FOREIGN KEY (exam_question_id, exam_id) REFERENCES exam_questions(id, exam_id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_attempts: FOREIGN KEY (enrollment_id) REFERENCES enrollments(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_attempts: FOREIGN KEY (exam_id) REFERENCES exams(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_attempts: FOREIGN KEY (makeup_id, exam_id, student_id) REFERENCES exam_makeups(id, exam_id, student_id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_attempts: FOREIGN KEY (student_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_intro_answers: FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_intro_answers: FOREIGN KEY (intro_question_id) REFERENCES exam_intro_questions(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_intro_questions: FOREIGN KEY (exam_id) REFERENCES exams(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_makeups: FOREIGN KEY (created_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_makeups: FOREIGN KEY (exam_id) REFERENCES exams(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_makeups: FOREIGN KEY (student_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_questions: FOREIGN KEY (exam_id) REFERENCES exams(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_questions: FOREIGN KEY (question_id, version) REFERENCES question_versions(question_id, number) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_result_decisions: FOREIGN KEY (attempt_id, exam_id) REFERENCES exam_attempts(id, exam_id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_result_decisions: FOREIGN KEY (decided_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_result_decisions: FOREIGN KEY (enrollment_id, offering_id) REFERENCES enrollments(id, offering_id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_result_decisions: FOREIGN KEY (exam_id, offering_id) REFERENCES exams(id, offering_id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_result_decisions: FOREIGN KEY (moved_from_id) REFERENCES enrollments(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exam_result_decisions: FOREIGN KEY (offering_id) REFERENCES offerings(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exams: FOREIGN KEY (created_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'exams: FOREIGN KEY (offering_id) REFERENCES offerings(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'grade_releases: FOREIGN KEY (ended_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'grade_releases: FOREIGN KEY (enrollment_id) REFERENCES enrollments(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'grade_releases: FOREIGN KEY (released_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'import_previews: FOREIGN KEY (created_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE',
  'import_previews: FOREIGN KEY (subject_id) REFERENCES subjects(id) ON UPDATE CASCADE ON DELETE CASCADE',
  'lectures: FOREIGN KEY (offering_id) REFERENCES offerings(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'makeup_requests: FOREIGN KEY (decided_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'makeup_requests: FOREIGN KEY (exam_id) REFERENCES exams(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'makeup_requests: FOREIGN KEY (makeup_id) REFERENCES exam_makeups(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'makeup_requests: FOREIGN KEY (student_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'offerings: FOREIGN KEY (academic_year_id) REFERENCES academic_years(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'offerings: FOREIGN KEY (subject_id) REFERENCES subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'practice_exams: FOREIGN KEY (student_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'practice_exams: FOREIGN KEY (subject_id) REFERENCES subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'practice_questions: FOREIGN KEY (practice_exam_id) REFERENCES practice_exams(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'practice_questions: FOREIGN KEY (question_id, version) REFERENCES question_versions(question_id, number) ON UPDATE CASCADE ON DELETE RESTRICT',
  'question_imports: FOREIGN KEY (created_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'question_imports: FOREIGN KEY (subject_id) REFERENCES subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'question_reports: FOREIGN KEY (closed_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'question_reports: FOREIGN KEY (exam_id) REFERENCES exams(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'question_reports: FOREIGN KEY (question_id, version) REFERENCES question_versions(question_id, number) ON UPDATE CASCADE ON DELETE RESTRICT',
  'question_reports: FOREIGN KEY (student_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'question_versions: FOREIGN KEY (only_for_exam_id) REFERENCES exams(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'question_versions: FOREIGN KEY (question_id) REFERENCES questions(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'question_versions: FOREIGN KEY (saved_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'questions: FOREIGN KEY (added_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'questions: FOREIGN KEY (id, version) REFERENCES question_versions(question_id, number) ON UPDATE RESTRICT ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED',
  'questions: FOREIGN KEY (import_id) REFERENCES question_imports(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'questions: FOREIGN KEY (subject_id) REFERENCES subjects(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'reading_positions: FOREIGN KEY (edition_id) REFERENCES book_editions(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'reading_positions: FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE',
  'required_hizb: FOREIGN KEY (updated_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'semester_recitation_changes: FOREIGN KEY (changed_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'semester_recitation_changes: FOREIGN KEY (recitation_id) REFERENCES semester_recitations(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'semester_recitations: FOREIGN KEY (academic_year_id) REFERENCES academic_years(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'semester_recitations: FOREIGN KEY (class_id) REFERENCES classes(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'semester_recitations: FOREIGN KEY (recorded_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'semester_recitations: FOREIGN KEY (student_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'sessions: FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE',
  'student_actions: FOREIGN KEY (recorded_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'student_actions: FOREIGN KEY (student_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'teacher_assignments: FOREIGN KEY (ended_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'teacher_assignments: FOREIGN KEY (offering_id) REFERENCES offerings(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'teacher_assignments: FOREIGN KEY (started_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'teacher_assignments: FOREIGN KEY (teacher_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'year3_recitation_changes: FOREIGN KEY (changed_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'year3_recitation_changes: FOREIGN KEY (recitation_id) REFERENCES year3_recitations(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'year3_recitations: FOREIGN KEY (recorded_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'year3_recitations: FOREIGN KEY (student_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
]

const EXPECTED_ENUMS = [
  'AttemptEnd: SUBMITTED, REPLACED, WITHDRAWN',
  'AttendanceStatus: PRESENT, LATE, ABSENT',
  'CountedYearSource: REPEAT, LEFT_OUT, CLASS, ADMIN',
  'Difficulty: EASY, MEDIUM, HARD',
  'EndKind: LEFT, REMOVED, TRANSFERRED, SUBJECT_REMOVED, MISTAKE',
  'ExamDecision: USED, KEPT',
  'ExamQuestionState: IN, DROPPED, REMOVED',
  'ExamType: MIDTERM, FINAL, ADDITIONAL, DEMO',
  'IntroType: OPEN, CHECKBOXES',
  'LectureStatus: SCHEDULED, CANCELLED, MISTAKE',
  'MakeupDecision: ACCEPTED, REJECTED',
  'MembershipKind: MAIN, SUBJECT_ONLY',
  'RecitationResult: PASSED, NOT_PASSED',
  'Role: ADMIN, TEACHER, STUDENT',
  'Semester: FIRST, SECOND',
  'YearResult: PASSED, STAYED',
]

// Full days in Asia/Hebron. Everything else is a moment
const CALENDAR_DAYS = [
  'academic_years.end_date',
  'academic_years.semester1_end',
  'academic_years.semester1_start',
  'academic_years.semester2_end',
  'academic_years.semester2_start',
  'academic_years.start_date',
  'class_memberships.ended_on',
  'class_memberships.started_on',
  'enrollment_moves.moved_on',
  'enrollments.ended_on',
  'enrollments.started_on',
  'lectures.day',
  'practice_exams.day',
  'question_reports.day',
  'semester_recitation_changes.old_recited_on',
  'semester_recitations.recited_on',
  'teacher_assignments.ended_on',
  'teacher_assignments.started_on',
  'year3_recitation_changes.old_recited_on',
  'year3_recitations.recited_on',
]
// What the clock in Hebron shows on the day of the lecture
const CLOCK_TIMES = ['lectures.end_time', 'lectures.start_time']

type Column = {
  table: string
  column: string
  type: string
  nullable: boolean
  default: string | null
}

function readColumns() {
  return db.$queryRaw<Column[]>`
    SELECT c.relname::text AS "table", a.attname::text AS "column",
           format_type(a.atttypid, a.atttypmod) AS "type", NOT a.attnotnull AS "nullable",
           pg_get_expr(d.adbin, d.adrelid) AS "default"
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
      AND c.relname <> '_prisma_migrations'
    ORDER BY c.relname, a.attnum`
}

async function readLines(query: Promise<{ line: string }[]>) {
  return (await query).map((row) => row.line)
}

let count = 0

function newUser(overrides: Partial<Prisma.UserCreateInput> = {}) {
  count += 1
  return db.user.create({
    data: {
      fullName: 'مستخدم تجريبي',
      phoneNumber: `05990001${String(count).padStart(2, '0')}`,
      idNumberHmac: `schema-test-hmac-${count}`,
      idNumberLast4: '0000',
      role: 'STUDENT',
      ...overrides,
    },
  })
}

function newSession(userId: string, tokenHash: string, expiresAt = new Date()) {
  return db.session.create({ data: { userId, tokenHash, expiresAt } })
}

describe('the schema in the PostgreSQL catalog', () => {
  it('has exactly the designed tables and columns', async () => {
    const actual: Record<string, string[]> = {}
    for (const row of await readColumns()) {
      const nullable = row.nullable ? ', nullable' : ''
      const byDefault = row.default === null ? '' : `, default ${row.default}`
      actual[row.table] ??= []
      actual[row.table].push(`${row.column}: ${row.type}${nullable}${byDefault}`)
    }
    expect(actual).toEqual(EXPECTED_COLUMNS)
  })

  it('stores every moment as timestamptz(3), and only calendar days and lecture times without a time zone', async () => {
    const dates = (await readColumns()).filter((row) => /date|time/.test(row.type))
    const days = dates.filter((row) => row.type === 'date').map((row) => `${row.table}.${row.column}`)
    expect(days.sort()).toEqual(CALENDAR_DAYS)
    const isClock = (row: Column) => row.type.startsWith('time(')
    expect(dates.filter(isClock).map((row) => `${row.table}.${row.column}`).sort()).toEqual(CLOCK_TIMES)
    const moments = dates.filter((row) => row.type !== 'date' && !isClock(row))
    expect(moments).toHaveLength(96)
    expect(new Set(moments.map((row) => row.type))).toEqual(new Set([TIMESTAMP]))
  })

  it('uses snake_case for every table and column', async () => {
    for (const { table, column } of await readColumns()) {
      expect(table).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/)
      expect(column).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/)
    }
  })

  it('has exactly the designed indexes, with their columns in order', async () => {
    const actual = await readLines(db.$queryRaw`
      SELECT format('%s (%s)%s', c.relname, string_agg(a.attname, ', ' ORDER BY k.position),
                    CASE WHEN i.indisprimary THEN ' primary key'
                         WHEN i.indisunique THEN ' unique' ELSE '' END) AS "line"
      FROM pg_index i
      JOIN pg_class c ON c.oid = i.indrelid
      CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(attnum, position)
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname <> '_prisma_migrations'
        AND i.indisvalid AND i.indpred IS NULL
      GROUP BY i.indexrelid, c.relname, i.indisprimary, i.indisunique`)
    expect(actual.sort()).toEqual(EXPECTED_INDEXES)
  })

  it('has exactly the designed foreign keys and delete rules', async () => {
    const actual = await readLines(db.$queryRaw`
      SELECT format('%s: %s', conrelid::regclass, pg_get_constraintdef(oid)) AS "line"
      FROM pg_constraint
      WHERE contype = 'f' AND connamespace = 'public'::regnamespace`)
    expect(actual.sort()).toEqual(EXPECTED_FOREIGN_KEYS)
  })

  it('has exactly the designed enums, with their values in order', async () => {
    const actual = await readLines(db.$queryRaw`
      SELECT format('%s: %s', t.typname, string_agg(e.enumlabel, ', ' ORDER BY e.enumsortorder)) AS "line"
      FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
      WHERE t.typnamespace = 'public'::regnamespace
      GROUP BY t.typname`)
    expect(actual.sort()).toEqual(EXPECTED_ENUMS)
  })
})

describe('set_site_rights()', () => {
  // What it gives is tested in operations/rights.test.ts, with real roles
  it.each([
    ['the app and the backup are one role', 'some_role', 'some_role'],
    ['the app is the owner', null, 'some_role'],
    ['the backup is the owner', 'some_role', null],
  ])('refuses when %s', async (_name, app, backup) => {
    const [{ owner }] = await ownerDb.$queryRaw<{ owner: string }[]>`SELECT current_user::text AS owner`
    await expect(ownerDb.$queryRaw`SELECT set_site_rights(${app ?? owner}, ${backup ?? owner})::text`).rejects.toThrow(
      'three different roles'
    )
  })

  it('cannot be called by every role', async () => {
    const rights = await readLines(db.$queryRaw`
      SELECT a.grantee::regrole::text AS "line" FROM pg_proc p, aclexplode(p.proacl) a WHERE p.proname = 'set_site_rights'`)
    const [{ owner }] = await ownerDb.$queryRaw<{ owner: string }[]>`SELECT quote_ident(current_user) AS owner`
    expect(rights).toEqual([owner])
  })
})

describe('the schema rules', () => {
  it('lets two users share a phone number', async () => {
    const first = await newUser()
    const second = await newUser({ phoneNumber: first.phoneNumber })
    expect(await db.user.count({ where: { phoneNumber: first.phoneNumber } })).toBe(2)
    expect(second.id).not.toBe(first.id)
  })

  it('refuses a second user with the same ID number', async () => {
    const { idNumberHmac } = await newUser()
    await expect(newUser({ idNumberHmac })).rejects.toMatchObject({ code: 'P2002' })
    expect(await db.user.count({ where: { idNumberHmac } })).toBe(1)
  })

  it('refuses a second session for one user', async () => {
    const { id } = await newUser()
    await newSession(id, 'token-a')
    await expect(newSession(id, 'token-b')).rejects.toMatchObject({ code: 'P2002' })
    expect(await db.session.count({ where: { userId: id } })).toBe(1)
  })

  it('refuses a session token that is already used', async () => {
    const [first, second] = [await newUser(), await newUser()]
    await newSession(first.id, 'token-c')
    await expect(newSession(second.id, 'token-c')).rejects.toMatchObject({ code: 'P2002' })
  })

  it('refuses a second lock with the same identifier', async () => {
    const data = { identifier: 'phone:0599000199', lockedUntil: new Date() }
    await db.rateLimitLock.create({ data })
    await expect(db.rateLimitLock.create({ data })).rejects.toMatchObject({ code: 'P2002' })
  })

  // An account is only deactivated. Before, the owner of the tables could delete one that had no history, with its sessions
  it('refuses to delete a user, also one without any history, and the session stays', async () => {
    const { id } = await newUser()
    await newSession(id, 'token-d')
    await expect(ownerDb.user.delete({ where: { id } })).rejects.toThrow('History cannot be deleted or rewritten: DELETE on users')
    await expect(ownerDb.$executeRaw`DELETE FROM users`).rejects.toThrow('History cannot be deleted or rewritten: DELETE on users')
    expect(await db.session.count({ where: { userId: id } })).toBe(1)
  })

  it('refuses to delete a user who has audit log entries', async () => {
    const { id } = await newUser()
    await db.auditLog.create({ data: { userId: id, action: 'test', details: {} } })
    await expect(ownerDb.user.delete({ where: { id } })).rejects.toThrow('History cannot be deleted or rewritten: DELETE on users')
    expect(await db.user.count({ where: { id } })).toBe(1)
  })

  it('has the three triggers on the users, switched on', async () => {
    const triggers = await db.$queryRaw<{ name: string }[]>`
      SELECT tgname::text AS name FROM pg_trigger WHERE tgrelid = 'users'::regclass AND NOT tgisinternal AND tgenabled = 'O' ORDER BY 1`
    expect(triggers.map(({ name }) => name)).toEqual(['refuse_delete', 'refuse_new_role', 'refuse_truncate'])
  })

  // The adapter shifts every date when the connection does not use UTC
  it('connects in UTC, whatever the time zone of the server is', async () => {
    const actual = await readLines(db.$queryRaw`SELECT current_setting('TimeZone') AS "line"`)
    expect(actual).toEqual(['UTC'])
  })

  it('reads a time set by the database as the current time', async () => {
    await db.$executeRaw`
      INSERT INTO rate_limit_locks (id, identifier, locked_until)
      VALUES (gen_random_uuid(), 'phone:0599000198', now())`
    const lock = await db.rateLimitLock.findUniqueOrThrow({
      where: { identifier: 'phone:0599000198' },
    })
    expect(Math.abs(Date.now() - lock.createdAt.getTime())).toBeLessThan(60_000)
    expect(Math.abs(Date.now() - lock.lockedUntil.getTime())).toBeLessThan(60_000)
  })

  it('stores the exact moment of a date', async () => {
    const expiresAt = new Date('2026-07-01T10:20:30.123Z')
    const { id: userId } = await newUser()
    const { id } = await newSession(userId, 'token-e', expiresAt)

    expect((await db.session.findUniqueOrThrow({ where: { id } })).expiresAt).toEqual(expiresAt)
    const stored = await readLines(db.$queryRaw`
      SELECT (expires_at AT TIME ZONE 'UTC')::text AS "line" FROM sessions WHERE id = ${id}::uuid`)
    expect(stored).toEqual(['2026-07-01 10:20:30.123'])
  })
})
