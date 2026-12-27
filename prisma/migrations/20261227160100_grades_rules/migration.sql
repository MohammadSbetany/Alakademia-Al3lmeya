-- 1. Duplicates that must be impossible, also for parallel requests
CREATE UNIQUE INDEX entered_grades_activities ON entered_grades (enrollment_id, number) WHERE exam_id IS NULL;
CREATE UNIQUE INDEX grade_releases_one_open ON grade_releases (enrollment_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX semester_recitations_one ON semester_recitations (student_id, academic_year_id, semester) WHERE cancelled_at IS NULL;

-- 2. Values. Prisma leaves its lists nullable, and a check accepts NULL
ALTER TABLE required_hizb ALTER numbers SET NOT NULL;
ALTER TABLE semester_recitations ALTER hizb_numbers SET NOT NULL;
ALTER TABLE academic_years ADD CONSTRAINT academic_years_pass_mark CHECK (pass_mark BETWEEN 1 AND 100);
ALTER TABLE offerings ADD CONSTRAINT offerings_activities_percentage CHECK (activities_percentage BETWEEN 0 AND 100);
ALTER TABLE entered_grades ADD CONSTRAINT entered_grades_values
  CHECK (number >= 1 AND out_of > 0 AND out_of <= 100 AND (value IS NULL OR value BETWEEN 0 AND out_of));
ALTER TABLE exam_result_decisions ADD CONSTRAINT exam_result_decisions_values
  CHECK (number >= 1 AND total > 0 AND points BETWEEN 0 AND total AND (attempt_id IS NULL OR moved_from_id IS NULL)
    AND (attempt_id IS NOT NULL OR moved_from_id IS NOT NULL OR points = 0));
ALTER TABLE grade_releases ADD CONSTRAINT grade_releases_end
  CHECK ((ended_at IS NULL) = (ended_by_id IS NULL));
ALTER TABLE required_hizb ADD CONSTRAINT required_hizb_values
  CHECK (study_year BETWEEN 1 AND 4 AND cardinality(numbers) BETWEEN 1 AND 60 AND 1 <= ALL (numbers) AND 60 >= ALL (numbers)
    AND array_position(numbers, NULL) IS NULL);
ALTER TABLE semester_recitations ADD CONSTRAINT semester_recitations_values
  CHECK (study_year BETWEEN 1 AND 4 AND cardinality(hizb_numbers) BETWEEN 1 AND 60 AND 1 <= ALL (hizb_numbers) AND 60 >= ALL (hizb_numbers)
    AND array_position(hizb_numbers, NULL) IS NULL);

-- 3. Nothing is deleted (15.7). The function exists since academic-structure
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['entered_grades', 'exam_result_decisions', 'grade_releases', 'required_hizb', 'semester_recitations', 'semester_recitation_changes'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_delete BEFORE DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
    EXECUTE format('CREATE TRIGGER refuse_truncate BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['entered_grades', 'exam_result_decisions', 'semester_recitation_changes'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_update BEFORE UPDATE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
END;
$$;
-- A release can only end, once
CREATE TRIGGER refuse_change BEFORE UPDATE ON grade_releases FOR EACH ROW
  WHEN (OLD.ended_at IS NOT NULL OR (NEW.id, NEW.enrollment_id, NEW.released_at, NEW.released_by_id) IS DISTINCT FROM (OLD.id, OLD.enrollment_id, OLD.released_at, OLD.released_by_id))
  EXECUTE FUNCTION refuse_history_change();
-- A cancelled recitation stays cancelled, and it never moves to another student, semester or class
CREATE TRIGGER refuse_change BEFORE UPDATE ON semester_recitations FOR EACH ROW
  WHEN (OLD.cancelled_at IS NOT NULL OR (NEW.id, NEW.student_id, NEW.academic_year_id, NEW.semester, NEW.class_id, NEW.study_year, NEW.hizb_numbers, NEW.created_at)
    IS DISTINCT FROM (OLD.id, OLD.student_id, OLD.academic_year_id, OLD.semester, OLD.class_id, OLD.study_year, OLD.hizb_numbers, OLD.created_at))
  EXECUTE FUNCTION refuse_history_change();
