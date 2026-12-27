-- CreateEnum
CREATE TYPE "LectureStatus" AS ENUM ('SCHEDULED', 'CANCELLED', 'MISTAKE');

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT');

-- CreateTable
CREATE TABLE "lectures" (
    "id" UUID NOT NULL,
    "offering_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "start_time" TIME(0) NOT NULL,
    "end_time" TIME(0) NOT NULL,
    "status" "LectureStatus" NOT NULL DEFAULT 'SCHEDULED',
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lectures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance" (
    "lecture_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "status" "AttendanceStatus",
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "attendance_pkey" PRIMARY KEY ("lecture_id","student_id")
);

-- CreateTable
CREATE TABLE "attendance_values" (
    "id" UUID NOT NULL,
    "lecture_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "status" "AttendanceStatus",
    "saved_by_id" UUID NOT NULL,
    "saved_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "attendance_values_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lectures_offering_id_day_idx" ON "lectures"("offering_id", "day");

-- CreateIndex
CREATE INDEX "lectures_day_idx" ON "lectures"("day");

-- CreateIndex
CREATE INDEX "attendance_student_id_idx" ON "attendance"("student_id");

-- CreateIndex
CREATE INDEX "attendance_values_lecture_id_student_id_saved_at_idx" ON "attendance_values"("lecture_id", "student_id", "saved_at");

-- AddForeignKey
ALTER TABLE "lectures" ADD CONSTRAINT "lectures_offering_id_fkey" FOREIGN KEY ("offering_id") REFERENCES "offerings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_lecture_id_fkey" FOREIGN KEY ("lecture_id") REFERENCES "lectures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_membership_id_student_id_fkey" FOREIGN KEY ("membership_id", "student_id") REFERENCES "class_memberships"("id", "student_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_values" ADD CONSTRAINT "attendance_values_lecture_id_student_id_fkey" FOREIGN KEY ("lecture_id", "student_id") REFERENCES "attendance"("lecture_id", "student_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_values" ADD CONSTRAINT "attendance_values_saved_by_id_fkey" FOREIGN KEY ("saved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

