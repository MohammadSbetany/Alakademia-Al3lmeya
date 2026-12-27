-- 1. One attempt in the exam itself, also for parallel requests (9.1). For a makeup exam, the unique makeup_id does it
CREATE UNIQUE INDEX exam_attempts_one_in_exam ON exam_attempts (exam_id, student_id) WHERE makeup_id IS NULL;

-- 2. Values. Prisma leaves its lists nullable, and a check accepts NULL
ALTER TABLE exam_attempts ALTER question_order SET NOT NULL;
ALTER TABLE exam_intro_answers ALTER boxes SET NOT NULL;
ALTER TABLE exam_attempts
  ADD CONSTRAINT exam_attempts_times CHECK (ends_at >= started_at AND ends_set_at >= started_at),
  -- An action ends an attempt at its own moment or, for a request that waited, a little earlier. Never in the future
  ADD CONSTRAINT exam_attempts_end CHECK (end_kind IS NULL OR ends_at <= ends_set_at);
ALTER TABLE exam_answers
  ADD CONSTRAINT exam_answers_values CHECK (option_key BETWEEN 1 AND 4 AND page >= 1 AND place >= 1);
ALTER TABLE exam_intro_answers
  ADD CONSTRAINT exam_intro_answers_one CHECK (
    CASE WHEN text IS NULL THEN cardinality(boxes) BETWEEN 1 AND 10 AND boxes <@ '{0,1,2,3,4,5,6,7,8,9}'::smallint[]
    ELSE cardinality(boxes) = 0 AND text <> '' AND char_length(text) <= 1000 END
  );

-- 3. Nothing is deleted (16.4). The function exists since academic-structure
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['exam_attempts', 'exam_answers', 'exam_intro_answers'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_delete BEFORE DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
    EXECUTE format('CREATE TRIGGER refuse_truncate BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
END;
$$;
CREATE TRIGGER refuse_update BEFORE UPDATE ON exam_intro_answers
  FOR EACH ROW EXECUTE FUNCTION refuse_history_change();
CREATE TRIGGER refuse_new_start BEFORE UPDATE OF id, exam_id, student_id, makeup_id, enrollment_id, started_at, question_order, option_seed
  ON exam_attempts FOR EACH ROW EXECUTE FUNCTION refuse_history_change();

-- 4. An ended attempt never runs again (3.8)
CREATE FUNCTION keep_attempt_ended() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.end_kind IS NOT NULL OR NEW.ends_set_at >= OLD.ends_at AND NEW.ends_at > OLD.ends_at THEN
    RAISE EXCEPTION 'This attempt has ended';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER keep_attempt_ended BEFORE UPDATE OF ends_at, end_kind, ends_set_at ON exam_attempts
  FOR EACH ROW EXECUTE FUNCTION keep_attempt_ended();

-- 5. An ended attempt gets no answer (16.6). `saved_at` is the time that decides
CREATE FUNCTION refuse_late_answer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.attempt_id, NEW.exam_question_id) <> (OLD.attempt_id, OLD.exam_question_id)
    OR NOT EXISTS (SELECT 1 FROM exam_attempts a WHERE a.id = NEW.attempt_id AND a.end_kind IS NULL AND NEW.saved_at < a.ends_at)
  THEN
    RAISE EXCEPTION 'This attempt has ended';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER refuse_late_answer BEFORE INSERT OR UPDATE ON exam_answers
  FOR EACH ROW EXECUTE FUNCTION refuse_late_answer();
