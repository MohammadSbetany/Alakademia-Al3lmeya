-- All or nothing: Prisma saves each statement for itself without this
BEGIN;
SET LOCAL lock_timeout = '10s';

-- Two rows that a third one connects must belong together: an attempt needs an enrollment of the same student in the subject
-- of the exam. A foreign key sees only that each of them exists.
-- Everything that is read here never changes (migration rows_keep_their_place, and the triggers of the exams), so one look
-- when the row is saved is enough, without a lock and also for requests at the same moment. The end of a practice exam is the exception.
-- AFTER: a CHECK or a foreign key that says more exactly what is wrong comes first.
-- search_path: a temporary table with the same name must not come first (security-operations 4.1)
CREATE FUNCTION refuse_wrong_place() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  fits boolean;
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'class_memberships' THEN
      fits := EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.student_id AND u.role = 'STUDENT');
    WHEN 'teacher_assignments' THEN
      fits := EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.teacher_id AND u.role = 'TEACHER');
    WHEN 'enrollments' THEN -- A transfer continues the same subject in the same semester (academic-structure 13.4)
      fits := EXISTS (
        SELECT 1 FROM enrollments n JOIN offerings a ON a.id = n.offering_id JOIN offerings b ON b.id = NEW.offering_id
        WHERE n.id = NEW.transferred_from_id AND n.student_id = NEW.student_id
          AND (a.subject_id, a.semester) = (b.subject_id, b.semester));
    WHEN 'attendance' THEN
      fits := EXISTS (
        SELECT 1 FROM enrollments n JOIN lectures l ON l.offering_id = n.offering_id
        WHERE n.id = NEW.enrollment_id AND n.student_id = NEW.student_id AND l.id = NEW.lecture_id);
    WHEN 'exam_questions' THEN
      fits := EXISTS (
        SELECT 1 FROM exams e JOIN offerings o ON o.id = e.offering_id JOIN questions q ON q.subject_id = o.subject_id
        WHERE e.id = NEW.exam_id AND q.id = NEW.question_id);
    WHEN 'makeup_requests' THEN
      fits := EXISTS (
        SELECT 1 FROM exam_makeups m WHERE m.id = NEW.makeup_id AND m.exam_id = NEW.exam_id AND m.student_id = NEW.student_id);
    WHEN 'exam_attempts' THEN
      fits := EXISTS (
        SELECT 1 FROM enrollments n JOIN exams e ON e.offering_id = n.offering_id
        WHERE n.id = NEW.enrollment_id AND n.student_id = NEW.student_id AND e.id = NEW.exam_id);
    WHEN 'exam_intro_answers' THEN -- A question of this exam, a text only for an open one, and only boxes that it has
      fits := EXISTS (
        SELECT 1 FROM exam_attempts a JOIN exam_intro_questions q ON q.exam_id = a.exam_id
        WHERE a.id = NEW.attempt_id AND q.id = NEW.intro_question_id AND (q.type = 'OPEN') = (NEW.text IS NOT NULL)
          AND NOT EXISTS (SELECT 1 FROM unnest(NEW.boxes) b WHERE b >= cardinality(q.boxes)));
    WHEN 'practice_questions' THEN -- And never a question more after the end. Only this can change, so it waits for a submission
      fits := EXISTS (
        SELECT 1 FROM practice_exams p JOIN questions q ON q.subject_id = p.subject_id
        WHERE p.id = NEW.practice_exam_id AND q.id = NEW.question_id AND p.submitted_at IS NULL AND p.replaced_at IS NULL
        FOR SHARE OF p);
  END CASE;
  IF NOT fits THEN
    RAISE EXCEPTION 'This row does not belong here: % on %', TG_OP, TG_TABLE_NAME;
  END IF;
  RETURN NULL;
END;
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['class_memberships', 'teacher_assignments', 'exam_questions', 'exam_attempts', 'exam_intro_answers',
    'practice_questions'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_wrong_place AFTER INSERT ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_wrong_place()', t);
  END LOOP;
END;
$$;
-- One that continues itself has its own CHECK
CREATE TRIGGER refuse_wrong_place AFTER INSERT ON enrollments
  FOR EACH ROW WHEN (NEW.transferred_from_id <> NEW.id) EXECUTE FUNCTION refuse_wrong_place();
CREATE TRIGGER refuse_wrong_place AFTER INSERT OR UPDATE OF makeup_id ON makeup_requests
  FOR EACH ROW WHEN (NEW.makeup_id IS NOT NULL) EXECUTE FUNCTION refuse_wrong_place();
CREATE TRIGGER refuse_wrong_place AFTER INSERT OR UPDATE OF enrollment_id ON attendance
  FOR EACH ROW EXECUTE FUNCTION refuse_wrong_place();

COMMIT;
