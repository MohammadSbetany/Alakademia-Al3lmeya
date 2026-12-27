-- CreateEnum
CREATE TYPE "Difficulty" AS ENUM ('EASY', 'MEDIUM', 'HARD');

-- CreateEnum
CREATE TYPE "ExamType" AS ENUM ('MIDTERM', 'FINAL', 'ADDITIONAL', 'DEMO');

-- CreateEnum
CREATE TYPE "ExamQuestionState" AS ENUM ('IN', 'DROPPED', 'REMOVED');

-- CreateEnum
CREATE TYPE "MakeupDecision" AS ENUM ('ACCEPTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "IntroType" AS ENUM ('OPEN', 'CHECKBOXES');

-- CreateTable
CREATE TABLE "questions" (
    "id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "exact_key" TEXT NOT NULL,
    "similar_key" TEXT NOT NULL,
    "search_text" TEXT NOT NULL,
    "hidden_at" TIMESTAMPTZ(3),
    "added_by_id" UUID NOT NULL,
    "import_id" UUID,
    "import_number" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "question_versions" (
    "question_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "options" TEXT[],
    "option_keys" SMALLINT[],
    "exact_key" TEXT NOT NULL,
    "similar_key" TEXT NOT NULL,
    "only_for_exam_id" UUID,
    "saved_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "question_versions_pkey" PRIMARY KEY ("question_id","number")
);

-- CreateTable
CREATE TABLE "answer_keys" (
    "question_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "correct_key" SMALLINT NOT NULL,
    "difficulty" "Difficulty" NOT NULL,

    CONSTRAINT "answer_keys_pkey" PRIMARY KEY ("question_id","number")
);

-- CreateTable
CREATE TABLE "question_imports" (
    "id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_hash" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "question_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_previews" (
    "id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_hash" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "import_previews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exams" (
    "id" UUID NOT NULL,
    "offering_id" UUID NOT NULL,
    "type" "ExamType" NOT NULL,
    "name" TEXT,
    "percentage" DECIMAL(5,2) NOT NULL,
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "duration_minutes" SMALLINT,
    "shuffle_questions" BOOLEAN NOT NULL DEFAULT false,
    "shuffle_options" BOOLEAN NOT NULL DEFAULT false,
    "published_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "released_at" TIMESTAMPTZ(3),
    "corrected_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "exams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_questions" (
    "id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "points" DECIMAL(5,2) NOT NULL,
    "state" "ExamQuestionState" NOT NULL DEFAULT 'IN',
    "added_at" TIMESTAMPTZ(3) NOT NULL,
    "text_corrected_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "exam_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_makeups" (
    "id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "withdrawn_at" TIMESTAMPTZ(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "exam_makeups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "makeup_requests" (
    "id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "decision" "MakeupDecision",
    "note" TEXT,
    "decided_at" TIMESTAMPTZ(3),
    "decided_by_id" UUID,
    "makeup_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "makeup_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_intro_questions" (
    "id" UUID NOT NULL,
    "series_id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "type" "IntroType" NOT NULL,
    "text" TEXT NOT NULL,
    "boxes" TEXT[],
    "required" BOOLEAN NOT NULL,
    "retired_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "exam_intro_questions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "questions_subject_id_created_at_idx" ON "questions"("subject_id", "created_at");

-- CreateIndex
CREATE INDEX "questions_import_id_idx" ON "questions"("import_id");

-- CreateIndex
CREATE UNIQUE INDEX "questions_subject_id_exact_key_key" ON "questions"("subject_id", "exact_key");

-- CreateIndex
CREATE UNIQUE INDEX "questions_id_version_key" ON "questions"("id", "version");

-- CreateIndex
CREATE INDEX "question_versions_exact_key_idx" ON "question_versions"("exact_key");

-- CreateIndex
CREATE INDEX "question_imports_subject_id_created_at_idx" ON "question_imports"("subject_id", "created_at");

-- CreateIndex
CREATE INDEX "import_previews_created_at_idx" ON "import_previews"("created_at");

-- CreateIndex
CREATE INDEX "exams_offering_id_idx" ON "exams"("offering_id");

-- CreateIndex
CREATE INDEX "exams_starts_at_idx" ON "exams"("starts_at");

-- CreateIndex
CREATE INDEX "exam_questions_question_id_version_idx" ON "exam_questions"("question_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "exam_questions_exam_id_question_id_key" ON "exam_questions"("exam_id", "question_id");

-- CreateIndex
CREATE UNIQUE INDEX "exam_questions_id_exam_id_key" ON "exam_questions"("id", "exam_id");

-- CreateIndex
CREATE INDEX "exam_makeups_exam_id_student_id_idx" ON "exam_makeups"("exam_id", "student_id");

-- CreateIndex
CREATE INDEX "exam_makeups_student_id_idx" ON "exam_makeups"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "exam_makeups_id_exam_id_student_id_key" ON "exam_makeups"("id", "exam_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "makeup_requests_makeup_id_key" ON "makeup_requests"("makeup_id");

-- CreateIndex
CREATE INDEX "makeup_requests_created_at_idx" ON "makeup_requests"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "makeup_requests_exam_id_student_id_key" ON "makeup_requests"("exam_id", "student_id");

-- CreateIndex
CREATE INDEX "exam_intro_questions_exam_id_idx" ON "exam_intro_questions"("exam_id");

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_added_by_id_fkey" FOREIGN KEY ("added_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "question_imports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_id_version_fkey" FOREIGN KEY ("id", "version") REFERENCES "question_versions"("question_id", "number") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "question_versions" ADD CONSTRAINT "question_versions_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_versions" ADD CONSTRAINT "question_versions_only_for_exam_id_fkey" FOREIGN KEY ("only_for_exam_id") REFERENCES "exams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_versions" ADD CONSTRAINT "question_versions_saved_by_id_fkey" FOREIGN KEY ("saved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "answer_keys" ADD CONSTRAINT "answer_keys_question_id_number_fkey" FOREIGN KEY ("question_id", "number") REFERENCES "question_versions"("question_id", "number") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_imports" ADD CONSTRAINT "question_imports_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_imports" ADD CONSTRAINT "question_imports_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_previews" ADD CONSTRAINT "import_previews_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_previews" ADD CONSTRAINT "import_previews_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exams" ADD CONSTRAINT "exams_offering_id_fkey" FOREIGN KEY ("offering_id") REFERENCES "offerings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exams" ADD CONSTRAINT "exams_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_questions" ADD CONSTRAINT "exam_questions_exam_id_fkey" FOREIGN KEY ("exam_id") REFERENCES "exams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_questions" ADD CONSTRAINT "exam_questions_question_id_version_fkey" FOREIGN KEY ("question_id", "version") REFERENCES "question_versions"("question_id", "number") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_makeups" ADD CONSTRAINT "exam_makeups_exam_id_fkey" FOREIGN KEY ("exam_id") REFERENCES "exams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_makeups" ADD CONSTRAINT "exam_makeups_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_makeups" ADD CONSTRAINT "exam_makeups_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "makeup_requests" ADD CONSTRAINT "makeup_requests_exam_id_fkey" FOREIGN KEY ("exam_id") REFERENCES "exams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "makeup_requests" ADD CONSTRAINT "makeup_requests_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "makeup_requests" ADD CONSTRAINT "makeup_requests_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "makeup_requests" ADD CONSTRAINT "makeup_requests_makeup_id_fkey" FOREIGN KEY ("makeup_id") REFERENCES "exam_makeups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_intro_questions" ADD CONSTRAINT "exam_intro_questions_exam_id_fkey" FOREIGN KEY ("exam_id") REFERENCES "exams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

