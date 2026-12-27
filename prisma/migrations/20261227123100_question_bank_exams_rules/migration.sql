-- 1. The question and its first version point to each other, so this key is checked at the end of the transaction
ALTER TABLE questions ALTER CONSTRAINT questions_id_version_fkey DEFERRABLE INITIALLY DEFERRED;

-- 2. Duplicates that must be impossible, also for parallel requests
CREATE UNIQUE INDEX exams_one_midterm_and_final ON exams (offering_id, type) WHERE type IN ('MIDTERM', 'FINAL');
CREATE UNIQUE INDEX exams_name ON exams (offering_id, name) WHERE cancelled_at IS NULL AND name IS NOT NULL;
CREATE UNIQUE INDEX exam_intro_questions_one_current ON exam_intro_questions (series_id) WHERE retired_at IS NULL;

-- 3. Small partial indexes for the release check and for the lists of admin
CREATE INDEX exam_makeups_valid ON exam_makeups (exam_id, ends_at) WHERE withdrawn_at IS NULL;
CREATE INDEX makeup_requests_undecided ON makeup_requests (exam_id) WHERE decision IS NULL;

-- 4. Values. Prisma leaves its lists nullable, and a check accepts NULL
ALTER TABLE question_versions ALTER options SET NOT NULL, ALTER option_keys SET NOT NULL;
ALTER TABLE exam_intro_questions ALTER boxes SET NOT NULL;
ALTER TABLE question_versions
  ADD CONSTRAINT question_versions_text CHECK (text <> '' AND char_length(text) <= 2000),
  ADD CONSTRAINT question_versions_options CHECK (
    cardinality(options) = 4 AND array_position(options, NULL) IS NULL AND array_position(options, '') IS NULL
    AND greatest(char_length(options[1]), char_length(options[2]), char_length(options[3]), char_length(options[4])) <= 500
  ),
  ADD CONSTRAINT question_versions_keys CHECK (
    cardinality(option_keys) = 4 AND option_keys @> '{1,2,3,4}'::smallint[]
  ),
  ADD CONSTRAINT question_versions_number CHECK (number >= 1);
ALTER TABLE answer_keys ADD CONSTRAINT answer_keys_correct CHECK (correct_key BETWEEN 1 AND 4);
ALTER TABLE questions
  ADD CONSTRAINT questions_import CHECK (num_nonnulls(import_id, import_number) IN (0, 2));
ALTER TABLE exams
  ADD CONSTRAINT exams_name_by_type CHECK ((type IN ('MIDTERM', 'FINAL')) = (name IS NULL) AND name <> '' AND name = btrim(name)),
  ADD CONSTRAINT exams_percentage CHECK (percentage BETWEEN 0 AND 100 AND (type <> 'DEMO' OR percentage = 0)),
  ADD CONSTRAINT exams_dates CHECK (ends_at > starts_at),
  ADD CONSTRAINT exams_duration CHECK (
    duration_minutes BETWEEN 1 AND 600 AND duration_minutes * interval '1 minute' <= ends_at - starts_at
  ),
  ADD CONSTRAINT exams_published_complete CHECK (
    published_at IS NULL OR num_nonnulls(starts_at, ends_at, duration_minutes) = 3
  );
ALTER TABLE exam_questions
  ADD CONSTRAINT exam_questions_points CHECK (points > 0 AND points <= 100);
ALTER TABLE exam_makeups ADD CONSTRAINT exam_makeups_dates CHECK (ends_at > starts_at);
ALTER TABLE makeup_requests
  ADD CONSTRAINT makeup_requests_reason CHECK (reason <> '' AND char_length(reason) <= 500 AND char_length(note) <= 500),
  ADD CONSTRAINT makeup_requests_decision CHECK (
    num_nonnulls(decision, decided_at, decided_by_id) IN (0, 3)
    AND (makeup_id IS NOT NULL) = (decision IS NOT DISTINCT FROM 'ACCEPTED')
    AND (note IS NULL OR decision IS NOT DISTINCT FROM 'REJECTED')
  );
ALTER TABLE exam_intro_questions
  ADD CONSTRAINT exam_intro_questions_text CHECK (text <> '' AND char_length(text) <= 2000),
  ADD CONSTRAINT exam_intro_questions_boxes CHECK (
    CASE type WHEN 'OPEN' THEN cardinality(boxes) = 0
    ELSE cardinality(boxes) BETWEEN 1 AND 10 AND array_position(boxes, NULL) IS NULL AND array_position(boxes, '') IS NULL END
  );

-- 5. History is never deleted, and versions never change. The function exists since academic-structure
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['questions', 'question_versions', 'answer_keys', 'question_imports', 'exams', 'exam_questions',
    'exam_makeups', 'makeup_requests'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_delete BEFORE DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
    EXECUTE format('CREATE TRIGGER refuse_truncate BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['question_versions', 'answer_keys', 'question_imports'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_update BEFORE UPDATE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
END;
$$;
-- Deleting is allowed here until somebody answered: then the foreign key of spec 7 refuses it
CREATE TRIGGER refuse_new_content BEFORE UPDATE OF series_id, exam_id, type, text, boxes, required ON exam_intro_questions
  FOR EACH ROW EXECUTE FUNCTION refuse_history_change();

-- 6. The search compares bytes, which is faster and does not depend on the language of the server
ALTER TABLE questions ALTER COLUMN search_text TYPE text COLLATE "C";

-- 7. Midterm and final for the offerings that exist already (7.1), with their audit entries (15.1)
WITH added AS (
  INSERT INTO exams (id, offering_id, type, percentage, created_at, updated_at)
  SELECT gen_random_uuid(), o.id, t.type, 40, now(), now()
  FROM offerings o CROSS JOIN (VALUES ('MIDTERM'::"ExamType"), ('FINAL')) AS t (type)
  RETURNING id, offering_id, type
)
INSERT INTO audit_logs (id, action, details, created_at)
SELECT gen_random_uuid(), 'exam_created', jsonb_build_object(
  'automatic', true, 'examId', id, 'offeringId', offering_id, 'type', type, 'percentage', '40'), now()
FROM added;

-- Nothing searches these columns, and with 100,000 questions ANALYZE needs 15 s for them and 0.7 s without
ALTER TABLE question_versions ALTER text SET STATISTICS 0, ALTER options SET STATISTICS 0;
