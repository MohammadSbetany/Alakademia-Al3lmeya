-- CreateTable
CREATE TABLE "practice_exams" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "day_number" SMALLINT NOT NULL,
    "question_count" SMALLINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "submitted_at" TIMESTAMPTZ(3),
    "correct" SMALLINT,
    "replaced_at" TIMESTAMPTZ(3),

    CONSTRAINT "practice_exams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "practice_questions" (
    "practice_exam_id" UUID NOT NULL,
    "place" SMALLINT NOT NULL,
    "question_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "option_key" SMALLINT,

    CONSTRAINT "practice_questions_pkey" PRIMARY KEY ("practice_exam_id","place")
);

-- CreateTable
CREATE TABLE "question_reports" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "day" DATE NOT NULL,
    "text" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "closed_at" TIMESTAMPTZ(3),
    "closed_by_id" UUID,

    CONSTRAINT "question_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "practice_exams_student_id_submitted_at_idx" ON "practice_exams"("student_id", "submitted_at");

-- CreateIndex
CREATE INDEX "practice_exams_subject_id_idx" ON "practice_exams"("subject_id");

-- CreateIndex
CREATE UNIQUE INDEX "practice_exams_student_id_day_day_number_key" ON "practice_exams"("student_id", "day", "day_number");

-- CreateIndex
CREATE UNIQUE INDEX "practice_questions_practice_exam_id_question_id_key" ON "practice_questions"("practice_exam_id", "question_id");

-- CreateIndex
CREATE INDEX "question_reports_student_id_day_idx" ON "question_reports"("student_id", "day");

-- CreateIndex
CREATE INDEX "question_reports_question_id_idx" ON "question_reports"("question_id");

-- CreateIndex
CREATE UNIQUE INDEX "question_reports_student_id_question_id_version_key" ON "question_reports"("student_id", "question_id", "version");

-- AddForeignKey
ALTER TABLE "practice_exams" ADD CONSTRAINT "practice_exams_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_exams" ADD CONSTRAINT "practice_exams_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_questions" ADD CONSTRAINT "practice_questions_practice_exam_id_fkey" FOREIGN KEY ("practice_exam_id") REFERENCES "practice_exams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "practice_questions" ADD CONSTRAINT "practice_questions_question_id_version_fkey" FOREIGN KEY ("question_id", "version") REFERENCES "question_versions"("question_id", "number") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_reports" ADD CONSTRAINT "question_reports_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_reports" ADD CONSTRAINT "question_reports_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_reports" ADD CONSTRAINT "question_reports_question_id_version_fkey" FOREIGN KEY ("question_id", "version") REFERENCES "question_versions"("question_id", "number") ON DELETE RESTRICT ON UPDATE CASCADE;

