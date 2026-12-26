-- 1. Duplicates that must be impossible, also for parallel requests

-- One open main membership per student
CREATE UNIQUE INDEX class_memberships_one_open_main
  ON class_memberships (student_id)
  WHERE kind = 'MAIN' AND ended_on IS NULL AND result IS NULL AND mistake_action_id IS NULL;

-- One open subject-only membership per student and class
CREATE UNIQUE INDEX class_memberships_one_open_subject_only
  ON class_memberships (student_id, class_id)
  WHERE kind = 'SUBJECT_ONLY' AND ended_on IS NULL AND result IS NULL AND mistake_action_id IS NULL;

-- One active or completed enrollment per student and offering
CREATE UNIQUE INDEX enrollments_one_per_offering
  ON enrollments (student_id, offering_id) WHERE ended_on IS NULL;

-- One open assignment per teacher and offering
CREATE UNIQUE INDEX teacher_assignments_one_open
  ON teacher_assignments (offering_id, teacher_id) WHERE ended_on IS NULL;

-- A class has a subject once per semester
CREATE UNIQUE INDEX class_subjects_one_open
  ON class_subjects (class_id, subject_id, semester) WHERE removed_at IS NULL;

-- 2. Dates of a year and its semesters. The end date belongs to the period, so '[]'
ALTER TABLE academic_years
  ADD CONSTRAINT academic_years_dates CHECK (
    end_date > start_date AND semester1_end > semester1_start AND semester2_end > semester2_start
  ),
  ADD CONSTRAINT academic_years_semesters_inside CHECK (
    semester1_start >= start_date AND semester2_end <= end_date
  ),
  ADD CONSTRAINT academic_years_semesters_in_order CHECK (semester2_start > semester1_end),
  ADD CONSTRAINT academic_years_no_overlap
    EXCLUDE USING gist (daterange(start_date, end_date, '[]') WITH &&);

-- 3. Values
ALTER TABLE subjects ADD CONSTRAINT subjects_name CHECK (name <> '' AND name = btrim(name));
ALTER TABLE classes
  ADD CONSTRAINT classes_name CHECK (name <> '' AND name = btrim(name)),
  ADD CONSTRAINT classes_study_year CHECK (study_year BETWEEN 1 AND 4),
  ADD CONSTRAINT classes_next_is_another CHECK (next_class_id <> id);
ALTER TABLE teacher_assignments
  ADD CONSTRAINT teacher_assignments_end CHECK (
    num_nonnulls(ended_on, ended_by_id) IN (0, 2) AND ended_on >= started_on
  );
ALTER TABLE class_memberships
  ADD CONSTRAINT class_memberships_end CHECK (
    num_nonnulls(ended_on, end_kind, end_action_id) IN (0, 3) AND ended_on >= started_on
    AND end_kind <> 'MISTAKE'
  ),
  ADD CONSTRAINT class_memberships_result CHECK (
    num_nonnulls(result, result_on, result_action_id) IN (0, 3) AND result_on >= started_on
  );
ALTER TABLE enrollments
  ADD CONSTRAINT enrollments_study_year CHECK (counted_study_year BETWEEN 1 AND 4),
  ADD CONSTRAINT enrollments_end CHECK (
    num_nonnulls(ended_on, end_kind, end_action_id) IN (0, 3) AND ended_on >= started_on
  ),
  ADD CONSTRAINT enrollments_not_from_itself CHECK (transferred_from_id <> id);
ALTER TABLE enrollment_moves
  ADD CONSTRAINT enrollment_moves_two_classes CHECK (from_membership_id <> to_membership_id);

-- 4. History is never deleted, and some of it never changes
CREATE FUNCTION refuse_history_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'History cannot be deleted or rewritten: % on %', TG_OP, TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'academic_years', 'subjects', 'classes', 'offerings', 'class_subjects', 'teacher_assignments',
    'student_actions', 'class_memberships', 'enrollments', 'enrollment_moves',
    'year3_recitations', 'year3_recitation_changes'
  ] LOOP
    EXECUTE format('CREATE TRIGGER refuse_delete BEFORE DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
    EXECUTE format('CREATE TRIGGER refuse_truncate BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['student_actions', 'enrollment_moves', 'year3_recitation_changes'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_update BEFORE UPDATE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
END;
$$;

-- 5. Arabic alphabetical order. The default order puts أحمد before إبراهيم and depends on the server.
-- Equality and uniqueness stay exact
ALTER TABLE users ALTER COLUMN full_name TYPE text COLLATE "ar-x-icu";
ALTER TABLE subjects ALTER COLUMN name TYPE text COLLATE "ar-x-icu";
ALTER TABLE classes ALTER COLUMN name TYPE text COLLATE "ar-x-icu";
