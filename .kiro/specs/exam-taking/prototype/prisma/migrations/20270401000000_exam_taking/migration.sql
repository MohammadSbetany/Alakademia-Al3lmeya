-- CreateEnum
CREATE TYPE "AttemptEnd" AS ENUM ('SUBMITTED', 'REPLACED', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "exam_attempts" (
    "id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "makeup_id" UUID,
    "enrollment_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "end_kind" "AttemptEnd",
    "ends_set_at" TIMESTAMPTZ(3) NOT NULL,
    "question_order" UUID[],
    "option_seed" UUID,
    "page_number" INTEGER NOT NULL DEFAULT 0,
    "login_at" TIMESTAMPTZ(3),

    CONSTRAINT "exam_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_answers" (
    "attempt_id" UUID NOT NULL,
    "exam_question_id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "option_key" SMALLINT NOT NULL,
    "page" INTEGER NOT NULL,
    "place" INTEGER NOT NULL,
    "saved_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "exam_answers_pkey" PRIMARY KEY ("attempt_id","exam_question_id")
);

-- CreateTable
CREATE TABLE "exam_intro_answers" (
    "attempt_id" UUID NOT NULL,
    "intro_question_id" UUID NOT NULL,
    "text" TEXT,
    "boxes" SMALLINT[],

    CONSTRAINT "exam_intro_answers_pkey" PRIMARY KEY ("attempt_id","intro_question_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "exam_attempts_makeup_id_key" ON "exam_attempts"("makeup_id");

-- CreateIndex
CREATE INDEX "exam_attempts_exam_id_student_id_started_at_idx" ON "exam_attempts"("exam_id", "student_id", "started_at");

-- CreateIndex
CREATE INDEX "exam_attempts_student_id_ends_at_idx" ON "exam_attempts"("student_id", "ends_at");

-- CreateIndex
CREATE INDEX "exam_attempts_enrollment_id_idx" ON "exam_attempts"("enrollment_id");

-- CreateIndex
CREATE UNIQUE INDEX "exam_attempts_id_exam_id_key" ON "exam_attempts"("id", "exam_id");

-- CreateIndex
CREATE INDEX "exam_answers_exam_question_id_idx" ON "exam_answers"("exam_question_id");

-- CreateIndex
CREATE INDEX "exam_intro_answers_intro_question_id_idx" ON "exam_intro_answers"("intro_question_id");

-- AddForeignKey
ALTER TABLE "exam_attempts" ADD CONSTRAINT "exam_attempts_exam_id_fkey" FOREIGN KEY ("exam_id") REFERENCES "exams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_attempts" ADD CONSTRAINT "exam_attempts_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_attempts" ADD CONSTRAINT "exam_attempts_makeup_id_exam_id_student_id_fkey" FOREIGN KEY ("makeup_id", "exam_id", "student_id") REFERENCES "exam_makeups"("id", "exam_id", "student_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_attempts" ADD CONSTRAINT "exam_attempts_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_answers" ADD CONSTRAINT "exam_answers_attempt_id_exam_id_fkey" FOREIGN KEY ("attempt_id", "exam_id") REFERENCES "exam_attempts"("id", "exam_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_answers" ADD CONSTRAINT "exam_answers_exam_question_id_exam_id_fkey" FOREIGN KEY ("exam_question_id", "exam_id") REFERENCES "exam_questions"("id", "exam_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_intro_answers" ADD CONSTRAINT "exam_intro_answers_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "exam_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_intro_answers" ADD CONSTRAINT "exam_intro_answers_intro_question_id_fkey" FOREIGN KEY ("intro_question_id") REFERENCES "exam_intro_questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

