-- All or nothing: Prisma saves each statement for itself without this
BEGIN;
SET LOCAL lock_timeout = '10s';

-- 1. Whose row it is, and what it is about, never changes. Another student, subject or exam is always a new row.
-- Without this, one wrong UPDATE gives the grades or answers of a student to somebody else, and nothing shows it.
-- WHEN compares the values, so an UPDATE that writes the same value again passes
DO $$
DECLARE
  t text;
  columns text[];
  changed text;
BEGIN
  FOR t, columns IN SELECT * FROM (VALUES
    ('offerings', ARRAY['id', 'subject_id', 'semester']), -- The academic year can change (academic-structure 4.10)
    ('class_subjects', ARRAY['id', 'class_id', 'offering_id', 'subject_id', 'semester']),
    ('teacher_assignments', ARRAY['id', 'offering_id', 'teacher_id', 'started_by_id']),
    ('class_memberships', ARRAY['id', 'student_id', 'class_id']),
    ('enrollments', ARRAY['id', 'student_id', 'offering_id', 'transferred_from_id']), -- The class can change (13.3)
    ('year3_recitations', ARRAY['id', 'student_id', 'recorded_by_id', 'created_at']),
    ('questions', ARRAY['id', 'subject_id', 'import_id', 'import_number']),
    ('exams', ARRAY['id', 'offering_id']),
    ('exam_questions', ARRAY['id', 'exam_id', 'question_id']),
    ('exam_makeups', ARRAY['id', 'exam_id', 'student_id', 'created_by_id']),
    ('makeup_requests', ARRAY['id', 'exam_id', 'student_id', 'reason']),
    ('book_editions', ARRAY['id', 'subject_id']),
    ('lectures', ARRAY['id', 'offering_id']),
    ('attendance', ARRAY['lecture_id', 'student_id'])
  ) AS v
  LOOP
    SELECT string_agg(format('NEW.%1$I IS DISTINCT FROM OLD.%1$I', c), ' OR ') INTO changed FROM unnest(columns) c;
    EXECUTE format('CREATE TRIGGER refuse_new_place BEFORE UPDATE OF %s ON %I FOR EACH ROW WHEN (%s)
      EXECUTE FUNCTION refuse_history_change()', array_to_string(columns, ', '), t, changed);
  END LOOP;
END;
$$;

-- 2. What was taken back stays so. A new entry or a new makeup exam is a new row
CREATE TRIGGER refuse_change_after_cancel BEFORE UPDATE ON year3_recitations FOR EACH ROW
  WHEN (OLD.cancelled_at IS NOT NULL) EXECUTE FUNCTION refuse_history_change();
CREATE TRIGGER refuse_change_after_withdrawal BEFORE UPDATE ON exam_makeups FOR EACH ROW
  WHEN (OLD.withdrawn_at IS NOT NULL) EXECUTE FUNCTION refuse_history_change();

COMMIT;
