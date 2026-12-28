BEGIN;

-- The released exam in whose result the student reported the question. Null: a practice exam (practice-exams 5.8)
ALTER TABLE "question_reports" ADD COLUMN "exam_id" UUID;
ALTER TABLE "question_reports" ADD CONSTRAINT "question_reports_exam_id_fkey" FOREIGN KEY ("exam_id") REFERENCES "exams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One report for each place: practice, or this exam. With one for all places, "already reported" in the result of an exam would
-- tell the student that the question was also in practice or in another exam (5.4). NULLS NOT DISTINCT: practice is one place
DROP INDEX "question_reports_student_id_question_id_version_key";
CREATE UNIQUE INDEX "question_reports_student_id_question_id_version_exam_id_key"
  ON "question_reports"("student_id", "question_id", "version", "exam_id") NULLS NOT DISTINCT;

-- Like the rest of a report, it never changes. Only closing and opening again do (6.5, 6.6)
DROP TRIGGER refuse_new_content ON question_reports;
CREATE TRIGGER refuse_new_content BEFORE UPDATE OF id, student_id, question_id, version, day, text, created_at, exam_id ON question_reports
  FOR EACH ROW EXECUTE FUNCTION refuse_history_change();

COMMIT;
