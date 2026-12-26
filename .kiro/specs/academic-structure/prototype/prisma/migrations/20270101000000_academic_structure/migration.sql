-- CreateEnum
CREATE TYPE "Semester" AS ENUM ('FIRST', 'SECOND');

-- CreateEnum
CREATE TYPE "MembershipKind" AS ENUM ('MAIN', 'SUBJECT_ONLY');

-- CreateEnum
CREATE TYPE "EndKind" AS ENUM ('LEFT', 'REMOVED', 'TRANSFERRED', 'SUBJECT_REMOVED', 'MISTAKE');

-- CreateEnum
CREATE TYPE "YearResult" AS ENUM ('PASSED', 'STAYED');

-- CreateEnum
CREATE TYPE "CountedYearSource" AS ENUM ('REPEAT', 'LEFT_OUT', 'CLASS', 'ADMIN');

-- CreateEnum
CREATE TYPE "RecitationResult" AS ENUM ('PASSED', 'NOT_PASSED');

-- CreateTable
CREATE TABLE "academic_years" (
    "id" UUID NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "semester1_start" DATE NOT NULL,
    "semester1_end" DATE NOT NULL,
    "semester2_start" DATE NOT NULL,
    "semester2_end" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "academic_years_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subjects" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "stopped_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subjects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "classes" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "study_year" SMALLINT NOT NULL,
    "next_class_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "classes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offerings" (
    "id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "semester" "Semester" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "offerings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_subjects" (
    "id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "offering_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "semester" "Semester" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMPTZ(3),

    CONSTRAINT "class_subjects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teacher_assignments" (
    "id" UUID NOT NULL,
    "offering_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "started_on" DATE NOT NULL,
    "started_by_id" UUID NOT NULL,
    "ended_on" DATE,
    "ended_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "teacher_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_actions" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "reason" TEXT,
    "recorded_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "student_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_memberships" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "kind" "MembershipKind" NOT NULL,
    "started_on" DATE NOT NULL,
    "start_action_id" UUID NOT NULL,
    "opened_at" TIMESTAMPTZ(3) NOT NULL,
    "ended_on" DATE,
    "end_kind" "EndKind",
    "end_action_id" UUID,
    "result" "YearResult",
    "result_at" TIMESTAMPTZ(3),
    "result_action_id" UUID,
    "mistake_action_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "class_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrollments" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "offering_id" UUID NOT NULL,
    "counted_study_year" SMALLINT NOT NULL,
    "counted_year_source" "CountedYearSource" NOT NULL,
    "started_on" DATE NOT NULL,
    "start_action_id" UUID NOT NULL,
    "transferred_from_id" UUID,
    "ended_on" DATE,
    "end_kind" "EndKind",
    "end_action_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrollment_moves" (
    "id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "from_membership_id" UUID NOT NULL,
    "to_membership_id" UUID NOT NULL,
    "moved_on" DATE NOT NULL,
    "action_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "enrollment_moves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "year3_recitations" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "result" "RecitationResult" NOT NULL,
    "recited_on" DATE NOT NULL,
    "recorded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "cancelled_at" TIMESTAMPTZ(3),

    CONSTRAINT "year3_recitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "year3_recitation_changes" (
    "id" UUID NOT NULL,
    "recitation_id" UUID NOT NULL,
    "old_result" "RecitationResult" NOT NULL,
    "old_recited_on" DATE NOT NULL,
    "cancelled" BOOLEAN NOT NULL,
    "changed_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "year3_recitation_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subjects_name_key" ON "subjects"("name");

-- CreateIndex
CREATE INDEX "classes_next_class_id_idx" ON "classes"("next_class_id");

-- CreateIndex
CREATE UNIQUE INDEX "classes_academic_year_id_study_year_name_key" ON "classes"("academic_year_id", "study_year", "name");

-- CreateIndex
CREATE INDEX "offerings_academic_year_id_semester_subject_id_idx" ON "offerings"("academic_year_id", "semester", "subject_id");

-- CreateIndex
CREATE INDEX "offerings_subject_id_idx" ON "offerings"("subject_id");

-- CreateIndex
CREATE UNIQUE INDEX "offerings_id_subject_id_semester_key" ON "offerings"("id", "subject_id", "semester");

-- CreateIndex
CREATE INDEX "class_subjects_class_id_idx" ON "class_subjects"("class_id");

-- CreateIndex
CREATE INDEX "class_subjects_offering_id_idx" ON "class_subjects"("offering_id");

-- CreateIndex
CREATE INDEX "teacher_assignments_offering_id_idx" ON "teacher_assignments"("offering_id");

-- CreateIndex
CREATE INDEX "teacher_assignments_teacher_id_idx" ON "teacher_assignments"("teacher_id");

-- CreateIndex
CREATE INDEX "student_actions_student_id_created_at_idx" ON "student_actions"("student_id", "created_at");

-- CreateIndex
CREATE INDEX "class_memberships_student_id_opened_at_idx" ON "class_memberships"("student_id", "opened_at");

-- CreateIndex
CREATE INDEX "class_memberships_class_id_idx" ON "class_memberships"("class_id");

-- CreateIndex
CREATE UNIQUE INDEX "class_memberships_id_student_id_key" ON "class_memberships"("id", "student_id");

-- CreateIndex
CREATE INDEX "enrollments_student_id_idx" ON "enrollments"("student_id");

-- CreateIndex
CREATE INDEX "enrollments_membership_id_idx" ON "enrollments"("membership_id");

-- CreateIndex
CREATE INDEX "enrollments_offering_id_idx" ON "enrollments"("offering_id");

-- CreateIndex
CREATE INDEX "enrollments_transferred_from_id_idx" ON "enrollments"("transferred_from_id");

-- CreateIndex
CREATE INDEX "enrollment_moves_enrollment_id_idx" ON "enrollment_moves"("enrollment_id");

-- CreateIndex
CREATE INDEX "enrollment_moves_from_membership_id_idx" ON "enrollment_moves"("from_membership_id");

-- CreateIndex
CREATE INDEX "enrollment_moves_to_membership_id_idx" ON "enrollment_moves"("to_membership_id");

-- CreateIndex
CREATE INDEX "year3_recitations_student_id_recited_on_idx" ON "year3_recitations"("student_id", "recited_on");

-- CreateIndex
CREATE INDEX "year3_recitation_changes_recitation_id_idx" ON "year3_recitation_changes"("recitation_id");

-- AddForeignKey
ALTER TABLE "classes" ADD CONSTRAINT "classes_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "classes" ADD CONSTRAINT "classes_next_class_id_fkey" FOREIGN KEY ("next_class_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offerings" ADD CONSTRAINT "offerings_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offerings" ADD CONSTRAINT "offerings_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_subjects" ADD CONSTRAINT "class_subjects_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_subjects" ADD CONSTRAINT "class_subjects_offering_id_subject_id_semester_fkey" FOREIGN KEY ("offering_id", "subject_id", "semester") REFERENCES "offerings"("id", "subject_id", "semester") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_assignments" ADD CONSTRAINT "teacher_assignments_offering_id_fkey" FOREIGN KEY ("offering_id") REFERENCES "offerings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_assignments" ADD CONSTRAINT "teacher_assignments_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_assignments" ADD CONSTRAINT "teacher_assignments_started_by_id_fkey" FOREIGN KEY ("started_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_assignments" ADD CONSTRAINT "teacher_assignments_ended_by_id_fkey" FOREIGN KEY ("ended_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_actions" ADD CONSTRAINT "student_actions_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_actions" ADD CONSTRAINT "student_actions_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_memberships" ADD CONSTRAINT "class_memberships_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_memberships" ADD CONSTRAINT "class_memberships_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_memberships" ADD CONSTRAINT "class_memberships_start_action_id_fkey" FOREIGN KEY ("start_action_id") REFERENCES "student_actions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_memberships" ADD CONSTRAINT "class_memberships_end_action_id_fkey" FOREIGN KEY ("end_action_id") REFERENCES "student_actions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_memberships" ADD CONSTRAINT "class_memberships_result_action_id_fkey" FOREIGN KEY ("result_action_id") REFERENCES "student_actions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_memberships" ADD CONSTRAINT "class_memberships_mistake_action_id_fkey" FOREIGN KEY ("mistake_action_id") REFERENCES "student_actions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_membership_id_student_id_fkey" FOREIGN KEY ("membership_id", "student_id") REFERENCES "class_memberships"("id", "student_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_offering_id_fkey" FOREIGN KEY ("offering_id") REFERENCES "offerings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_start_action_id_fkey" FOREIGN KEY ("start_action_id") REFERENCES "student_actions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_end_action_id_fkey" FOREIGN KEY ("end_action_id") REFERENCES "student_actions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_transferred_from_id_fkey" FOREIGN KEY ("transferred_from_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_moves" ADD CONSTRAINT "enrollment_moves_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_moves" ADD CONSTRAINT "enrollment_moves_from_membership_id_fkey" FOREIGN KEY ("from_membership_id") REFERENCES "class_memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_moves" ADD CONSTRAINT "enrollment_moves_to_membership_id_fkey" FOREIGN KEY ("to_membership_id") REFERENCES "class_memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_moves" ADD CONSTRAINT "enrollment_moves_action_id_fkey" FOREIGN KEY ("action_id") REFERENCES "student_actions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "year3_recitations" ADD CONSTRAINT "year3_recitations_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "year3_recitations" ADD CONSTRAINT "year3_recitations_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "year3_recitation_changes" ADD CONSTRAINT "year3_recitation_changes_recitation_id_fkey" FOREIGN KEY ("recitation_id") REFERENCES "year3_recitations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "year3_recitation_changes" ADD CONSTRAINT "year3_recitation_changes_changed_by_id_fkey" FOREIGN KEY ("changed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

