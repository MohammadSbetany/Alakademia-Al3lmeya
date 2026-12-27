-- 1. One unfinished practice exam for each student and subject, also for parallel requests (1.11)
CREATE UNIQUE INDEX practice_exams_one_unfinished ON practice_exams (student_id, subject_id)
  WHERE submitted_at IS NULL AND replaced_at IS NULL;

-- 2. The number on the dashboard and the list of open reports (6.1)
CREATE INDEX question_reports_open ON question_reports (question_id, created_at) WHERE closed_at IS NULL;

-- 3. Values
ALTER TABLE practice_exams
  ADD CONSTRAINT practice_exams_numbers CHECK (question_count BETWEEN 5 AND 30 AND day_number >= 1),
  ADD CONSTRAINT practice_exams_score CHECK ((submitted_at IS NULL) = (correct IS NULL) AND correct BETWEEN 0 AND question_count),
  ADD CONSTRAINT practice_exams_end CHECK (
    num_nonnulls(submitted_at, replaced_at) <= 1 AND replaced_at >= created_at
    AND submitted_at >= created_at AND submitted_at < created_at + interval '24 hours'
  );
ALTER TABLE practice_questions
  ADD CONSTRAINT practice_questions_values CHECK (place BETWEEN 1 AND 30 AND option_key BETWEEN 1 AND 4);
ALTER TABLE question_reports
  ADD CONSTRAINT question_reports_text CHECK (text <> '' AND char_length(text) <= 500),
  ADD CONSTRAINT question_reports_closed CHECK (num_nonnulls(closed_at, closed_by_id) IN (0, 2) AND closed_at >= created_at);

-- 4. Nothing is deleted. The function exists since academic-structure
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['practice_exams', 'practice_questions', 'question_reports'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_delete BEFORE DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
    EXECUTE format('CREATE TRIGGER refuse_truncate BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
END;
$$;

-- 5. A practice exam that was submitted or replaced never changes, and its content never changes at all
CREATE TRIGGER refuse_new_content BEFORE UPDATE OF id, student_id, subject_id, day, day_number, question_count, created_at ON practice_exams
  FOR EACH ROW EXECUTE FUNCTION refuse_history_change();
CREATE TRIGGER refuse_change_after_end BEFORE UPDATE ON practice_exams
  FOR EACH ROW WHEN (OLD.submitted_at IS NOT NULL OR OLD.replaced_at IS NOT NULL) EXECUTE FUNCTION refuse_history_change();
CREATE TRIGGER refuse_new_content BEFORE UPDATE OF practice_exam_id, place, question_id, version ON practice_questions
  FOR EACH ROW EXECUTE FUNCTION refuse_history_change();
CREATE FUNCTION refuse_late_practice_answer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM practice_exams p WHERE p.id = NEW.practice_exam_id AND p.submitted_at IS NULL AND p.replaced_at IS NULL) THEN
    RAISE EXCEPTION 'This practice exam has ended' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER refuse_late_answer BEFORE UPDATE OF option_key ON practice_questions
  FOR EACH ROW EXECUTE FUNCTION refuse_late_practice_answer();
-- Only closing and opening again change a report (6.5, 6.6)
CREATE TRIGGER refuse_new_content BEFORE UPDATE OF id, student_id, question_id, version, day, text, created_at ON question_reports
  FOR EACH ROW EXECUTE FUNCTION refuse_history_change();
