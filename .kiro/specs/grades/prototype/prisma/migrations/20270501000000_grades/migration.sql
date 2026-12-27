-- CreateEnum
CREATE TYPE "ExamDecision" AS ENUM ('USED', 'KEPT');

-- AlterTable
ALTER TABLE "academic_years" ADD COLUMN     "pass_mark" SMALLINT NOT NULL DEFAULT 60;

-- AlterTable
ALTER TABLE "offerings" ADD COLUMN     "activities_percentage" DECIMAL(5,2) NOT NULL DEFAULT 20;

-- CreateTable
CREATE TABLE "entered_grades" (
    "id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "offering_id" UUID NOT NULL,
    "exam_id" UUID,
    "number" INTEGER NOT NULL,
    "value" DECIMAL(5,2),
    "out_of" DECIMAL(5,2) NOT NULL,
    "saved_by_id" UUID NOT NULL,
    "saved_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "entered_grades_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_result_decisions" (
    "id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "offering_id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "kind" "ExamDecision" NOT NULL,
    "attempt_id" UUID,
    "moved_from_id" UUID,
    "points" DECIMAL(7,2) NOT NULL,
    "total" DECIMAL(7,2) NOT NULL,
    "decided_by_id" UUID NOT NULL,
    "decided_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "exam_result_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grade_releases" (
    "id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "released_at" TIMESTAMPTZ(3) NOT NULL,
    "released_by_id" UUID NOT NULL,
    "ended_at" TIMESTAMPTZ(3),
    "ended_by_id" UUID,

    CONSTRAINT "grade_releases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "required_hizb" (
    "study_year" SMALLINT NOT NULL,
    "semester" "Semester" NOT NULL,
    "numbers" SMALLINT[],
    "updated_by_id" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "required_hizb_pkey" PRIMARY KEY ("study_year","semester")
);

-- CreateTable
CREATE TABLE "semester_recitations" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "semester" "Semester" NOT NULL,
    "class_id" UUID NOT NULL,
    "study_year" SMALLINT NOT NULL,
    "hizb_numbers" SMALLINT[],
    "result" "RecitationResult" NOT NULL,
    "recited_on" DATE NOT NULL,
    "recorded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "cancelled_at" TIMESTAMPTZ(3),

    CONSTRAINT "semester_recitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "semester_recitation_changes" (
    "id" UUID NOT NULL,
    "recitation_id" UUID NOT NULL,
    "old_result" "RecitationResult" NOT NULL,
    "old_recited_on" DATE NOT NULL,
    "cancelled" BOOLEAN NOT NULL,
    "changed_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "semester_recitation_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "entered_grades_exam_id_idx" ON "entered_grades"("exam_id");

-- CreateIndex
CREATE UNIQUE INDEX "entered_grades_enrollment_id_exam_id_number_key" ON "entered_grades"("enrollment_id", "exam_id", "number");

-- CreateIndex
CREATE INDEX "exam_result_decisions_exam_id_idx" ON "exam_result_decisions"("exam_id");

-- CreateIndex
CREATE UNIQUE INDEX "exam_result_decisions_enrollment_id_exam_id_number_key" ON "exam_result_decisions"("enrollment_id", "exam_id", "number");

-- CreateIndex
CREATE INDEX "grade_releases_enrollment_id_idx" ON "grade_releases"("enrollment_id");

-- CreateIndex
CREATE INDEX "semester_recitations_student_id_idx" ON "semester_recitations"("student_id");

-- CreateIndex
CREATE INDEX "semester_recitations_class_id_idx" ON "semester_recitations"("class_id");

-- CreateIndex
CREATE INDEX "semester_recitation_changes_recitation_id_idx" ON "semester_recitation_changes"("recitation_id");

-- CreateIndex
CREATE UNIQUE INDEX "enrollments_id_offering_id_key" ON "enrollments"("id", "offering_id");

-- CreateIndex
CREATE UNIQUE INDEX "exams_id_offering_id_key" ON "exams"("id", "offering_id");

-- AddForeignKey
ALTER TABLE "entered_grades" ADD CONSTRAINT "entered_grades_enrollment_id_offering_id_fkey" FOREIGN KEY ("enrollment_id", "offering_id") REFERENCES "enrollments"("id", "offering_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entered_grades" ADD CONSTRAINT "entered_grades_offering_id_fkey" FOREIGN KEY ("offering_id") REFERENCES "offerings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entered_grades" ADD CONSTRAINT "entered_grades_exam_id_offering_id_fkey" FOREIGN KEY ("exam_id", "offering_id") REFERENCES "exams"("id", "offering_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entered_grades" ADD CONSTRAINT "entered_grades_saved_by_id_fkey" FOREIGN KEY ("saved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_result_decisions" ADD CONSTRAINT "exam_result_decisions_enrollment_id_offering_id_fkey" FOREIGN KEY ("enrollment_id", "offering_id") REFERENCES "enrollments"("id", "offering_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_result_decisions" ADD CONSTRAINT "exam_result_decisions_offering_id_fkey" FOREIGN KEY ("offering_id") REFERENCES "offerings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_result_decisions" ADD CONSTRAINT "exam_result_decisions_exam_id_offering_id_fkey" FOREIGN KEY ("exam_id", "offering_id") REFERENCES "exams"("id", "offering_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_result_decisions" ADD CONSTRAINT "exam_result_decisions_attempt_id_exam_id_fkey" FOREIGN KEY ("attempt_id", "exam_id") REFERENCES "exam_attempts"("id", "exam_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_result_decisions" ADD CONSTRAINT "exam_result_decisions_moved_from_id_fkey" FOREIGN KEY ("moved_from_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_result_decisions" ADD CONSTRAINT "exam_result_decisions_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grade_releases" ADD CONSTRAINT "grade_releases_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grade_releases" ADD CONSTRAINT "grade_releases_released_by_id_fkey" FOREIGN KEY ("released_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grade_releases" ADD CONSTRAINT "grade_releases_ended_by_id_fkey" FOREIGN KEY ("ended_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "required_hizb" ADD CONSTRAINT "required_hizb_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semester_recitations" ADD CONSTRAINT "semester_recitations_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semester_recitations" ADD CONSTRAINT "semester_recitations_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semester_recitations" ADD CONSTRAINT "semester_recitations_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semester_recitations" ADD CONSTRAINT "semester_recitations_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semester_recitation_changes" ADD CONSTRAINT "semester_recitation_changes_recitation_id_fkey" FOREIGN KEY ("recitation_id") REFERENCES "semester_recitations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semester_recitation_changes" ADD CONSTRAINT "semester_recitation_changes_changed_by_id_fkey" FOREIGN KEY ("changed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

