/**
 * Every constraint, unique index and trigger of the database, without the primary keys. `_name` stands for `table_name`.
 * A migration that adds, renames or removes one changes this list too: tests/integration/operations/check-data.test.ts compares them
 */
const BY_TABLE = {
  academic_years: '_dates _no_overlap _pass_mark _semesters_in_order _semesters_inside refuse_delete refuse_truncate',
  answer_keys: '_correct _question_id_number_fkey refuse_delete refuse_truncate refuse_update',
  attendance:
    '_enrollment_id_fkey _lecture_id_fkey _membership_id_student_id_fkey _student_id_fkey refuse_delete refuse_new_place ' +
    'refuse_truncate refuse_wrong_place',
  attendance_values: '_lecture_id_student_id_fkey _saved_by_id_fkey refuse_delete refuse_truncate refuse_update',
  audit_logs: '_user_id_fkey prevent_audit_delete prevent_audit_truncate prevent_audit_update',
  book_editions:
    '_current_file_id_id_fkey _one_first _start_year_id_fkey _subject_id_fkey _subject_id_start_year_id_key _title ' +
    'refuse_delete refuse_new_place refuse_truncate',
  book_files: '_edition_id_fkey _id_edition_id_key _uploaded_by_id_fkey _values refuse_delete refuse_truncate refuse_update',
  book_upload_parts: '_part _upload_id_fkey',
  book_uploads: '_pages_bytes _subject_id_fkey _uploaded_by_id_fkey _values',
  class_memberships:
    '_class_id_fkey _end _end_action_id_fkey _id_student_id_key _mistake_action_id_fkey _one_open_main ' +
    '_one_open_subject_only _result _result_action_id_fkey _start_action_id_fkey _student_id_fkey refuse_delete ' +
    'refuse_new_place refuse_truncate refuse_wrong_place',
  class_subjects: '_class_id_fkey _offering_id_subject_id_semester_fkey _one_open refuse_delete refuse_new_place refuse_truncate',
  classes:
    '_academic_year_id_fkey _academic_year_id_study_year_name_key _name _next_class_id_fkey _next_is_another _study_year ' +
    'refuse_delete refuse_truncate',
  enrollment_moves:
    '_action_id_fkey _enrollment_id_fkey _from_membership_id_fkey _to_membership_id_fkey _two_classes refuse_delete ' +
    'refuse_truncate refuse_update',
  enrollments:
    '_end _end_action_id_fkey _id_offering_id_key _membership_id_student_id_fkey _not_from_itself _offering_id_fkey ' +
    '_one_per_offering _start_action_id_fkey _study_year _transferred_from_id_fkey refuse_delete refuse_new_place ' +
    'refuse_truncate refuse_wrong_place',
  entered_grades:
    '_activities _enrollment_id_exam_id_number_key _enrollment_id_offering_id_fkey _exam_id_offering_id_fkey ' +
    '_offering_id_fkey _saved_by_id_fkey _values refuse_delete refuse_truncate refuse_update',
  exam_answers:
    '_attempt_id_exam_id_fkey _exam_question_id_exam_id_fkey _values refuse_delete refuse_late_answer refuse_truncate',
  exam_attempts:
    '_end _enrollment_id_fkey _exam_id_fkey _id_exam_id_key _makeup_id_exam_id_student_id_fkey _makeup_id_key _one_in_exam ' +
    '_student_id_fkey _times keep_attempt_ended refuse_delete refuse_new_start refuse_truncate refuse_wrong_place',
  exam_intro_answers:
    '_attempt_id_fkey _intro_question_id_fkey _one refuse_delete refuse_truncate refuse_update refuse_wrong_place',
  exam_intro_questions: '_boxes _exam_id_fkey _one_current _text refuse_new_content',
  exam_makeups:
    '_created_by_id_fkey _dates _exam_id_fkey _id_exam_id_student_id_key _student_id_fkey refuse_change_after_withdrawal ' +
    'refuse_delete refuse_new_place refuse_truncate',
  exam_questions:
    '_exam_id_fkey _exam_id_question_id_key _id_exam_id_key _points _question_id_version_fkey refuse_delete ' +
    'refuse_new_place refuse_truncate refuse_wrong_place',
  exam_result_decisions:
    '_attempt_id_exam_id_fkey _decided_by_id_fkey _enrollment_id_exam_id_number_key _enrollment_id_offering_id_fkey ' +
    '_exam_id_offering_id_fkey _moved_from_id_fkey _offering_id_fkey _values refuse_delete refuse_truncate refuse_update',
  exams:
    '_created_by_id_fkey _dates _duration _id_offering_id_key _name _name_by_type _offering_id_fkey _one_midterm_and_final ' +
    '_percentage _published_complete refuse_delete refuse_new_place refuse_truncate',
  grade_releases:
    '_end _ended_by_id_fkey _enrollment_id_fkey _one_open _released_by_id_fkey refuse_change refuse_delete refuse_truncate',
  import_previews: '_created_by_id_fkey _subject_id_fkey',
  lectures: '_offering_id_fkey _one_per_start _times refuse_delete refuse_new_place refuse_truncate',
  makeup_requests:
    '_decided_by_id_fkey _decision _exam_id_fkey _exam_id_student_id_key _makeup_id_fkey _makeup_id_key _reason ' +
    '_student_id_fkey refuse_delete refuse_new_place refuse_truncate refuse_wrong_place',
  offerings:
    '_academic_year_id_fkey _activities_percentage _id_subject_id_semester_key _subject_id_fkey refuse_delete ' +
    'refuse_new_place refuse_truncate',
  practice_exams:
    '_end _numbers _one_unfinished _score _student_id_day_day_number_key _student_id_fkey _subject_id_fkey ' +
    'refuse_change_after_end refuse_delete refuse_new_content refuse_truncate',
  practice_questions:
    '_practice_exam_id_fkey _practice_exam_id_question_id_key _question_id_version_fkey _values refuse_delete ' +
    'refuse_late_answer refuse_new_content refuse_truncate refuse_wrong_place',
  question_imports: '_created_by_id_fkey _subject_id_fkey refuse_delete refuse_truncate refuse_update',
  question_reports:
    '_closed _closed_by_id_fkey _exam_id_fkey _question_id_version_fkey _student_id_fkey ' +
    '_student_id_question_id_version_exam_id_key _text refuse_delete refuse_new_content refuse_truncate',
  question_versions:
    '_keys _number _only_for_exam_id_fkey _options _question_id_fkey _saved_by_id_fkey _text refuse_delete refuse_truncate ' +
    'refuse_update',
  questions:
    '_added_by_id_fkey _id_version_fkey _id_version_key _import _import_id_fkey _subject_id_exact_key_key _subject_id_fkey ' +
    'refuse_delete refuse_new_place refuse_truncate',
  rate_limit_locks: '_identifier_key',
  reading_positions: '_edition_id_fkey _page _user_id_fkey',
  required_hizb: 'refuse_delete refuse_truncate _updated_by_id_fkey _values',
  semester_recitation_changes: 'refuse_delete refuse_truncate refuse_update _changed_by_id_fkey _recitation_id_fkey',
  semester_recitations:
    'refuse_change refuse_delete refuse_truncate _academic_year_id_fkey _class_id_fkey _one _recorded_by_id_fkey ' +
    '_student_id_fkey _values',
  sessions: '_token_hash_key _user_id_fkey _user_id_key',
  student_actions: 'refuse_delete refuse_truncate refuse_update _recorded_by_id_fkey _student_id_fkey',
  subjects: 'refuse_delete refuse_truncate _name _name_key',
  teacher_assignments:
    'refuse_delete refuse_new_place refuse_truncate refuse_wrong_place _end _ended_by_id_fkey _offering_id_fkey _one_open ' +
    '_started_by_id_fkey _teacher_id_fkey',
  users: 'refuse_delete refuse_new_role refuse_truncate _id_number_hmac_key _last4 _name _phone',
  year3_recitation_changes: 'refuse_delete refuse_truncate refuse_update _changed_by_id_fkey _recitation_id_fkey',
  year3_recitations:
    'refuse_change_after_cancel refuse_delete refuse_new_place refuse_truncate _recorded_by_id_fkey _student_id_fkey',
}

/** As `table.name` */
export const DATABASE_RULES = Object.entries(BY_TABLE).flatMap(([table, names]) =>
  names.split(' ').map((name) => `${table}.${name.startsWith('_') ? table + name : name}`)
)
