# Design Document

**Status:** approved by the project manager, 2026-12-26. Requirements: [requirements.md](requirements.md) (254 criteria). Builds on [foundation-auth](../foundation-auth/design.md). Corrected on the same day after the decisions of §16, and compared with the code of `foundation-auth` after its task 21. §17 lists what that spec has not built yet.

Numbers such as 13.3 are criteria of the requirements. "§6" is a section of this document. Code blocks were type-checked and run on PostgreSQL 16 with Prisma 7.10.1, except where a block is marked as a sketch or as signatures.

## 1. Overview and key decisions

Admin changes the structure through Server Actions. Each action calls one operation in `src/lib/academics/`. Each operation runs in one transaction: take the lock, load the state, check with pure functions, compare the warnings, save, write the audit entries.

| # | Decision | Reason |
|---|----------|--------|
| D1 | One lock for all changes of this spec, `pg_advisory_xact_lock('academic-structure')` | A few admins work here, and 100 students are added in about 0.15 s. With one lock there is no lock order to get wrong. Finer locks would add risk and save nothing |
| D2 | The rules are pure functions on a loaded `StudentState` | One definition for pages, previews, warnings and saving. Easy to test without a database |
| D3 | The database stores only facts: who, when, ended, result, mistake. Every status is calculated | Semesters end because time passes. A stored status would need a nightly job and could be wrong |
| D4 | The two semesters are columns of `academic_years`, not a table | "Exactly two" (2.2) holds by construction, and plain check constraints cover 2.6 to 2.8 |
| D5 | Calendar days are `date` columns, not `timestamptz` | "June 30" is a day, not a moment. A `date` has no summer time problem (§2.2) |
| D6 | A table `student_actions`: one row per action and student. Rows point to the action that started or ended them | An undo knows exactly what belongs together, and the reason is stored once |
| D7 | "أُضيف بالخطأ" is a mark on top of the membership, not a way to end it | Undoing the mark gives back exactly what was there before: open, left or with a result |
| D8 | An enrollment that continues in another class stays the same row; `enrollment_moves` keeps the old class | 13.3: no break, so later attendance and exams stay on one enrollment |
| D9 | Adding, transfer and placement share one planner, `planMain()` | All three open a main membership. Three copies of the rules would drift apart |
| D10 | A confirmation is a plain hash of the warnings, without a secret | Only an admin can send it, and an admin may confirm anything. The server calculates the warnings again and writes its own result to the audit log (§5) |
| D11 | Partial unique indexes for every exact duplicate, besides the lock | They also hold for code that forgets the lock |
| D12 | No new package | Nothing here needs one |

**Files**

```
src/lib/academics/
├── index.ts             # Public API, also for student pages
├── placing.ts           # Public API of the operations that reach the grades (spec 8): recitations, next class, year results
├── calendar.ts          # Days in Asia/Hebron
├── state.ts             # Types of the loaded students and classes
├── server-context.ts    # authorizeChange and runAction for Server Actions
├── input.ts             # Zod parts of the Server Actions
├── change.ts            # runChange: transaction, lock, actor, retry
├── warnings.ts          # Warning types, fingerprints, confirmation
├── rules.ts             # Status, what ends on a chosen day, repeats, left-out subjects, counted year, limit of 3
├── main-membership.ts   # planMain, addStudents, transferStudent, placeStudent(s)
├── single-subjects.ts   # enrollInSubject, replaceSubject, changeCountedYear, endEnrollment, undoEnrollment
├── corrections.ts       # endMembership, planUndo
├── mistakes.ts, undo.ts # markAddedByMistake, undoMembership; they reach the grades, so placing.ts exports them
├── year-results.ts      # recordYearResult, withdrawYearResult
├── next-class.ts        # setNextClass
├── structure.ts         # Years, subjects, classes, class subjects, assignments
├── recitations.ts       # Year 3 recitation
├── access.ts            # Functions for later specs (§9)
├── views.ts             # What a teacher or student may see
├── records.ts           # hasAcademicRecords (21.12)
└── later-specs.ts       # resultWarnings, placeAfter (spec 8). It reaches the grades, so only placing.ts and lib/accounts lead to it
src/lib/db/queries/
├── academic-state.ts    # loadStudents, loadClasses
├── academic-changes.ts  # Writes shared by the operations
└── academic-lists.ts    # Pages of 20, search, waiting list
src/lib/i18n/warnings.ts     # fillText, warningText
src/app/actions/         # academic-years, subjects, classes, offerings, class-students, student-record, recitations
```

`warnings.ts` imports `node:crypto`. Client components import only its types.

## 2. Data model

### 2.1 Prisma schema additions

New fields in `User`:

```prisma
  memberships         ClassMembership[]
  studentActions      StudentAction[]         @relation("ActionStudent")
  recordedActions     StudentAction[]         @relation("ActionRecorder")
  assignments         TeacherAssignment[]     @relation("AssignmentTeacher")
  startedAssignments  TeacherAssignment[]     @relation("AssignmentStarter")
  endedAssignments    TeacherAssignment[]     @relation("AssignmentEnder")
  recitations         Year3Recitation[]       @relation("RecitationStudent")
  recordedRecitations Year3Recitation[]       @relation("RecitationRecorder")
  recitationChanges   Year3RecitationChange[]
```

New enums and models. In `schema.prisma` the comments are in English: the generated client in `src/` contains the schema, and `ar.ts` must stay the only file there with Arabic text.

```prisma
enum Semester {
  FIRST
  SECOND
}

enum MembershipKind {
  MAIN
  SUBJECT_ONLY
}

enum EndKind {
  LEFT // مغادرة
  REMOVED // إزالة
  TRANSFERRED // نقل
  SUBJECT_REMOVED // أزيلت المادة من الصف
  MISTAKE // أُضيف بالخطأ. Only on enrollments; a membership has mistakeActionId
}

enum YearResult {
  PASSED // ناجح
  STAYED // لم ينجح
}

// Which rule gave the counted study year (10.2 to 10.6)
enum CountedYearSource {
  REPEAT
  LEFT_OUT
  CLASS
  ADMIN
}

enum RecitationResult {
  PASSED
  NOT_PASSED
}

// The two semesters are columns, so a year always has exactly two
model AcademicYear {
  id             String   @id @default(uuid()) @db.Uuid
  startDate      DateTime @map("start_date") @db.Date
  endDate        DateTime @map("end_date") @db.Date
  semester1Start DateTime @map("semester1_start") @db.Date
  semester1End   DateTime @map("semester1_end") @db.Date
  semester2Start DateTime @map("semester2_start") @db.Date
  semester2End   DateTime @map("semester2_end") @db.Date
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz(3)
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz(3)

  classes   Class[]
  offerings Offering[]

  @@map("academic_years")
}

model Subject {
  id        String    @id @default(uuid()) @db.Uuid
  name      String    @unique // Trimmed, with single spaces
  stoppedAt DateTime? @map("stopped_at") @db.Timestamptz(3)
  createdAt DateTime  @default(now()) @map("created_at") @db.Timestamptz(3)
  updatedAt DateTime  @updatedAt @map("updated_at") @db.Timestamptz(3)

  offerings Offering[]

  @@map("subjects")
}

model Class {
  id             String   @id @default(uuid()) @db.Uuid
  name           String // Trimmed, with single spaces
  academicYearId String   @map("academic_year_id") @db.Uuid
  studyYear      Int      @map("study_year") @db.SmallInt // 1 to 4
  nextClassId    String?  @map("next_class_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz(3)
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz(3)

  academicYear    AcademicYear      @relation(fields: [academicYearId], references: [id], onDelete: Restrict)
  nextClass       Class?            @relation("NextClass", fields: [nextClassId], references: [id], onDelete: Restrict)
  previousClasses Class[]           @relation("NextClass")
  subjects        ClassSubject[]
  memberships     ClassMembership[]

  @@unique([academicYearId, studyYear, name])
  @@index([nextClassId])
  @@map("classes")
}

// Subject and semester never change. Only the academic year can (4.10)
model Offering {
  id             String   @id @default(uuid()) @db.Uuid
  subjectId      String   @map("subject_id") @db.Uuid
  academicYearId String   @map("academic_year_id") @db.Uuid
  semester       Semester
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz(3)
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz(3)

  subject       Subject             @relation(fields: [subjectId], references: [id], onDelete: Restrict)
  academicYear  AcademicYear        @relation(fields: [academicYearId], references: [id], onDelete: Restrict)
  classSubjects ClassSubject[]
  assignments   TeacherAssignment[]
  enrollments   Enrollment[]

  @@unique([id, subjectId, semester]) // Target of the foreign key of class_subjects
  @@index([academicYearId, semester, subjectId])
  @@index([subjectId])
  @@map("offerings")
}

// A row is never deleted. A subject that is added again gets a new row
model ClassSubject {
  id         String    @id @default(uuid()) @db.Uuid
  classId    String    @map("class_id") @db.Uuid
  offeringId String    @map("offering_id") @db.Uuid
  subjectId  String    @map("subject_id") @db.Uuid // Same as in the offering, kept so by the foreign key
  semester   Semester
  createdAt  DateTime  @default(now()) @map("created_at") @db.Timestamptz(3) // The operations set it, for 10.9
  removedAt  DateTime? @map("removed_at") @db.Timestamptz(3)

  class    Class    @relation(fields: [classId], references: [id], onDelete: Restrict)
  offering Offering @relation(fields: [offeringId, subjectId, semester], references: [id, subjectId, semester], onDelete: Restrict)

  @@index([classId])
  @@index([offeringId])
  @@map("class_subjects")
}

model TeacherAssignment {
  id          String    @id @default(uuid()) @db.Uuid
  offeringId  String    @map("offering_id") @db.Uuid
  teacherId   String    @map("teacher_id") @db.Uuid
  startedOn   DateTime  @map("started_on") @db.Date
  startedById String    @map("started_by_id") @db.Uuid
  endedOn     DateTime? @map("ended_on") @db.Date
  endedById   String?   @map("ended_by_id") @db.Uuid
  createdAt   DateTime  @default(now()) @map("created_at") @db.Timestamptz(3)
  updatedAt   DateTime  @updatedAt @map("updated_at") @db.Timestamptz(3)

  offering  Offering @relation(fields: [offeringId], references: [id], onDelete: Restrict)
  teacher   User     @relation("AssignmentTeacher", fields: [teacherId], references: [id], onDelete: Restrict)
  startedBy User     @relation("AssignmentStarter", fields: [startedById], references: [id], onDelete: Restrict)
  endedBy   User?    @relation("AssignmentEnder", fields: [endedById], references: [id], onDelete: Restrict)

  @@index([offeringId])
  @@index([teacherId])
  @@map("teacher_assignments")
}

// One action for one student. Every row that the action starts, ends or moves points here,
// so an undo knows what belongs together. Never changed or deleted
model StudentAction {
  id           String   @id @default(uuid()) @db.Uuid
  studentId    String   @map("student_id") @db.Uuid
  reason       String? // Written by admin. Never sent to students or teachers
  recordedById String?  @map("recorded_by_id") @db.Uuid // Null: automatic change
  createdAt    DateTime @map("created_at") @db.Timestamptz(3)

  student            User              @relation("ActionStudent", fields: [studentId], references: [id], onDelete: Restrict)
  recordedBy         User?             @relation("ActionRecorder", fields: [recordedById], references: [id], onDelete: Restrict)
  startedMemberships ClassMembership[] @relation("MembershipStart")
  endedMemberships   ClassMembership[] @relation("MembershipEnd")
  mistakes           ClassMembership[] @relation("MembershipMistake")
  results            ClassMembership[] @relation("MembershipResult")
  startedEnrollments Enrollment[]      @relation("EnrollmentStart")
  endedEnrollments   Enrollment[]      @relation("EnrollmentEnd")
  moves              EnrollmentMove[]

  @@index([studentId, createdAt])
  @@map("student_actions")
}

model ClassMembership {
  id              String         @id @default(uuid()) @db.Uuid
  studentId       String         @map("student_id") @db.Uuid
  classId         String         @map("class_id") @db.Uuid
  kind            MembershipKind
  startedOn       DateTime       @map("started_on") @db.Date
  startActionId   String         @map("start_action_id") @db.Uuid
  openedAt        DateTime       @map("opened_at") @db.Timestamptz(3) // Set again when it is reopened. Decides which one is the latest
  // Ended early
  endedOn         DateTime?      @map("ended_on") @db.Date
  endKind         EndKind?       @map("end_kind")
  endActionId     String?        @map("end_action_id") @db.Uuid
  // Year result
  result          YearResult?
  resultAt        DateTime?      @map("result_at") @db.Timestamptz(3) // Of the first result. A correction does not move it
  resultActionId  String?        @map("result_action_id") @db.Uuid
  // The mark "أُضيف بالخطأ", on top of whatever was there before
  mistakeActionId String?        @map("mistake_action_id") @db.Uuid
  createdAt       DateTime       @default(now()) @map("created_at") @db.Timestamptz(3)
  updatedAt       DateTime       @updatedAt @map("updated_at") @db.Timestamptz(3)

  student       User             @relation(fields: [studentId], references: [id], onDelete: Restrict)
  class         Class            @relation(fields: [classId], references: [id], onDelete: Restrict)
  startAction   StudentAction    @relation("MembershipStart", fields: [startActionId], references: [id], onDelete: Restrict)
  endAction     StudentAction?   @relation("MembershipEnd", fields: [endActionId], references: [id], onDelete: Restrict)
  resultAction  StudentAction?   @relation("MembershipResult", fields: [resultActionId], references: [id], onDelete: Restrict)
  mistakeAction StudentAction?   @relation("MembershipMistake", fields: [mistakeActionId], references: [id], onDelete: Restrict)
  enrollments   Enrollment[]
  movesFrom     EnrollmentMove[] @relation("MoveFrom")
  movesTo       EnrollmentMove[] @relation("MoveTo")

  @@unique([id, studentId]) // Target of the foreign key of enrollments
  @@index([studentId, openedAt])
  @@index([classId])
  @@map("class_memberships")
}

model Enrollment {
  id                String            @id @default(uuid()) @db.Uuid
  studentId         String            @map("student_id") @db.Uuid
  membershipId      String            @map("membership_id") @db.Uuid // The class the student takes it with now
  offeringId        String            @map("offering_id") @db.Uuid
  countedStudyYear  Int               @map("counted_study_year") @db.SmallInt // 1 to 4
  countedYearSource CountedYearSource @map("counted_year_source")
  startedOn         DateTime          @map("started_on") @db.Date
  startActionId     String            @map("start_action_id") @db.Uuid
  transferredFromId String?           @map("transferred_from_id") @db.Uuid // 13.4
  endedOn           DateTime?         @map("ended_on") @db.Date // Null: active or completed
  endKind           EndKind?          @map("end_kind")
  endActionId       String?           @map("end_action_id") @db.Uuid
  createdAt         DateTime          @default(now()) @map("created_at") @db.Timestamptz(3)
  updatedAt         DateTime          @updatedAt @map("updated_at") @db.Timestamptz(3)

  membership      ClassMembership  @relation(fields: [membershipId, studentId], references: [id, studentId], onDelete: Restrict)
  offering        Offering         @relation(fields: [offeringId], references: [id], onDelete: Restrict)
  startAction     StudentAction    @relation("EnrollmentStart", fields: [startActionId], references: [id], onDelete: Restrict)
  endAction       StudentAction?   @relation("EnrollmentEnd", fields: [endActionId], references: [id], onDelete: Restrict)
  transferredFrom Enrollment?      @relation("Transferred", fields: [transferredFromId], references: [id], onDelete: Restrict)
  transferredTo   Enrollment[]     @relation("Transferred")
  moves           EnrollmentMove[]

  @@index([studentId])
  @@index([membershipId])
  @@index([offeringId])
  @@index([transferredFromId])
  @@map("enrollments")
}

// The same enrollment continues with another class (13.3). Never changed or deleted
model EnrollmentMove {
  id               String   @id @default(uuid()) @db.Uuid
  enrollmentId     String   @map("enrollment_id") @db.Uuid
  fromMembershipId String   @map("from_membership_id") @db.Uuid
  toMembershipId   String   @map("to_membership_id") @db.Uuid
  movedOn          DateTime @map("moved_on") @db.Date
  actionId         String   @map("action_id") @db.Uuid
  createdAt        DateTime @default(now()) @map("created_at") @db.Timestamptz(3)

  enrollment     Enrollment      @relation(fields: [enrollmentId], references: [id], onDelete: Restrict)
  fromMembership ClassMembership @relation("MoveFrom", fields: [fromMembershipId], references: [id], onDelete: Restrict)
  toMembership   ClassMembership @relation("MoveTo", fields: [toMembershipId], references: [id], onDelete: Restrict)
  action         StudentAction   @relation(fields: [actionId], references: [id], onDelete: Restrict)

  @@index([enrollmentId])
  @@index([fromMembershipId])
  @@index([toMembershipId])
  @@map("enrollment_moves")
}

model Year3Recitation {
  id           String           @id @db.Uuid // From the form, so sending it twice saves it once
  studentId    String           @map("student_id") @db.Uuid
  result       RecitationResult
  recitedOn    DateTime         @map("recited_on") @db.Date
  recordedById String           @map("recorded_by_id") @db.Uuid
  createdAt    DateTime         @map("created_at") @db.Timestamptz(3)
  updatedAt    DateTime         @updatedAt @map("updated_at") @db.Timestamptz(3)
  cancelledAt  DateTime?        @map("cancelled_at") @db.Timestamptz(3)

  student    User                    @relation("RecitationStudent", fields: [studentId], references: [id], onDelete: Restrict)
  recordedBy User                    @relation("RecitationRecorder", fields: [recordedById], references: [id], onDelete: Restrict)
  changes    Year3RecitationChange[]

  @@index([studentId, recitedOn])
  @@map("year3_recitations")
}

// The values before each change or cancellation. Never changed or deleted
model Year3RecitationChange {
  id           String           @id @default(uuid()) @db.Uuid
  recitationId String           @map("recitation_id") @db.Uuid
  oldResult    RecitationResult @map("old_result")
  oldRecitedOn DateTime         @map("old_recited_on") @db.Date
  cancelled    Boolean // True: this change cancelled the entry
  changedById  String           @map("changed_by_id") @db.Uuid
  createdAt    DateTime         @map("created_at") @db.Timestamptz(3)

  recitation Year3Recitation @relation(fields: [recitationId], references: [id], onDelete: Restrict)
  changedBy  User            @relation(fields: [changedById], references: [id], onDelete: Restrict)

  @@index([recitationId])
  @@map("year3_recitation_changes")
}
```

**Delete rules:** `Restrict` everywhere. Nothing here is ever deleted except an empty class, subject or academic year (§7.10), and a user with academic history cannot be deleted.

**Indexes:** each index serves a real query: the history of a student, the students of a class or offering, the offerings of a year, the open offerings of a teacher. Foreign keys to `student_actions` have no index: the rows are never deleted, and no page searches by action.

**One exception to `database.md`:** calendar days are `@db.Date`. All moments stay `@db.Timestamptz(3)`.

**Why the result has a moment and the leaving a day:** admin chooses the day of a leaving, but a result is always recorded now. A subject can be added to the class on the same day after the result, and 10.9 must see the difference. The result date of 14.5 is `hebronDay(result_at)`.

### 2.2 Calendar days

- In TypeScript a day is the text `YYYY-MM-DD` (`type Day = string`). Two days compare correctly as text. JavaScript `Date` is used only for moments.
- "Today" is the day in Asia/Hebron. A semester has ended when `today > endDate`, so the end date itself still belongs to it (2.5).
- Prisma returns a `date` as midnight UTC. Only the query files convert, with `toColumn` and `fromColumn`.
- Later specs compare a day with a moment through `startOfDay(day)`. A period ends at `startOfDay` of the day after its end date.

```typescript
/** A full day in Asia/Hebron, written YYYY-MM-DD. Two of them compare correctly as text. */
export type Day = string

const PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Hebron', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
})

function hebronClock(instant: Date): { day: Day; asUtc: number } {
  const p = Object.fromEntries(PARTS.formatToParts(instant).map((x) => [x.type, x.value]))
  const day = `${p.year}-${p.month}-${p.day}`
  return { day, asUtc: Date.parse(`${day}T${p.hour}:${p.minute}:${p.second}Z`) }
}

export const hebronDay = (instant: Date): Day => hebronClock(instant).day

/** (Added 2026-12-28, 2.5.) The day on which something with this end was over. An end at 00:00 is the end of the day before */
export const hebronEndDay = (end: Date): Day => hebronDay(new Date(end.getTime() - 1))

/** The moment the day starts in Hebron, in summer and winter time. For lectures and exams (specs 5 to 7) */
export function startOfDay(day: Day): Date {
  const midnight = Date.parse(`${day}T00:00:00Z`)
  let start = midnight
  // The second round corrects the offset on the days when the clock changes
  for (let i = 0; i < 2; i++) start = midnight - (hebronClock(new Date(start)).asUtc - start)
  return new Date(start)
}

/** What the clock in Hebron shows at this moment, for example { day: '2026-10-05', time: '09:30' } */
export function hebronNow(instant: Date): { day: Day; time: string } {
  const { day, asUtc } = hebronClock(instant)
  return { day, time: new Date(asUtc).toISOString().slice(11, 16) }
}

// Prisma gives a DATE column as midnight UTC. Only the query files use these two
export const toColumn = (day: Day): Date => new Date(`${day}T00:00:00Z`)
export const fromColumn = (value: Date): Day => value.toISOString().slice(0, 10)
```

Tested: `startOfDay` gives the same moment as PostgreSQL for all 4,383 days from 2024 to 2035, including every day when the clock changes.

**Start and transfer dates** (6.1, 6.13, 7.1, 7.16, 7.17, 13.1, 13.11). For adding a student, assigning a teacher and a transfer, admin may choose the date. Today is always allowed. An earlier day must be inside the academic year of the class or offering, and a later day is refused:

```typescript
export const startDayAllowed = (day: Day, yearStart: Day, today: Day) =>
  day === today || (day < today && day >= yearStart)
```

"Not before the year starts" cannot be a strict rule for today: classes are filled in August, before September 1. A transfer date must also not be before the start of the old membership. When adding a student closes another main membership (W10), the start date is the transfer date. Placement, single subjects, subjects added to a class, undo and all automatic changes (21.13) use today.

**End dates** (11.3, 11.4): today or earlier, and not before the start of the membership. For a single enrollment, not before its own start and not before the start of its membership: an enrollment that moved is older than its membership.

### 2.3 Raw SQL

A second migration, directly after the generated one:

```sql
-- 1. Duplicates that must be impossible, also for parallel requests

-- One open main membership per student
CREATE UNIQUE INDEX class_memberships_one_open_main
  ON class_memberships (student_id)
  WHERE kind = 'MAIN' AND ended_on IS NULL AND result IS NULL AND mistake_action_id IS NULL;

-- One open subject-only membership per student and class
CREATE UNIQUE INDEX class_memberships_one_open_subject_only
  ON class_memberships (student_id, class_id)
  WHERE kind = 'SUBJECT_ONLY' AND ended_on IS NULL AND result IS NULL AND mistake_action_id IS NULL;

-- One active or completed enrollment per student and offering
CREATE UNIQUE INDEX enrollments_one_per_offering
  ON enrollments (student_id, offering_id) WHERE ended_on IS NULL;

-- One open assignment per teacher and offering
CREATE UNIQUE INDEX teacher_assignments_one_open
  ON teacher_assignments (offering_id, teacher_id) WHERE ended_on IS NULL;

-- A class has a subject once per semester
CREATE UNIQUE INDEX class_subjects_one_open
  ON class_subjects (class_id, subject_id, semester) WHERE removed_at IS NULL;

-- 2. Dates of a year and its semesters. The end date belongs to the period, so '[]'
ALTER TABLE academic_years
  ADD CONSTRAINT academic_years_dates CHECK (
    end_date > start_date AND semester1_end > semester1_start AND semester2_end > semester2_start
  ),
  ADD CONSTRAINT academic_years_semesters_inside CHECK (
    semester1_start >= start_date AND semester2_end <= end_date
  ),
  ADD CONSTRAINT academic_years_semesters_in_order CHECK (semester2_start > semester1_end),
  ADD CONSTRAINT academic_years_no_overlap
    EXCLUDE USING gist (daterange(start_date, end_date, '[]') WITH &&);

-- 3. Values
ALTER TABLE subjects ADD CONSTRAINT subjects_name CHECK (name <> '' AND name = btrim(name));
ALTER TABLE classes
  ADD CONSTRAINT classes_name CHECK (name <> '' AND name = btrim(name)),
  ADD CONSTRAINT classes_study_year CHECK (study_year BETWEEN 1 AND 4),
  ADD CONSTRAINT classes_next_is_another CHECK (next_class_id <> id);
ALTER TABLE teacher_assignments
  ADD CONSTRAINT teacher_assignments_end CHECK (
    num_nonnulls(ended_on, ended_by_id) IN (0, 2) AND ended_on >= started_on
  );
ALTER TABLE class_memberships
  ADD CONSTRAINT class_memberships_end CHECK (
    num_nonnulls(ended_on, end_kind, end_action_id) IN (0, 3) AND ended_on >= started_on
    AND end_kind <> 'MISTAKE'
  ),
  ADD CONSTRAINT class_memberships_result CHECK (
    num_nonnulls(result, result_at, result_action_id) IN (0, 3)
  );
ALTER TABLE enrollments
  ADD CONSTRAINT enrollments_study_year CHECK (counted_study_year BETWEEN 1 AND 4),
  ADD CONSTRAINT enrollments_end CHECK (
    num_nonnulls(ended_on, end_kind, end_action_id) IN (0, 3) AND ended_on >= started_on
  ),
  ADD CONSTRAINT enrollments_not_from_itself CHECK (transferred_from_id <> id);
ALTER TABLE enrollment_moves
  ADD CONSTRAINT enrollment_moves_two_classes CHECK (from_membership_id <> to_membership_id);

-- 4. History is never deleted, and some of it never changes
CREATE FUNCTION refuse_history_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'History cannot be deleted or rewritten: % on %', TG_OP, TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'academic_years', 'subjects', 'classes', 'offerings', 'class_subjects', 'teacher_assignments',
    'student_actions', 'class_memberships', 'enrollments', 'enrollment_moves',
    'year3_recitations', 'year3_recitation_changes'
  ] LOOP
    EXECUTE format('CREATE TRIGGER refuse_delete BEFORE DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
    EXECUTE format('CREATE TRIGGER refuse_truncate BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['student_actions', 'enrollment_moves', 'year3_recitation_changes'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_update BEFORE UPDATE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
END;
$$;

-- 5. Arabic alphabetical order. The default order puts أحمد before إبراهيم and depends on the server.
-- Equality and uniqueness stay exact
ALTER TABLE users ALTER COLUMN full_name TYPE text COLLATE "ar-x-icu";
ALTER TABLE subjects ALTER COLUMN name TYPE text COLLATE "ar-x-icu";
ALTER TABLE classes ALTER COLUMN name TYPE text COLLATE "ar-x-icu";
```

The migration `delete_what_is_empty` replaces `refuse_delete` on `academic_years`, `classes` and `subjects`. The trigger keeps its name, and its function `refuse_delete_in_use()` refuses while a row points to the thing (§7.10). `refuse_truncate` stays.

**Prisma and this SQL:** Prisma 7.10.1 ignores partial indexes, check and exclusion constraints, triggers and collations when it compares schemas. `migrate diff` reports no difference after both migrations, so a later `migrate dev` does not drop them.

**What only the code checks, under the lock:** a class and its offering are in the same academic year (5.10), the role of an account, the limit of 3, and the validity of the next class.

**Test databases:** nothing changes. `global-setup.ts` runs all migrations on the template, and `CREATE DATABASE ... TEMPLATE` copies tables, constraints and triggers. Tests never delete rows; each file starts with a new copy. The existing test "refuses TRUNCATE, also through the users table" still gets the message of the audit log.

**Production:** the triggers stop mistakes in code. They do not stop a database owner, so the note in `docs/progress.md` about a database role that does not own the tables applies here too.

## 3. Unused on purpose

- No `status`, `is_repeat`, `is_left_out` or `subject_count` column (§4).
- No table for the reasons on the waiting list. They are calculated.
- No "added by mistake" mark for teacher assignments. Assignments are kept forever with their dates, so a teacher keeps the books of every subject they taught. An assignment made by mistake looks like any other ended assignment. If the owner wants a difference, one nullable column is enough.

## 4. Status: stored facts and calculated values

| Stored | Calculated |
|--------|------------|
| `ended_on`, `end_kind`, `end_action_id` | Label and status of a membership |
| `result`, `result_at`, `result_action_id` | Active or completed enrollment |
| `mistake_action_id` | Repeat, earlier enrollments |
| `counted_study_year` and the rule that gave it | Left-out subjects, unfinished study year |
| Dates of years and semesters | Current year, ended semester, waiting list and its reasons |

```typescript
export type MembershipStatus = 'MISTAKE' | 'PASSED' | 'STAYED' | 'LEFT' | 'CURRENT'
export function membershipStatus(m: Pick<MembershipState, 'mistakeActionId' | 'result' | 'endedOn'>): MembershipStatus {
  if (m.mistakeActionId) return 'MISTAKE'
  if (m.result) return m.result
  return m.endedOn ? 'LEFT' : 'CURRENT'
}
export const isOpen = (m: MembershipState) => membershipStatus(m) === 'CURRENT'

export const semesterEnded = (o: OfferingState, today: Day) => today > o.year.semesterEnd[o.semester]

export type EnrollmentStatus = 'ENDED' | 'COMPLETED' | 'ACTIVE'
export function enrollmentStatus(s: StudentState, e: EnrollmentState, today: Day): EnrollmentStatus {
  if (e.endedOn) return 'ENDED'
  const membership = s.memberships.find((m) => m.id === e.membershipId)!
  // When a membership ends early, everything that was not completed by then ends with it
  return membership.result || membership.endedOn || semesterEnded(e.offering, today) ? 'COMPLETED' : 'ACTIVE'
}

/** 11.6 and 13.7: the enrollments that end with this membership when it ends on `day`, which may be in the past */
export const endingWith = (s: StudentState, membershipId: string, day: Day): EnrollmentState[] =>
  s.enrollments.filter((e) => e.membershipId === membershipId && !e.endedOn
    && e.offering.year.semesterEnd[e.offering.semester] > day)

export const openMain = (s: StudentState) => s.memberships.find((m) => m.kind === 'MAIN' && isOpen(m))
export const latestMain = (s: StudentState): MembershipState | undefined =>
  s.memberships.filter((m) => m.kind === 'MAIN' && !m.mistakeActionId)
    .sort((a, b) => b.openedAt.getTime() - a.openedAt.getTime())[0]
```

Notes:

- **"Counts for the limit of 3" is simply `ended_on IS NULL`** (9.1), because active and completed both count.
- **Two questions, two functions.** `endingWith(…, day)` decides once, when a membership ends: what ends with it on the chosen day, and what stays completed (11.6, 13.7). `enrollmentStatus(…, today)` shows the status later. It never decides again, because the first answer is stored in `ended_on`.
- **The last day of the semester:** a student who leaves on it has completed the semester (`semesterEnd <= day`). While the student stays, the semester is still running on that day (`today > semesterEnd`). Both follow the requirements: "ended on or before" in 11.6, and full days in 2.5.
- **An ended membership has no active enrollment.** What it still has without `ended_on` was completed on the chosen day. So it is completed at once, also on the last day itself, and it stays completed if admin later moves the end of the semester or the whole class to another year.
- **A date change moves no data** (2.11). If admin moves the end of a semester to a later day, the completed enrollments of open memberships are active again. That is correct: the semester is running again.
- **A page that searches for active enrollments** needs all four conditions: enrollment without `ended_on`, membership without `ended_on`, membership without `result`, and the end of the semester today or later.
- **A result with a leaving** (14.8): both facts stay. The label comes from the result, and access follows the leaving (§9).
- **Withdrawing a result** clears the three result columns, and the old status is back by itself (14.12).
- **Latest main membership:** the highest `opened_at`. It is set when a membership is created or opened again, not when dates or results are corrected. So a chosen earlier start date, or an old result corrected a year later, does not change which class is the latest.
- **Label per class for the student** (17.2): an open membership first, then the highest `opened_at`.

**Recording a leaving late.** Semester 1 ends on January 15. Admin records on February 10. All rows were run as tests:

| Chosen day | Semester 1 | Semester 2 |
|------------|------------|------------|
| December 1, January 14 | ends on the chosen day: no repeat later, does not count for the limit of 3 | ends |
| January 15, January 20, February 10 | stays completed | ends |

- An enrollment that started after the chosen day ends on its own start day.
- "تراجع" on February 11 gives back exactly what was there: semester 1 completed, semester 2 active.
- A result (14.8) or the mark "أُضيف بالخطأ" with its undo changes nothing in this table.
- A student who left on December 1 and is then added to another class from December 5 gets no false W1 for semester 1, because only the subjects of the new class count.

## 5. Warnings

### 5.1 The reusable piece

```typescript
import { createHash } from 'node:crypto'

type None = Record<string, never>

/** The parameters are exactly the numbers and names that the text shows. A later spec adds its codes here. */
export type WarningParams = {
  W1: { count: number; semester: string; subjects: string[] }
  W2: { count: number }
  W3: None
  W4: { subject: string }
  W5: { count: number }
  W6: None
  W7: { count: number }
  W8: { subject: string }
  W9: None
  W10: { class: string }
  W11: None
  W12: None
  W13: None
  W14: { label: 'PASSED' | 'STAYED' }
  W15: { studyYear: number }
  W16: None
  W17: { class: string }
  W18: { studyYear: number }
  W55: { class: string; from: Day; to: Day } // W19 to W54 belong to later specs
}
export type WarningCode = keyof WarningParams
export type Warning = { [C in WarningCode]: { code: C; params: WarningParams[C] } }[WarningCode]

/** An automatic change goes on in these cases, and stops for every other code (1.11). Spec 5 adds W24 */
const AUTOMATIC_GOES_ON: WarningCode[] = ['W13']

export type WarningGroup = {
  /** Null: about the whole action, not one student */
  student: { id: string; name: string } | null
  warnings: Warning[]
  /** Sent back unchanged when admin confirms */
  fingerprint: string
}

export function groupWarnings(student: WarningGroup['student'], warnings: Warning[]): WarningGroup[] {
  if (warnings.length === 0) return []
  const lines = warnings.map((w) => JSON.stringify([w.code, Object.entries(w.params).sort()])).sort()
  const text = JSON.stringify([student?.id ?? null, lines])
  return [{ student, warnings, fingerprint: createHash('sha256').update(text).digest('hex') }]
}

/** Null: go on. Otherwise the action stops and saves nothing. */
export function unconfirmed(
  groups: WarningGroup[], confirmed: string[], automatic: boolean
): WarningGroup[] | null {
  if (groups.length === 0) return null // Also when admin confirmed warnings that are gone now
  if (automatic) {
    const stops = groups.filter((g) => g.warnings.some((w) => !AUTOMATIC_GOES_ON.includes(w.code)))
    return stops.length > 0 ? stops : null
  }
  const now = groups.map((g) => g.fingerprint).sort()
  const seen = [...new Set(confirmed)].sort()
  return now.length === seen.length && now.every((f, i) => f === seen[i]) ? null : groups
}
```

### 5.2 How it works

1. The client sends the input with `confirmed: []`.
2. The operation calculates all warnings inside the transaction. If there are any, it saves nothing and returns `{ success: false, warnings: WarningGroup[] }`.
3. The dialog shows the groups: first the general one, then one per student with the name (1.5, 1.6).
4. "متابعة" sends the same input again with the fingerprints of the groups that are still shown.
5. The operation starts from the beginning: new transaction, new lock, new state, new warnings. It saves only if both sets of fingerprints are equal. Otherwise the client gets the new groups (1.8).
6. "رجوع" closes the dialog. Nothing was sent, and the form keeps its values (1.4).

**Several students:** each student has an own group and fingerprint. When admin takes a student out, the client removes the ID from the input and the group from the list. The other fingerprints stay valid. A student who has a new warning since then changes the set, so the dialog opens again.

**Refused is not a warning:** errors for data protection return `{ success: false, error }`. The dialog shows them without "متابعة" (1.10). When several students are added, refused students come back in `data.refused`, and the others are saved (7.12).

**Audit:** the entry stores `warnings: [{ code, params }]` as the server calculated them, never what the client sent (1.9).

**Why no signature:** a signature would prove that the server once showed this list. It would protect nothing: only an admin passes the role check, and an admin may confirm every warning. The one risk is a stale number, and step 5 covers it.

**Automatic changes:** the actor is `'automatic'`. `confirmed` is not read. Every code outside `AUTOMATIC_GOES_ON` stops the change, and the caller gets the groups as the reasons (1.11, 21.11). A new code stops automatic changes by default, which is the safe side.

### 5.3 Adding a warning in a later spec

1. Add the code and its parameters to `WarningParams`.
2. Add its text to `messages.warning`. Without it, `warningText()` does not compile.
3. If automatic changes should ignore it, add it to `AUTOMATIC_GOES_ON`.
4. For the list of §5.5, add its short name to `messages.continuedWarnings.code` and its fields to `lib/continued-warnings/stored-warnings.ts`. Without them, neither compiles.

### 5.4 Two classes on the same days (W55)

`overlapWarnings(m, others)` in `rules.ts` compares a main membership, as it will be after the action, with the other main memberships of the student. One warning for each period in another class.

- **Days of a membership:** from its start to its last day, as in the attendance list: with a transfer the last day is the day before `ended_on`, with leaving and removal it is `ended_on`. Joining on the day `ended_on` is no overlap.
- **Only inside the academic year of the class.** Without an end the membership lasts until the last day of semester 2, also with a year result, because a result ends no enrollment and the student stays on the attendance lists. So two classes of different academic years never overlap, for example when admin places a student before semester 2 has ended or records a result late.
- **Not compared:** mistakes, subject-only memberships, and another membership in the same class, where the student is on the list only once.
- **Places:** `planMain()` for adding, transfer and placement; `reopenWarnings()` for the undo and the withdrawn result. There the membership that closes today counts until yesterday. So the undo of a transfer after some days shows W55 for these days.
- An automatic change stops for it (1.11).

**Room for W24 of spec 5:** each operation that creates, reopens or moves an enrollment, or creates an assignment, collects its warnings in one place, directly before `groupWarnings()`, where `c.tx` and the affected student or teacher and offerings are known. Spec 5 adds one call there. Nothing is built for it now. The places are `addStudents`, `transferStudent`, `placeStudent(s)`, `enrollInSubject`, `replaceSubject`, `addClassSubject`, `undoMembership`, `undoEnrollment`, `withdrawYearResult` and `assignTeacher`. `updateClass` is not one of them: it gives no student another offering.

### 5.5 The list of the continued warnings (1.13 to 1.17)

`/admin/continued-warnings`, a card on the main page of admin. It only reads.

- **The only reader of the audit log.** `src/lib/db/queries/continued-warnings.ts` is the one file of the site that reads `audit_logs`. The condition is in the query: entries with a warning, of a user with the role admin, without `automatic`. It returns only the time, the name of the admin, the action, the warnings and six IDs for the link. The rest of `details` and the IP address never leave the database.
- **Where the warnings stand.** In `details.warnings`, and for a class that moves to another year also in `details.students[].warnings`. An empty list is not a warning.
- **One confirmation, one row.** An action on many students writes one entry for each of them, all with the time of the transaction. The query groups them by time, user, action and offering. A link is only made to an ID that all of them share, in this order: exam, lecture, student, offering, class, academic year, account. After W57 or W58 of `foundation-auth` it leads to the page of the account; the row itself has no name and no number. A class or year that was deleted later (§7.10) gives the page "not found".
- **Texts.** `lib/continued-warnings` reads each stored warning with Zod, by its code, and keeps only the fields of `WarningParams`. Then `warningText()` and `WarningLine` show it like the dialog. An entry never changes, so an unknown code or action gets a general text instead of an error. A new code or a new `AuditAction` does not compile without a name.
- **Filter.** The days, as days of Hebron, and the code. Wrong values count as not given. There is no filter by user, action or text.
- **Speed.** With 500,000 entries, 1 in 100 with a warning: about 1 second without days on a busy computer, 0.1 to 0.2 seconds for a month (index on `created_at`). So it needs no new index.

## 6. Concurrency

### 6.1 The rules

1. Every change of this spec goes through `runChange()`.
2. **Lock order:** (1) the advisory lock `academic-structure`, (2) the queue and the row of the acting user (`FOR SHARE`), (3) everything else. A change of a later spec that does not touch this structure can name another lock, or null for none, in the third parameter of `runChange()`. Saving attendance (spec 5) locks only its lecture. Everything else stays the same. Every change of this spec uses the default. The table "One order of all locks" below has the locks of all specs.
3. No code that holds a user row or a lock of `foundation-auth` may call `runChange()`. A later spec that needs its own locks takes them after (2). Spec 8 takes the subject rows of the student `FOR SHARE` after the lock `academic-structure`. No operation of spec 6 or 8 may ask for the lock `academic-structure` while it holds a subject row.
4. Isolation level: `READ COMMITTED`, set explicitly.
5. No side effects inside `work`, because it can run again. What must happen after the change goes into `afterCommit`. `runChange` makes this list new for every try, and runs it after `$transaction` has returned, before the answer. It catches and logs an error of each function by itself, outside the handling of deadlocks. Otherwise a deadlock in there would run the saved change a second time.
6. **The time** (added 2026-12-28). `c.now` is read after the wait for the locks of `runChange()`. An operation that waits for another lock after that calls `readClock(c)` directly behind it: `lockBank()` and `lockExam()` do so, and so do the saving of attendance and of recitations. Then the saved times have the order of the changes; before, a change that had waited saved the time from before the wait. What a change decides only until a certain moment, for example with results that are still hidden, it says with `commitBefore(c, moment)` (§6.2, "Too late").

**One order of all locks.** Every transaction of the project takes its locks in this order and leaves out what it does not need. A new lock gets its place here first.

| Place | Lock | Taken by |
|-------|------|----------|
| 1 | One advisory lock of the operation: `academic-structure`, `practice:<student>`, the login keys (phone + ID, phone, ID, IP, in this order) or `create-admin` | `runChange()`, `beginAttempt()`, `failAttempt()`, `lockAttempt()`, `lockAdminCreation()` |
| 2 | The queues `user:<id>`, sorted by ID. Shared by `lockActor()`, exclusive by `lockAccounts()` and `lockLoginUser()` | Every change, every change of an account, every login |
| 3 | The rows of these users, sorted by ID | The same functions, directly after place 2 |
| 4 | The rows of the subjects (their banks), sorted by ID | `lockBank()`, `lockSubjects()`. `FOR UPDATE`, with `academic-structure` from place 1: the deletion of an empty subject. Only shared, with `academic-structure` from place 1: `lockSubjectsOf()` for an automatic year result |
| 5 | The queue `exam:<id>`, then the row of the exam. Only one exam in a transaction | `lockExam()`, `shareExam()` |
| 6 | The attempts of one student, sorted by ID. Or the rows of another area, which no transaction mixes: lectures, required hizb, semester recitation, upload of a book, reports of a question, the one class or academic year that is deleted (`FOR UPDATE`, with `academic-structure` from place 1) | The operations of each spec |

Three rules keep it free of circles: nobody takes a lock of place 1, 2 or 3 after place 4. Several locks of one place are taken in the order of the table or sorted by ID. A foreign key to a user (`FOR KEY SHARE`) waits only for a change of the ID number, and that transaction waits for nothing after it has changed the row.

**The queue of a user:** PostgreSQL lets a new `FOR SHARE` pass a stronger lock that waits for the same row. So requests of one user that overlap could stop the deactivation, a new ID number and the login of this user for as long as they came, and `lock_timeout` did not end it. The queue has a fixed order of arrival: the change waits only for the requests that are already running. A deactivation takes the queues of all active admins, as it takes their rows.

```typescript
import { Prisma } from '@/generated/prisma/client'
import type { Role } from '@/generated/prisma/enums'
import { db } from '@/lib/db'
import { waitForKeys } from '@/lib/db/queries/rate-limits'
import type { MessageKey } from '@/lib/i18n'
import { hebronDay, type Day } from './calendar'
import type { WarningGroup } from './warnings'

/** What stopped an action for some of its records, for example lectures (spec 5) */
export type RefusedRecord = { id: string; error: MessageKey }

export type Outcome<T> =
  | { success: true; data: T }
  | {
      success: false; error: MessageKey; field?: string; params?: Record<string, string>
      refused?: RefusedRecord[]
    }
  | { success: false; warnings: WarningGroup[] }

/** `fromSession`: the change comes from a request, so this user must still have a session when it is saved */
export type Actor = { id: string; role: Role; fromSession?: true } | 'automatic'
export type ChangeContext = { actor: Actor; ipAddress: string | null; clock: () => Date }
/** From authorizeChange(): always a user, never an automatic change */
export type UserContext = ChangeContext & { actor: { id: string; role: Role; fromSession: true } }

export type Change = {
  tx: Prisma.TransactionClient
  now: Date
  today: Day
  /** Null for an automatic change */
  actorId: string | null
  automatic: boolean
  ipAddress: string | null
  /** Runs after the commit, one after the other. An error in here changes neither the answer nor what was saved (grades 10.12) */
  afterCommit: (() => Promise<void>)[]
  /** What the change decided is wrong from this moment on, so it must be saved before. commitBefore() sets it */
  validUntil: Date | null
}

export const fail = (error: MessageKey, field?: string) => ({ success: false as const, error, field })

class Rollback extends Error {
  // Not `constructor(readonly outcome)`: Node.js runs the scripts, such as the seed, without that syntax
  readonly outcome: Outcome<never>
  constructor(outcome: Outcome<never>) { super('rollback'); this.outcome = outcome }
}

/** The work took too long: from this moment on, the same change has another answer */
class TooLate extends Error {}

type AdapterCause = { kind?: string; originalCode?: string }

/** A raw query, such as the lock itself, gives P2010 with the cause inside. Other queries give P2034 */
function findCause(error: unknown): 'deadlock' | 'late' | 'busy' | 'duplicate' | null {
  if (error instanceof TooLate) return 'late'
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null
  const { cause } = (error.meta?.driverAdapterError ?? {}) as { cause?: AdapterCause }
  if (error.code === 'P2034' || cause?.kind === 'TransactionWriteConflict') return 'deadlock'
  if (cause?.originalCode === '55P03') return 'busy' // Waited longer than lock_timeout
  // Other changes that wait used up all connections. Or several waits together passed the limit of a transaction, which Prisma
  // has then rolled back: a commit that was sent never gives this error
  if (error.code === 'P2028' && /Unable to start a transaction|expired transaction/.test(error.message)) return 'busy'
  return error.code === 'P2002' ? 'duplicate' : null
}

const TRIES = 3

/** Every change of this spec runs in here, one at a time. */
export async function runChange<T>(
  ctx: ChangeContext, work: (change: Change) => Promise<Outcome<T>>, lock: string | null = 'academic-structure'
): Promise<Outcome<T>> {
  for (let attempt = 1; ; attempt++) {
    const afterCommit: Change['afterCommit'] = []
    let saved: Outcome<T>
    try {
      saved = await db.$transaction(async (tx) => {
        if (lock !== null) await waitForKeys(tx, [lock])
        const { actor } = ctx
        if (actor !== 'automatic') {
          // Also the first row lock, before any foreign key locks a user row
          const rows = await tx.$queryRaw<unknown[]>`
            SELECT 1 FROM users WHERE id = ${actor.id}::uuid AND role = ${actor.role}::"Role"
              AND deactivated_at IS NULL FOR SHARE`
          if (rows.length === 0) throw new Rollback(fail('auth.actionForbidden'))
          if (actor.fromSession && !(await hasSession(tx, actor.id))) throw new Rollback(fail('auth.sessionExpired'))
        }
        const now = ctx.clock() // After the wait, so the order of changes and of times is the same
        const change: Change = {
          tx, now, today: hebronDay(now), ipAddress: ctx.ipAddress, validUntil: null,
          actorId: actor === 'automatic' ? null : actor.id, automatic: actor === 'automatic', afterCommit,
        }
        const outcome = await work(change)
        if (!outcome.success) throw new Rollback(outcome)
        if (change.validUntil !== null && ctx.clock() >= change.validUntil) throw new TooLate('The change must run again')
        return outcome
      }, { isolationLevel: 'ReadCommitted' })
    } catch (error) {
      if (error instanceof Rollback) return error.outcome
      const cause = findCause(error)
      // Everything was rolled back
      if ((cause === 'deadlock' || cause === 'late' || cause === 'duplicate') && attempt < TRIES) continue
      if (cause === 'duplicate') return fail('academics.staleData') // A unique index caught it
      if (cause === 'busy' || cause === 'late') return fail('auth.busy')
      throw error
    }
    await runAfterCommit(afterCommit) // Never a second try of the change
    return saved
  }
}
```

`runAfterCommit(list)` in `src/lib/db/after-commit.ts` runs the functions one after the other, and logs an error of each one with `logUnexpectedError()`.

`waitForKeys` is the function that the login limits use already. Their keys start with `phone-id:`, `phone:`, `id:` or `ip:`, so they never meet this one. `error` is a `MessageKey`, so an error without a text does not compile, and pages pass it to `getMessage()`.

### 6.2 Why this is enough

| Case | With the lock |
|------|---------------|
| Limit of 3, parallel requests (9.4) | The second request counts after the first one was saved. A confirmation for "4" does not fit "5" |
| Two main memberships (20.11) | The second request sees the first membership and returns W10 |
| Transfer, placement, undo | Each one sees a finished state and is saved completely or not at all |
| Class subject removed while a student is added | Either the student is enrolled first and the removal ends it, or the subject is gone and the answer is `staleData` |
| Shared offerings, year change of a class | "Serves another class" cannot change between check and save |

**With `foundation-auth`:** deactivating an account locks all admin rows and then the selected user. An operation of this spec needs share locks on users for its foreign keys. Without rule 2 both could wait for each other: the test produced a deadlock in 5 of 5 rounds. With rule 2 there were none in 60 mixed rounds, measured with PostgreSQL's own counter. The `FOR SHARE` also means that an admin or teacher who was just deactivated changes nothing. The real `deactivateAccount` locks the rows with `FOR NO KEY UPDATE`, which does not block foreign keys, so the deadlock above needs a stronger lock such as `FOR UPDATE`. Rule 2 covers both, and the tests run 60 rounds with each.

**Why `READ COMMITTED`:** with `REPEATABLE READ`, PostgreSQL takes the snapshot before the wait for the lock. The waiting transaction would then not see what the one before it saved. The test shows it: the third transaction saw 0 earlier rows instead of 2.

**Repeating:** three causes roll everything back and let `runChange` try again, up to 3 times. So `work` changes nothing outside its transaction.

- **A deadlock.** It should never happen; the retry is for mistakes in later specs. A deadlock in a raw query arrives as `P2010`, not `P2034`, so both are checked. After the third one the error is unexpected.
- **Too late** (`commitBefore()`). A change of an exam decides with the results still hidden. When they come out before it is saved, that decision is wrong, so the work runs again with the new time and then asks for the right warnings. After the third time the answer is `auth.busy`.
- **A duplicate.** When a unique index refuses a change, another one saved the same row a moment earlier. The next try sees this row and gives its normal answer, so a request that is sent twice at the same moment is right both times. After the third time the answer is `staleData`.

**Waiting:** `lock_timeout` is 5 seconds in the shared database client. After that admin sees `auth.busy`, "الموقع مشغول الآن. حاول مرة أخرى بعد لحظات". The same happens when waiting changes used up all connections and no new transaction can start for 5 seconds. And when several shorter waits together pass the 10 seconds of a transaction: Prisma has then rolled everything back.

**Reading pages** takes no lock. A page can be old by the time admin clicks, and the operation checks again.

**When to change this:** only if changes of this spec really wait for each other. Then lock per student, in ID order. The operations stay the same.

### 6.3 The same request twice (20.9)

Most operations are safe by themselves: the second request finds the student in the class, the name taken, or the membership ended. Saving the same result again changes nothing and writes no audit entry. The exception is the recitation, where two equal entries are allowed (16.7). There, the page creates the `id` of the entry. The second insert finds this `id` and returns success without saving, if student, result and date are the same.

## 7. Operations

### 7.1 Signatures

`Outcome<T>` extends the `Result<T>` of `structure.md` with the warnings. The comments name the possible warnings. These are declarations, type-checked against the real types; §14 says which operations were run.

```typescript
import type { MessageKey } from '@/lib/i18n'
import type { ChangeContext, Outcome } from './change'
import type { Day } from './calendar'

type Semester = 'FIRST' | 'SECOND'
type StudyYear = 1 | 2 | 3 | 4
type Confirmed = { confirmed: string[] } // Fingerprints of the warnings that admin saw; [] on the first try
type Op<I, T = null> = (ctx: ChangeContext, input: I) => Promise<Outcome<T>>
type Refused = { studentId: string; name: string; error: MessageKey }
type YearDates = {
  startDate: Day; endDate: Day; semester1Start: Day; semester1End: Day; semester2Start: Day; semester2End: Day
}
type NewClassSubject = { semester: Semester; subjectId: string; offeringId: string | null } // null: new offering
type Single = { classId: string; offeringId: string; countedStudyYear?: StudyYear }

type ClassValues = { name: string; academicYearId: string; studyYear: StudyYear }

// Requirement 2
export const createAcademicYear: Op<YearDates, { id: string }>
// `shown`: what the page showed. Without it, a change of another admin could be undone by an old page (20.13)
export const updateAcademicYear: Op<YearDates & { id: string; shown?: YearDates } & Confirmed> // W7
// Requirement 3
export const createSubject: Op<{ name: string }, { id: string }>
export const updateSubject: Op<{ id: string; name?: string; stopped?: boolean; shown?: { name: string; stopped: boolean } }>
// Requirements 4 and 5
export const createClass: Op<
  { name: string; academicYearId: string; studyYear: StudyYear; subjects: NewClassSubject[] } & Confirmed, // W2 W3 W4
  { id: string }>
export const updateClass: Op<
  { id: string; shown?: ClassValues } & ClassValues & Confirmed> // W6, W1 W8 per student
export const setNextClass: Op<{ id: string; nextClassId: string | null; shown?: string | null }>
export const addClassSubject: Op<
  { classId: string; studentIds: string[] } & NewClassSubject & Confirmed, { refused: Refused[] }> // W2 W3 W4, W1 W8 W9
export const removeClassSubject: Op<{ classSubjectId: string } & Confirmed> // W4 W5
// Requirement 6
export const assignTeacher: Op<{ offeringId: string; teacherId: string; startedOn: Day } & Confirmed, { id: string }> // W9
export const endAssignment: Op<{ assignmentId: string }>
// Requirements 7, 13 and 15: one planner, planMain()
export const addStudents: Op<
  { classId: string; studentIds: string[]; offeringIds: string[]; startedOn: Day } & Confirmed, // W1 W4 W8 to W12
  { added: string[]; refused: Refused[] }>
export const transferStudent: Op<
  { membershipId: string; classId: string; offeringIds: string[]; date: Day } & Confirmed, // W1 W4 W8 W9 W11 W12
  { membershipId: string }>
export const placeStudent: Op<
  { membershipId: string; classId: string; offeringIds: string[]; singles: Single[] } & Confirmed, // and W10 W15 W18
  { membershipId: string }>
export const placeStudents: Op<{ membershipIds: string[]; classId: string } & Confirmed, { refused: Refused[] }>
// Requirements 8 to 10
export const enrollInSubject: Op<{ studentId: string } & Single & Confirmed, { enrollmentId: string }> // W1 W4 W8 W9 W18
export const replaceSubject: Op<
  { enrollmentId: string; reason: string } & Single & Confirmed, { enrollmentId: string }>
export const changeCountedYear: Op<{ enrollmentId: string; countedStudyYear: StudyYear } & Confirmed> // W18
// Requirements 11 and 12
type Ending = { kind: 'LEFT' | 'REMOVED'; reason: string; endedOn: Day }
export const endMembership: Op<{ membershipId: string } & Ending>
export const endEnrollment: Op<{ enrollmentId: string } & Ending & Confirmed> // W4
// `undoes`: the mark or ending that the page showed. The Server Action needs it
export const undoMembership: Op<{ membershipId: string; undoes?: string } & Confirmed, { gone: string[] }> // W1 W8 to W11
export const undoEnrollment: Op<{ enrollmentId: string } & Confirmed> // W1 W8 W9
export const markAddedByMistake: Op<{ membershipId: string } & Confirmed> // W16
// Requirement 14
export const recordYearResult: Op<{ memberships: { id: string; shown?: YearResult | null }[]; result: YearResult } & Confirmed> // W13 W14 W17
export const withdrawYearResult: Op<{ membershipId: string; shown?: YearResult } & Confirmed> // W9 W10 W11
// Requirement 16
type Recitation = { result: 'PASSED' | 'NOT_PASSED'; recitedOn: Day }
export const recordRecitation: Op<{ id: string; studentId: string } & Recitation> // id from the form (20.9)
export const changeRecitation: Op<{ id: string; shown?: Recitation } & Recitation> // shown: what the page showed (20.13)
export const cancelRecitation: Op<{ id: string }>
```

**Common to all:** unknown IDs, or a state in which the action is no longer possible, return `academics.staleData` (20.10). Names are trimmed and inner spaces are reduced to one before checking (3.3). If nothing changes, nothing is saved.

### 7.2 Years and subjects

| Operation | Checks and steps |
|-----------|------------------|
| `createAcademicYear` | `endBeforeStart` for each of the three periods, `semesterOutsideYear`, `semestersOverlap`, `yearsOverlap`. The name "2026-2027" comes from the two dates and is not stored |
| `updateAcademicYear` | Same checks. W7 with the number of different students who have an enrollment with `ended_on IS NULL` in a changed semester. A change of the year's own start or end affects both semesters. Changes no other table |
| `createSubject`, `updateSubject` | `subjectNameRequired`, `subjectNameTaken`. Stopping sets `stopped_at`, which only hides the subject from the list for picking |

The form for a new year fills in September 1 to June 30 with `newYearDates(existing, today)`. If a year exists, it starts after the latest one; otherwise it is the year that contains today or starts next. The end of semester 1 and the start of semester 2 stay empty. `yearName(year)` gives the name.

### 7.3 Classes, class subjects, offerings

**`createClass`**: `classNameRequired`, `classNameTaken`. For each subject: the same checks as `addClassSubject`, without students. W2, W3 and W4 are shown together: W2 once per semester, W3 once per subject, W4 once per class subject. An error of a subject has the field `subjects.0`, `subjects.1` and so on. The class and all its subjects are saved together, with one audit entry. There is no limit on the number of classes or on the time of creation, and study year 1 is possible in every academic year (2.12, 4.2, 4.3).

**`addClassSubject`**

1. The subject must be available, also when an existing offering is chosen, because a stopped subject is not in the list for picking (3.5): `staleData`. An existing offering must fit in academic year, semester and subject: `offeringDoesNotFit`.
2. The class already has the subject in this semester: `subjectAlreadyInClass`. In the other semester: W3. More than 3: W2. Semester ended: W4.
3. For each selected student with an open main membership: enroll through that membership, with the counted year of §8. W1, W8 and W9 per student. A student who is already in the offering is refused with `alreadyInOffering`, and the others are saved. If a selected student has no open main membership in this class any more, the whole request is `staleData`.
4. The page selects by default all students with fewer than 3 subjects in this semester.
5. `created_at` of the new row is set to `c.now`, also in `createClass`. §8.1 compares it with `result_at`.

**`removeClassSubject`**

1. Active enrollments through this class today, from main and subject-only memberships: W5 with the number of students. Semester ended and the class has completed enrollments in it: W4. An enrollment that ended early gives no warning.
2. Set `removed_at` to `c.now`. End the active enrollments with the kind `SUBJECT_REMOVED`, one `student_actions` row per student with the same time. `endEnrollments` and `endMemberships` in `academic-changes.ts` need one query each for any number of students.
3. End subject-only memberships that are now empty (8.10).
4. The offering, its teachers and the enrollments through other classes stay (5.15, 5.16).

**`updateClass`** with a new study year or academic year

1. W6 if the class has, or ever had, a subject or student. `classNameTaken` in the new year. The form sends all fields; a field that did not change is not in the audit entry.
2. New study year: `UPDATE enrollments SET counted_study_year` where `counted_year_source = 'CLASS'` and the membership belongs to this class (4.9). Repeats, left-out subjects and choices of admin stay.
3. New academic year: every offering that the class has now must be used only by this class. "Used" means an open link to another class, or an enrollment that counts through another class. Otherwise `sharedOfferings`.
4. Move these offerings: `UPDATE offerings SET academic_year_id`. Offerings that were removed from the class earlier move too if no other class uses them, and stay otherwise. Enrollments and assignments follow, because they point to the offering.
5. The enrollments are now in another semester, so W1 and W8 are checked for each student with a counting enrollment in a moved offering (9.3).

**`setNextClass`**: the next class must be of the next study year and a later academic year. Otherwise `staleData`, because the page offers only classes that fit. If one of the classes changes later, an unfitting next class counts as not set: `fitsAsNextClass(class, next)`. `shown` is the next class that the page showed, null for none or for one that does not fit any more. Another one now: `staleData` (20.13). Without this, an old page would bring an old next class back, and spec 8 would place the passed students there. Audit: `class_updated`.

### 7.4 Teacher assignments

`assignTeacher`: `notTeacher`, `teacherAlreadyAssigned`, `startDateInvalid` from `startDayAllowed` with the year of the offering (6.13), W9. `endAssignment` sets `ended_on` to today; the row stays forever. Both refuse an automatic change, because an assignment always has an admin as its author. Access looks only at `ended_on IS NULL`, never at the start date, so it ends with the next request (6.8). Deactivation changes no assignment (6.10, 6.12). The notes "لا يوجد معلم" and "لا يوجد معلم نشط" are calculated on the page.

### 7.5 The planner: `planMain(student, targetClass, offeringIds, today, { date, singles })`

A pure function. It returns an error, or a plan: which membership closes, and which enrollments move, end and start. The pages show the plan before the dialog (13.8, 15.7), and the operation calculates it again before saving.

1. Not a student: `notStudent`. Open main membership in the target class: `alreadyInClass`.
2. An open main membership in another class will close as a transfer. `date` before its start: `transferDateInvalid`.
3. For each enrollment of the closing membership that was not completed on `date`, from `endingWith(student, closes.id, date)`:

   | The target class has | Then |
   |----------------------|------|
   | the same offering | **moves**: same row, new `membership_id`, plus a row in `enrollment_moves` (13.3) |
   | the same subject and semester in another offering | **ends** as نقل, and a new one **starts** there with `transferred_from_id` (13.4) |
   | neither | **ends** as نقل (13.5) |

   Everything else stays with the old class as completed (13.7).
4. For each selected offering of the target class where the student has no counting enrollment yet: a new one starts (13.6, 7.14).
5. For each single subject: a new enrollment through a subject-only membership of its own class (§7.7).
6. Counted study year: §8, calculated on `later`, the student as they are after the old class has ended. A moved enrollment with the source `CLASS` takes the study year of the new class. A linked one (13.4) keeps a year from another source.
7. Warnings from the enrollments before and after: W1, W8, and W9, W11, W12, W18, W55.

`later` must show what this plan ends and moves. Otherwise a subject that ended early on December 1 would look completed in February, and the same subject in semester 2 of the new class would become a repeat:

```typescript
  // 13.3: a moved enrollment that took its year from the class takes it from the new one
  const movedYear = (e: EnrollmentState) => (e.countedYearSource === 'CLASS' ? target.studyYear : e.countedStudyYear)
  // The student after the old class has ended: its subjects are not left out any more, and what ended is no repeat.
  // The new membership is without its subjects, because this plan still decides which of them the student takes
  const later: StudentState = closes ? {
    ...student,
    memberships: [
      ...student.memberships.map((m) => (m === closes ? { ...m, endedOn: date } : m)),
      { ...closes, id: 'new', class: { ...target, links: [] } },
    ],
    enrollments: student.enrollments.map((e) =>
      ends.includes(e) ? { ...e, endedOn: date }
        : moves.includes(e) ? { ...e, membershipId: 'new', countedStudyYear: movedYear(e) } : e),
  } : student
```

**A transfer that is recorded late** (transfer date December 1, recorded on February 10):

- Semester 1 belongs to the new class. A shared offering moves. A subject with a twin ends in the old class on December 1, and its linked new enrollment is completed at once. A subject that the new class does not have ends.
- W4 is shown for each new enrollment in semester 1, because that semester has ended today. W4 and the default selection of 7.2 and 13.6 always look at today, not at the chosen date.
- W1 counts only what is left after the plan, so 3 old and 3 new subjects are 3, not 6.
- With January 15 or a later transfer date, semester 1 stays with the old class, and only semester 2 is decided.
- Adding a student with W10 uses the same steps with the start date.

**Saving a plan**, in this order because of the unique indexes: action rows, end the old membership and enrollments, create memberships, create enrollments, move enrollments, audit. New rows are written with `createMany`, so 100 students need the same number of queries as one.

| Operation | Around the planner |
|-----------|--------------------|
| `addStudents` | `startDateInvalid`. Refused students are listed, the others are saved. W10 if a main membership closes, W4 once for each ended subject in which at least one student gets a new enrollment, also a linked one (13.4). If all are refused, the first error is returned |
| `transferStudent` | `membershipId` must be the open main membership, otherwise `staleData`. `transferDateInvalid`. No W10, because the transfer is the wish of admin |
| `placeStudent` | `membershipId` must be the latest main membership with a result, not ناجح in year 4. W15 if the class is not of the expected study year in a later academic year. W10 if a main membership is open |
| `placeStudents` | All subjects of the class, no singles. A student who took one of them before is refused with `needsOwnPlacement` (15.12) |

Selected by default: subjects whose semester has not ended (7.2, 13.6). A student can start directly in any study year; nothing asks for earlier years, and years without a membership in the site are never shown as unfinished (7.4, 7.5).

### 7.6 Leaving, mistake and undo

**`endMembership`**: `reasonRequired`; `endDateInvalid` if in the future or before the start. Ends the enrollments of `endingWith(student, membership.id, endedOn)` with the same action and date (11.5, 11.6): what was completed on the chosen day stays, everything else ends, also if its semester has ended since then. An enrollment that started after the chosen date ends on its own start date. Other classes stay. The dialog lists the active enrollments through other classes (11.7).

**`markAddedByMistake`**: works for every membership without the mark. W16 from `hasAcademicRecords()`. Sets `mistake_action_id` and ends all its enrollments that have not ended yet, completed ones too, with the kind `MISTAKE`. An earlier leaving or result stays stored below the mark. After a transfer, the class of today loses the grades that came from this membership (grades 8.10), so the mark runs in the frame of the grades: W49 to W52, and a final grade that loses its activities is not released any more (grades 7.3).

**How an undo finds its records.** The undone action is `mistake_action_id`, or else `end_action_id`.

- Enrollments that it **ended**: `end_action_id = action` and `membership_id = this membership`.
- Enrollments that it **moved away**: rows of `enrollment_moves` with `action_id = action` and `from_membership_id = this membership`.

**`undoMembership`**, pure part `planUndo()`:

1. No action to undo, or not the one that the page showed (`undoes`): `staleData`. This is also the answer to the second of two equal requests. Without the ID, the second request would undo the leaving below a mark (20.9).
2. Decide whether the membership is open afterwards. It is not if it has a result, or if the mark is removed from a membership that had left before.
3. **Reopen** the ended enrollments. Their status follows from today, so semester 1 is completed again and semester 2 active. Exception (12.5): the subject was removed from the class at the same time as the enrollment ended, or later, and is not in the class now. Such a subject is returned in `gone`. "Later" compares the moments when admin recorded both, not the chosen end date: a subject that was completed, then removed from the class, and then ended by a late recording comes back as it was.
4. **Move back** the moved enrollments that still count, or that ended only because the newer class was marked "أُضيف بالخطأ". The exception of step 3 applies here too, with the moment of the move: a subject that was removed from the class after the transfer was recorded is in `gone`. One that was completed and removed before the transfer was recorded for an earlier date comes back.
5. If the membership will be open: another open main membership closes as a transfer (W10). The transfer date is today. First, every enrollment there that the undone action itself started ends, also a completed one: after a transfer that was recorded late, these can be subjects of a past semester, and they would count twice. Then the usual rule: what is not completed today moves to this class if this class has the offering, and ends otherwise. An open membership in the same class: `alreadyInClass`.
6. If the student would now count twice in one offering: `alreadyInOffering`, and nothing is saved (12.4).
7. Warnings: W1, W8, W9, W10, W11. For W11 the reopened membership does not count as an earlier one.
8. Save: end the other class first, then clear the end or the mark, reopen, move. When the undo of a transfer is undone, the enrollment in the old class ends too, also a completed one, and the reopened enrollment gets the action that ended it as its start action. So the transfer applies again: its grades move (grades 8.1), and the next undo finds both. An enrollment that stays open while its old one is open again loses the moved grades, for example when the new class has a result already. So the undo runs in the frame of the grades too: W49 to W52, and the release ends (grades 7.3). If it is open, set `opened_at`. Audit `class_student_restored` with the old values and, if a class closed, `class_student_transferred`.

Step 5 in code. `actionId` is the undone action, and `open` the other open membership:

```typescript
  const inOpen = open ? s.enrollments.filter((e) => e.membershipId === open.id && !e.endedOn && !moveBack.includes(e)) : []
  // What the undone transfer itself started goes away with it, also when its semester has ended
  const started = inOpen.filter((e) => e.startActionId === actionId || back.some((b) => b.transferredFromId === e.id))
  const active = open ? endingWith(s, open.id, today).filter((e) => inOpen.includes(e) && !started.includes(e)) : []
  const backIds = new Set(back.map((e) => e.offering.id))
  const closeMoves = active.filter((e) => inClass(e) && !backIds.has(e.offering.id)) // 13.3
  const closeEnds = [...started, ...active.filter((e) => !closeMoves.includes(e))]
```

So a leaving, a transfer or a mark that is undone directly gives back the same counting enrollments, whatever date was chosen. If other changes came in between, the undo keeps them where it can, and W1 and W8 show what is double.

**After the undo of a transfer** the student sees "غادر الصف" on the wrong class. The page offers "أُضيف بالخطأ" for that class directly after the undo. This is the normal action of 12.7, not a new rule.

A subject-only membership that would be empty does not come back, also not one with a result, because a withdrawn result would open it: none of its enrollments can be opened, and it has no completed one. The answer is the text of 12.5 as an error, `academics.note.subjectGone` with `params.subject`. Removing the mark from one that had left before still works, because nothing is opened.

**`undoEnrollment`**: the membership must not have ended early, otherwise `staleData`; the page offers the undo on the membership then. If the subject was removed from the class in the same action or after the end was recorded, the answer is the text of 12.5 as an error. A completed subject that was removed from the class before that can come back. W1, W8, W9.

### 7.7 Single subjects

**`enrollInSubject`**

1. `notStudent`. The offering must be an open subject of the chosen class: `classRequired`. Already counting in this offering: `alreadyInOffering`.
2. Membership: the open main membership in this class, else the open subject-only one, else a new subject-only one.
3. Counted year from §8. If there is no rule and no choice: `studyYearRequired`. A choice that differs from the rule: W18.
4. W1, W4, W8, W9. The page shows "درس الطالب هذه المادة من قبل" with class and year for a repeat (8.7).

**`endEnrollment`**: like `endMembership`, for one enrollment, with the end date rule of §2.2. The chosen enrollment always ends, whatever the date. W4 if its semester has ended today: this covers a late recording, and a subject that was added to a past semester by mistake. A completed subject of a class that the student already left ends on the day of leaving at the latest, whatever later day admin chose: a later day would give access to what was added since then (21.7). If a subject-only membership then has no enrollment without `ended_on`, it ends too, in the same action and on the same date (8.10).

**`replaceSubject`** (9.5): `endEnrollment` as إزالة with today, and `enrollInSubject`, in one transaction. W1 uses the final count, so replacing one of 3 subjects gives no warning.

**`changeCountedYear`** (10.6): the expected year is calculated without this enrollment. Different: W18 and source `ADMIN`. Equal: the source of the rule. Later repeats of the subject keep their own saved year; admin can change each of them.

### 7.8 Year result

**`recordYearResult`**, for one or several memberships

1. Not for a membership marked as a mistake. A subject-only membership needs no active and at least one completed enrollment (8.11). Otherwise `staleData`, for the whole action. An automatic change skips this condition: `grades` has checked under the same locks that every grade is final.
2. Same result as before: nothing to do for this membership. So the same request sent twice is saved once, and both answers are "saved".
3. `shown` is the result that the page showed for this membership, null for none. If it is not the current result, another admin changed it since: `staleData` for the whole action (20.13). The Server Action always sends it, the automatic call of spec 8 does not.
4. W13: first result of a main membership, and semester 2 has not ended. W14: first result of a membership that ended early. W17: the result changes and there is a later main membership, except for an automatic change of a subject-only membership (14.13).
5. Set `result`, `result_action_id` and, only the first time, `result_at` to `c.now`. Enrollments are not touched (§4).
6. One action and one audit entry per student. The page shows the left-out subjects before saving (14.10).
7. Two forms. `recordYearResult(ctx, input)` opens the change. `recordYearResultIn(c, input)` does the work inside a change that is open already; `result: null` withdraws, for one membership. `grades` uses the second one, because it must read the grades under the same lock. The same for `placeStudent` and `placeStudentIn`, and `placeStudentsIn` for several students, each with an own answer. No Server Action may use the second forms.
8. For admin, the warnings of `resultWarnings(c, memberships, result)` from `later-specs.ts` are added before `groupWarnings()`: W53 and W54 of spec 8. It gives one list for each membership, with one read of the grades for all.

**`withdrawYearResult`**: clears the result. If the membership is open again, steps 5 to 8 of the undo apply, without an undone action: another open main membership closes with W10 (14.14). If the student had left before the result, the membership is "left" again, and its completed enrollments stay completed. W9, W11 and W55 are checked too. No enrollment is opened, so W1 and W8 cannot happen. With the mark "أُضيف بالخطأ" on top: `staleData`, because admin undoes the mark first. `shown` as above; when the result is gone already, the second request has nothing to do and the answer is "saved".

For a subject-only membership in an automatic change, only the three result columns are cleared and W9 is not checked: no class and no place depends on it. If admin opened another subject-only membership in the same class since then, the unique index refuses it with `staleData`, and the student is on the list of `grades` 10.6.

### 7.9 Year 3 recitation

The result in use is the entry with the latest `recited_on`, then the latest `created_at`, without cancelled ones.

**`recordRecitation`**, admin and teacher. For a teacher, inside the transaction: `teachesStudent()` must be true, otherwise `auth.actionForbidden`, the same answer as for an unknown ID (16.6). This check comes first, so a teacher learns nothing about other students. Then `recitationResultRequired`, `recitationDateInvalid`, and for a teacher, if the result in use is اجتاز: `recitationAlreadyPassed`. The same `id` with the same values from the same person returns success without saving; if the entry was changed or cancelled since, `staleData`.

**`changeRecitation`, `cancelRecitation`**, admin: write the old values to `year3_recitation_changes`, then change the entry or set `cancelled_at`. The form sends `shown` (20.13). `created_at` stays, so a corrected entry keeps its place (16.8). No membership changes (16.15).

### 7.10 Deleting what is empty

`deleteClass`, `deleteSubject` and `deleteAcademicYear` in `deleting.ts` (Requirement 22). They have the same five steps, in `runChange()` with the lock `academic-structure`:

1. `SELECT 1 … FOR UPDATE` of the one row. A foreign key locks the row that it points to with `FOR KEY SHARE`, so from now on nobody can add something to it, also not a change without the lock `academic-structure`, such as an upload of a book or a preview of an import. A transaction that did it before is finished now, and the next query sees its row.
2. Read the row again. Not there, or another name, date or value than the page showed: `staleData`.
3. Not empty: `staleData`. The queries in `academic-deletes.ts` have one `where` for "empty" for each table. The pages use the same one for the button. Its type needs every list of the Prisma model, so a new table that points to a class does not compile until it is in there.
4. Delete the row.
5. One audit entry with `old`: all values that the page showed. For a class also `academicYear`, the name of its year.

**The narrowest way through the protection of history.** Two things in the database change, both in the migration `delete_what_is_empty`:

- `set_site_rights()` gives the app the right to DELETE on these three tables too.
- `refuse_delete` on these three tables calls `refuse_delete_in_use()` instead of `refuse_history_change()`. The function goes through all foreign keys in `pg_constraint` that point to the table, and refuses when one row of one of them points to the deleted row. So a table of a later spec is covered without a change here, and so is a key with ON DELETE CASCADE (`import_previews`), which would otherwise take its rows along. It runs also for the owner of the tables.

PostgreSQL locks the row before it runs the trigger, so the trigger alone is also safe against a row that is added at the same moment.

**Someone who waits for a deleted row.** A change of this spec waits at the lock and then finds no class: `staleData`. A new question locks the subject first and finds nothing: `staleData`. An upload of a book and a preview of an import insert without a lock: the foreign key refuses, nothing is saved, and `unlessGone()` makes the same `staleData` of it.

**What "empty" cannot see.** The tables that point here never lose rows, except uploads and previews that were not used, which stop the deletion while they exist. Two things leave no row: a class that moved to another year does not count for its old year, and a next class that was changed does not count for the old one. The audit log keeps both.

**Why not more.** Each offering gets its midterm and final when it is created, and `class_subjects` keeps removed subjects. To delete a class with subjects but without students, the site would need the right to delete from `class_subjects`, `offerings` and `exams`. These tables have real history, so this needs a decision of the owner.

## 8. Counted study year, repeats and left-out subjects

### 8.1 The rules

An enrollment **counts** when `ended_on` is empty. Since "أُضيف بالخطأ" ends all enrollments, mistakes are ignored everywhere (12.12).

- **Repeat:** the student has a completed enrollment in the same subject in an earlier semester. "Earlier" compares the start of the academic year, then the semester. The links of 10.7 are these enrollments. They are not stored, because student and subject already connect them, and a stored link would be wrong after a correction.
- **Left out:** an open subject of a main class, where the membership has not ended early and is not a mistake, and the student has no counting enrollment in this subject in any class. A subject that was added after the year result is not left out (10.9). If the result is withdrawn, the student is in the class again and the subject is left out from then on.
- **Counted year:** repeat → the year of the first completed enrollment; else left out → the study year of that class, except for a main membership in this same class, which is the next case; else main membership → the study year of the class; else admin chooses.

```typescript
const semesterKey = (o: OfferingState) => `${o.year.startDate} ${o.semester === 'FIRST' ? 1 : 2}`

/** The completed enrollments in this subject from earlier semesters, first one first */
export function earlierEnrollments(s: StudentState, offering: OfferingState, today: Day): EnrollmentState[] {
  return s.enrollments
    .filter((e) => e.offering.subjectId === offering.subjectId
      && semesterKey(e.offering) < semesterKey(offering)
      && enrollmentStatus(s, e, today) === 'COMPLETED')
    .sort((a, b) => semesterKey(a.offering).localeCompare(semesterKey(b.offering)))
}

/** `semester`: of the class subject. Spec 8 needs it (grades 9.2) */
export type LeftOut = {
  subjectId: string; subject: string; studyYear: number; semester: Semester; classId: string; className: string
}

/** Once per subject, from the first class where it was left out */
export function leftOutSubjects(s: StudentState, exceptEnrollmentId?: string): LeftOut[] {
  const taken = new Set(s.enrollments
    .filter((e) => !e.endedOn && e.id !== exceptEnrollmentId).map((e) => e.offering.subjectId))
  const found = new Map<string, LeftOut>()
  const mains = s.memberships
    .filter((m) => m.kind === 'MAIN' && !m.endedOn && !m.mistakeActionId)
    .sort((a, b) => a.class.year.startDate.localeCompare(b.class.year.startDate)
      || a.openedAt.getTime() - b.openedAt.getTime())
  for (const { class: c, resultAt } of mains) {
    for (const { offering: o, addedAt, removedAt } of c.links) {
      if (resultAt && addedAt > resultAt) continue // 10.9: added after the year result
      if (removedAt || taken.has(o.subjectId) || found.has(o.subjectId)) continue
      found.set(o.subjectId, {
        subjectId: o.subjectId, subject: o.subject, studyYear: c.studyYear, semester: o.semester,
        classId: c.id, className: c.name,
      })
    }
  }
  return [...found.values()]
}

export type CountedYear = { year: number; source: CountedYearSource }

/** 10.2, then 10.3, then 10.4. Null: admin must choose (10.5) */
export function countedYear(
  s: StudentState, offering: OfferingState,
  via: { classId: string; studyYear: number; kind: MembershipKind }, today: Day, exceptEnrollmentId?: string
): CountedYear | null {
  const first = earlierEnrollments(s, offering, today).find((e) => e.id !== exceptEnrollmentId)
  if (first) return { year: first.countedStudyYear, source: 'REPEAT' }
  const main = via.kind === 'MAIN'
  const missed = leftOutSubjects(s, exceptEnrollmentId).find((l) => l.subjectId === offering.subjectId)
  // A subject of the main class itself is the normal case 10.4, not a left-out subject
  if (missed && !(main && missed.classId === via.classId)) return { year: missed.studyYear, source: 'LEFT_OUT' }
  return main ? { year: via.studyYear, source: 'CLASS' } : null
}
```

`counted_year_source` is stored, because 4.9 must know which enrollments took the year from the class.

### 8.2 Worked examples (all run as tests)

**A. Repeats a year, and takes a left-out subject two years later**

| When | What | Result |
|------|------|--------|
| 2030 | Class A, year 1, has فقه, تفسير, حديث. Student takes فقه and حديث | تفسير is left out: year 1, class A. Year 1 is "غير مكتملة" |
| 2031 | Result لم ينجح. Placed in class B, year 1, only فقه | فقه: `REPEAT`, year 1. حديث keeps counting from 2030 and is not left out (15.11). تفسير is still left out, from class A |
| 2032 | Result ناجح. Placed in a year 2 class with 3 subjects, plus تفسير with a new year 1 class | The 3 subjects: `CLASS`, year 2. تفسير: `LEFT_OUT`, year 1, without a choice by admin. Nothing is left out any more |

Labels at the end: class A لم ينجح, class B ناجح, year 2 class حالي.

**B. Transfer from a year 1 class to a year 2 class in November**

| Old class | New class | What happens | Counted year |
|-----------|-----------|--------------|--------------|
| فقه, offering X | فقه, offering X | Moves, same row | 1 → 2 |
| تفسير, offering Y | تفسير, offering Z | Old ends as نقل, new one is linked | 2 |
| حديث, عقيدة | - | End as نقل | stay 1 |
| - | نحو, سيرة | New | 2 |

After "تراجع" two days later, the counting enrollments are exactly the same as before the transfer, also the year of فقه.

**C. Transfer, then the new class is marked "أُضيف بالخطأ", then "تراجع" on the old class.** فقه moved to the new class and ended there with the mark. The undo brings it back, because it ended only through the mark.

## 9. Access functions for later specs

```typescript
// Signatures. `src/lib/academics/access.ts`. An ID that is wrong or no ID at all gives NONE, null or false
type Access = { status: 'CURRENT' | 'FINISHED' | 'NONE' } | { status: 'LEFT'; endedOn: Day }

classAccess(tx, studentId, classId): Promise<Access>
offeringAccess(tx, studentId, offeringId): Promise<Access>
taughtOffering(tx, teacherId, offeringId): Promise<Offering | null> // Only with an open assignment
teachesStudent(tx, teacherId, studentId): Promise<boolean>          // 16.5
subjectsByClass(state, moves): { classId; subjectId; enrolled }[]   // 21.8, for the books. moves: loadMoves(tx, [studentId])
taughtSubjects(tx, teacherId): Promise<{ subjectId; academicYearId }[]> // Open and ended assignments, each pair once, for the books. Built with task 14
hasAcademicRecords(tx, studentId, membershipId): Promise<boolean>   // 21.12, false until specs 5, 7 and 8
year3Result(tx, studentId): Promise<'PASSED' | 'NOT_PASSED' | null>
waitingReasons(state, nextClass): WaitingReason[]                   // 15.2. A next class that does not fit any more counts as not set
```

| 21.7 | `status` |
|------|----------|
| Current | `CURRENT` |
| Passed or failed | `FINISHED` |
| Ended by leaving, removal or transfer, also with a later result | `LEFT` with `endedOn`: nothing that is added after this day |
| Mistake, or never a member | `NONE` |

- Several memberships in one class: the best status wins, in the order of the table. For `LEFT` the latest day.
- `offeringAccess` follows the enrollment, then its membership. The time with an earlier class counts as `LEFT` if the later class was a mistake.
- `subjectsByClass` gives every subject the student ever took with the class, and for a main membership also the class subjects that were in the class during the membership. A subject added after the membership ended or got its result is not included. Both use the same comparison as §8.1.
- The status is not a permission. Callers still take the student or teacher from the session (20.8).

**For spec 8**

1. It calls `recordYearResultIn` and `placeStudentsIn` inside its own `runChange` with `actor: 'automatic'` and `ipAddress: null`, for a group of students, and for each one alone when the group fails (`grades` §8.2). The checks, warnings and audit entries are the same as for admin (21.10). The audit entry has `automatic: true` and no user.
2. If `placeStudentsIn` returns `warnings` for a student, this student stays on the waiting list with these reasons (21.11). The result stays, because it was saved in its own transaction. `planPlacements(tx, inputs, today)`, the part of `placeStudentsIn` before saving, gives the same warnings without a change, except W24 of spec 5, which never stops an automatic placement: the waiting list shows them for its 20 students.
3. The target is the valid next class of the old class, with all its subjects. A student who took one of these subjects before is not placed automatically, as in `placeStudents` (15.12).
4. It tries again after a passed year 3 recitation, a new next class and a reactivated account. These three operations call `placeAfter(c, studentIds)` from `later-specs.ts` before they return. It needs only `clock` and `afterCommit`. A reactivation does not run in `runChange()`, so `changeAccount()` of `lib/accounts` has the same list. It runs when the user rows are free again, so rule 3 of §6.1 holds. A second call after a success places nobody twice.
5. For the grades of a transferred subject it follows `transferred_from_id` from the new enrollment to the old one. A moved enrollment needs nothing.
6. Specs 5, 7 and 8 add one query each to `hasAcademicRecords`.

## 10. Pages, actions and components

### 10.1 Admin

| URL | Content |
|-----|---------|
| `/admin/academic-years` | List with dates, form for a new year |
| `/admin/academic-years/[id]` | Edit dates, notes of 2.13 and 2.14, link to its classes, delete an empty year |
| `/admin/subjects` | List, add, rename, stop, make available again, delete an empty one |
| `/admin/classes?year=&studyYear=&page=` | Classes, 20 per page. Default: the year that contains today, else the next one, else the latest |
| `/admin/classes/create` | Name, years, subjects for each semester with a new offering (selected first) or an existing one |
| `/admin/classes/[id]?page=` | Subjects by semester with teachers, students, next class |
| `/admin/classes/[id]/edit` | Name, study year, academic year, delete an empty class |
| `/admin/classes/[id]/subjects/add?subject=&semester=` | A new offering (selected first), existing offerings with classes and teachers, students to enroll |
| `/admin/classes/[id]/students/add?page=` | Student picker, subjects, start date |
| `/admin/classes/[id]/results?page=` | Select students, record one result, left-out subjects beside each name |
| `/admin/offerings/[id]?page=` | Subject, semester, classes, open and ended assignments, students with class |
| `/admin/students/[id]` | Academic record (18.5) and its actions. The current class is open; each earlier class, study year of the grades and year of the exam attempts is closed (`Fold`), with its name, year and result in the line that opens it. `#subject-<enrollment>` and `#grade-<enrollment>` open the right part |
| `/admin/students/[id]/transfer?class=&date=` | Choose a class and the transfer date, then the plan: تبقى, تنتقل, تستمر في الصف الجديد, تنتهي, مواد جديدة |
| `/admin/students/[id]/place?class=` | New subjects, subjects taken before, repeats |
| `/admin/students/[id]/subjects/add?subject=` | Single subject, or replacing one with `&replace=` |
| `/admin/continued-warnings?from=&to=&code=&page=` | The times that admin continued after a warning, 25 per page (§5.5) |
| `/admin/waiting?page=&inactive=1` | Waiting list, with placement of several students |

Details:

- Wherever admin chooses a class, it is shown as name, study year, academic year (4.6). Deactivated people have "غير نشط" beside the name (6.10, 7.15).
- **Class page:** each offering with its teachers and the notes of 6.3 and 6.11; each student with label, membership type and number of subjects (18.3).
- **Year page:** "لا يوجد صف للسنة الأولى في هذا العام" while there is none (2.13). After the end date, the number of open main memberships (2.14).
- **Academic record:** all memberships, newest first, with label, dates, exact action, reason and who recorded it (11.10); enrollments with counted year, repeats and earlier classes; left-out subjects with year and class, and "غير مكتملة" beside that study year (10.10, 10.11); all recitation entries with their old values (16.11). A membership marked as a mistake stays visible with its mark (12.11). It is linked from the account list (18.6).
- **Adding a student who is in another class** (7.6): the dialog with W10 has a link "سجّل نتيجة السنة أولًا" to the results page of the old class.
- **Transfer page:** a subject of 13.4 ends in one offering and starts in another, but it is shown once, under "تستمر في الصف الجديد" with what happens to its grades. The plan depends on the transfer date, so the date is in the URL and the server calculates the plan again when it changes. The form sends the date of the plan that is shown.
- **After the undo of a transfer:** a message with the button "أُضيف بالخطأ" for the class that was closed (§7.6).
- **Subject-only membership** without active subjects: buttons for the result, with the note of 8.11.
- **Placement page:** first the classes of the expected study year in a later academic year, then all others (15.4, 15.5). For ناجح the valid next class is selected; for لم ينجح none. If no such class exists: "لا يوجد صف مناسب في العام الجديد" (15.13). The student can take all, some or none of the subjects again (15.10). For a student with لم ينجح the page starts with the failed subjects as repeated: `getFailedStarts()` in `src/lib/grades/placement-start.ts` says which ones (only this page imports it, because `@/lib/academics` is also used by pages of students), and a subject that the student already takes again is not one of them (15.15).
- **Waiting list:** old class, result, left-out subjects and all reasons of 15.2. Deactivated students are hidden until admin shows them (15.14). The dashboard shows their number with the same query (18.1).

### 10.2 Teacher and student

| URL | Content |
|-----|---------|
| `/teacher/offerings?page=` | مقرراتي |
| `/teacher/offerings/[id]?class=&page=` (the name search is in a cookie) | Names and classes of the students |
| `/teacher/offerings/[id]/students/[studentId]/recitation` | Result in use, form for a new entry |
| `/student/classes` | صفوفي, newest academic year first |
| `/student/classes/[id]` | Label, subjects the student took or takes there |
| `/student/subjects` | موادي الحالية by semester, مواد مؤجلة, year 3 recitation |

"موادي الحالية" uses the four conditions for active enrollments in §4, so a class the student left never appears there. The empty lists show the texts of 19.2, 19.12 and 19.13. A class with a subject-only membership shows the names of its subjects in the list of classes too (17.4). A teacher sees only the recitation result in use and its date (19.4). A student sees it without the name of the person who entered it (19.11).

### 10.3 Server Actions

One thin action per operation. Example:

```typescript
'use server'

import { z } from 'zod'
import { addStudents, authorizeChange, changeInput, fail, runAction, type AddResult, type Outcome } from '@/lib/academics'

const { id, day, confirmed } = changeInput

const newStudents = z.strictObject({
  classId: id,
  studentIds: z.array(id).min(1).max(100),
  offeringIds: z.array(id).max(20),
  startedOn: day,
  confirmed,
})

export async function addStudentsAction(raw: unknown): Promise<Outcome<AddResult>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newStudents, raw, addStudents)
}
```

- `changeInput` in `input.ts` has the parts that many actions share: `id`, `day` (2000 to 2100), `name` (at most 100 characters), `reason` (at most 500), `studyYear`, `semester` and `confirmed`.
- `runAction()` in `server-context.ts` checks the input, runs the operation and calls `refresh()` after a success. A fifth parameter replaces the refresh, for example with a redirect to the new page. After an unexpected error it logs only the safe part of the error and returns `auth.busy`, like the actions of the accounts.

`authorizeChange(roles)` calls `requireAuth()`, which sends visitors to `/login` (20.3). For a wrong role it returns null instead of a redirect, because 20.2 wants a message. It also builds the context. Its type `UserContext` says that the actor is a user with `id` and `role`, never `'automatic'`:

```typescript
/** Visitors are redirected to /login by requireAuth(). Null: this role may not run the action (20.2) */
export async function authorizeChange(roles: Role[]): Promise<UserContext | null> {
  const { user } = await requireAuth()
  if (!roles.includes(user.role)) return null
  return {
    actor: { id: user.id, role: user.role, fromSession: true },
    ipAddress: getTrustedIpAddress(await headers()),
    clock: () => new Date(),
  }
}
```

If the input does not fit the schema, the action returns `staleData`: the forms send only valid values, with `required` on dates and `maxlength` on names. A field that admin can leave empty, such as a name or a reason, passes the schema, and the operation returns its own message, for example `recitationResultRequired`.

`strictObject` refuses unknown fields, so a client cannot send a role, an actor or `automatic`. `fromSession` makes `runChange()` ask for a session again after the wait for the lock (20.12). `runAction()` accepts only a context with it, and a scan test refuses a file in `src/app/` that makes its own context. The actions for a new year and a new class redirect to the new page. The others call `refresh()`; the pages read cookies, so they are never cached.

The scan test `tests/unit/auth/authorization-coverage.test.ts` accepts only `await requireAuth()` followed by `requireRole(user, [...])`. It must also accept an action that starts with these two lines: `const ctx = await authorizeChange([...])` and `if (!ctx) return fail('auth.actionForbidden')`. Pages and routes keep the first form. Another scan test, `tests/unit/academics/writes.test.ts`, refuses writes to the new tables outside the operations and query files, and raw SQL without parameters.

No operation runs when a page opens (11.12). Previews on pages use only the pure functions.

### 10.4 Components

Reused: `Button`, `Input`, `ErrorMessage`, `ConfirmDialog`, `Navigation`.

| Component | Purpose |
|-----------|---------|
| `useChange` | Sends an action, keeps the warnings, sends the confirmation |
| `WarningDialog` | `ConfirmDialog` with the title "تنبيه", the groups, and "إزالة من القائمة" beside each student of a multiple action |
| `EndDialog` | مغادرة or إزالة with reason and date |
| `StudentPicker` | Search and select students |
| `ActionMenu` | The button "إجراءات" with its list (18.12), in `components/ui/`: the menu button of the WAI-ARIA patterns. The first action gets the focus; arrows, Home, End and a first letter move; Escape and a chosen action go back to the button, so a dialog returns there too; Tab goes on from the button. It opens upwards when the window or the bar of a phone has no room below. `MembershipActions` uses it with `menu` |
| `Pagination`, `Select`, `StatusBadge` | New shared parts in `components/ui/`. The badge always has text (17.5) |
| `EmptyNote` | (Added 2026-12-28.) The one form of an empty list, in `components/ui/`, for every list of the site (18.10): the text, a hint that says why it is empty or what fills it, and a link only for the person who can do that step. After a search or a filter only the text |
| `FirstStep` | (Added 2026-12-28.) On the admin dashboard while the academy is new (18.10): `findSetupStep()` in `queries/academic-lists.ts` gives the first of year, subjects, class, teachers and students that does not exist yet, and the card links to it. Null when all exist: then nothing is shown |

`ConfirmDialog` needs one change: an optional `children` between the description and the error. Since 2026-12-28 it also requires `confirmLabel`, the words of the action: "متابعة" in `WarningDialog`, and the name of the action in every other dialog (`foundation-auth` design, "Shared UI Parts").

```typescript
'use client'

import { useState, useTransition } from 'react'
import type { Outcome } from '@/lib/academics/change'
import type { WarningGroup } from '@/lib/academics/warnings'

type Confirmed = { confirmed: string[] }

/** Sends an input, keeps the warnings that come back, and sends the same input again with the confirmation */
export function useChange<I extends object, T>(
  action: (input: I & Confirmed) => Promise<Outcome<T>>, onSaved: (data: T) => void
) {
  const [pending, startTransition] = useTransition()
  const [waiting, setWaiting] = useState<{ input: I; groups: WarningGroup[] } | null>(null)
  const [error, setError] = useState<{ error: string; field?: string } | null>(null)

  function send(input: I, confirmed: string[] = []) {
    startTransition(async () => {
      const outcome = await action({ ...input, confirmed })
      setError(!outcome.success && 'error' in outcome ? outcome : null)
      setWaiting(!outcome.success && 'warnings' in outcome ? { input, groups: outcome.warnings } : null)
      if (outcome.success) onSaved(outcome.data)
    })
  }

  return {
    pending, error, groups: waiting?.groups ?? [],
    submit: (input: I) => send(input),
    confirm: () => waiting && send(waiting.input, waiting.groups.map((g) => g.fingerprint)),
    /** The form keeps its values: nothing was sent or saved */
    back: () => setWaiting(null),
    /** 1.6: takes a student and their warnings out. `without` removes the student from the input */
    drop: (studentId: string, without: (input: I) => I) => setWaiting((w) => w && {
      input: without(w.input), groups: w.groups.filter((g) => g.student?.id !== studentId),
    }),
  }
}
```

### 10.5 The student picker

- A search field for name or phone (with ٠١٢٣ too), 20 results per page, each with a checkbox, `****1234` and "غير نشط" if needed.
- The search text can be a name or a phone number, so an action saves it in a cookie and it is never in the URL. The page number is in the URL (`?page=`), and the server renders the results. The page component stays mounted, so the client keeps the selected students while admin searches and turns pages. No API route is needed.
- Selected students are shown above the results with their number and can be removed there. At most 100 per action.
- Students who are already in the class are shown but cannot be selected.
- Without a search it lists all active students by name, so it is useful with 10 students and with 1,000.
- The query is the one of the account list (foundation task 28) with the role `STUDENT`. The phone number is used for searching and is not returned.

### 10.6 Phone layout (360px)

- Lists are cards, not tables: name and label on the first line, details below, one button "إجراءات" that opens the actions.
- `Navigation` is now a bar at the top with one link, الرئيسية, and `NavLink` marks a link only when the path is exactly the same. This spec adds the links of each role, puts them at the bottom on phones, and also marks them on the pages below.
- Bottom navigation: admin الرئيسية, الحسابات, الصفوف, قائمة الانتظار; teacher الرئيسية, مقرراتي; student الرئيسية, صفوفي (and محاضراتي, علاماتي, امتحاناتي of later specs: five places, which is the most at 360 px, so موادي الحالية is only a card there, and a link in the header of a computer). The dashboard links all pages.
- From 64rem the header has more links (`foundation-auth` 20.11). They stand in the same list with `hidden lg:block`, after the links of the phone, so the order of Tab is the order on the screen, and a phone has neither the link nor its loading in advance. Admin has eight links, which do not fit beside the logo: they keep the second line that every role has between 40rem and 64rem.
- Forms with many choices are one column with the submit button at the end. In a long dialog only the list scrolls, so "متابعة" and "رجوع" stay visible.
- `not-found.tsx` shows "الصفحة غير موجودة" (18.11).

## 11. Permissions

A = allowed, F = "ليس لديك صلاحية…", L = redirect to `/login`.

| Page or action | Admin | Teacher | Student | Visitor | Deactivated |
|----------------|:-----:|:-------:|:-------:|:-------:|:-----------:|
| All pages below `/admin` | A | F | F | L | L |
| All operations of §7.1 and §7.10 except `recordRecitation` | A | F | F | L | L |
| `recordRecitation` | A | A if `teachesStudent` | F | L | L |
| `/teacher/offerings` | F | A, own open assignments | F | L | L |
| `/teacher/offerings/[id]` | F | A with an open assignment | F | L | L |
| `/teacher/.../recitation` | F | A if `taughtOffering` and the student counts in this offering | F | L | L |
| `/student/classes`, `/student/subjects` | F | F | A, own data | L | L |
| `/student/classes/[id]` | F | F | A with a membership that is not a mistake | L | L |

F is the page `/403` for pages (20.4), through `requireRole()`, and the message of 20.2 for actions. L is `/login` without a session cookie, and `/login?expired=1` with a cookie that is not valid any more. A deactivated user has no valid session, so `requireAuth()` treats them the same way. `runChange` checks the account again inside the transaction.

**Wrong ID and forbidden ID.** For teachers and students there is no query "find by ID" followed by a check. The permission is part of the query, for example `findFirst({ where: { id, assignments: { some: { teacherId, endedOn: null } } } })`. Both cases give null and take the same path to `/403`. A text that is not a UUID goes the same way. For admin, all three give "الصفحة غير موجودة".

**What leaves the server.** `StudentState` never goes to a client component or to a teacher or student page. `views.ts` builds small objects with only these fields:

| View | Fields |
|------|--------|
| Teacher, student of an offering | student ID, full name, class name |
| Teacher, recitation | full name, result in use, date |
| Student, class | class name, study year, academic year, label, subjects |
| Student, subject | subject, class, semester and dates, "إعادة" and counted year |

The functions are `getTeacherOfferings`, `getTeacherOffering`, `getTeacherRecitation`, `getStudentClasses`, `getStudentClass` and `getStudentSubjects`. A teacher searches only by name: a search by phone number would tell whose number it is.

So the action, reason, recorder and phone number cannot leak (11.11, 19.5). A test compares the exact keys.

## 12. Messages

`fillText('… {count} …', { count })` fills the parameters. The keys below join `src/lib/i18n/messages/ar.ts`. A script compared them with the requirements: all quoted texts, the 18 warnings, the 4 reasons and the 4 labels are present. "رجوع", "الموقع مشغول الآن" and the text of 20.4 exist already as `ui.cancel`, `auth.busy` and `auth.forbidden`.

- `ar.ts` must stay the only file in `src/` with Arabic text, also in comments: a test of `foundation-auth` checks it. So there is no second messages file, and code comments say "added by mistake" in English.
- The same test compares the group `auth` with the error table in the design of `foundation-auth`. `auth.actionForbidden` must be added to that table too.
- `getMessage()` takes keys such as `academics.staleData`. The study years have numbers as keys, so code reads them with `messages.academics.studyYear[year]`.

```typescript
export const academicsMessages = {
  // Joins the existing groups `ui` and `auth`
  ui: { notFound: 'الصفحة غير موجودة' },
  auth: { actionForbidden: 'ليس لديك صلاحية لتنفيذ هذا الإجراء' },
  warning: {
    title: 'تنبيه',
    question: 'هل تريد المتابعة؟',
    continue: 'متابعة',
    W1: 'سيصبح لدى الطالب {count:subject} في هذا الفصل، والحد المعتاد 3 مواد.',
    W2: 'سيصبح لدى الصف {count:subject} في هذا الفصل، والحد المعتاد 3 مواد.',
    W3: 'هذه المادة موجودة في الفصل الآخر لهذا الصف.',
    W4: 'انتهى هذا الفصل الدراسي.',
    W5: 'سينتهي تسجيل طلاب الصف في هذه المادة. عدد الطلاب: {count}.',
    W6: 'لهذا الصف مواد أو طلاب، وسيشملهم هذا التغيير.',
    W7: 'يوجد طلاب مسجلون في هذه الفترة. عدد الطلاب: {count}.',
    W8: 'الطالب مسجل في هذه المادة في مقرر آخر في الفصل نفسه.',
    W9: 'هذا الحساب غير نشط، ولا يستطيع صاحبه الدخول إلى الموقع.',
    W10: 'الطالب مسجل في صف آخر: {class}. سيُنقل منه، وستظهر له عبارة «غادر الصف» على ذلك الصف.',
    W11: 'لم يُسجَّل اجتياز الطالب لتسميع السنة الثالثة (جزءان في جلسة واحدة).',
    W12: 'الصف الجديد في عام أكاديمي آخر.',
    W13: 'لم ينتهِ الفصل الثاني بعد.',
    W14: 'غادر الطالب هذا الصف. ستصبح العبارة الظاهرة له «{label}» بدلًا من «غادر الصف».',
    W15: 'حسب نتيجة الطالب، الصف المتوقع في {studyYear} في عام أكاديمي لاحق.',
    W16: 'للطالب حضور أو امتحانات أو علامات في هذا الصف، ولن يراها بعد هذا التغيير.',
    W17: 'للطالب صف أحدث: {class}. لن يتغير تسجيله فيه.',
    W18: 'تُحتسب هذه المادة عادةً في {studyYear}.',
    W55: 'الطالب مسجل في صف «{class}» أيضًا من {from} إلى {to}، وسيظهر في كشف حضور الصفين في هذه الأيام.',
  },
  academics: {
    // Errors: refused for data protection, without a way to continue
    endBeforeStart: 'تاريخ النهاية يجب أن يكون بعد تاريخ البداية',
    semesterOutsideYear: 'يجب أن تكون تواريخ الفصل ضمن العام الأكاديمي',
    semestersOverlap: 'يجب أن يبدأ الفصل الثاني بعد نهاية الفصل الأول',
    yearsOverlap: 'تتداخل التواريخ مع عام أكاديمي آخر',
    subjectNameRequired: 'اسم المادة مطلوب',
    subjectNameTaken: 'اسم المادة مستخدم بالفعل',
    classNameRequired: 'اسم الصف مطلوب',
    classNameTaken: 'يوجد صف بهذا الاسم في السنة نفسها',
    sharedOfferings: 'بعض مقررات الصف مشتركة مع صف آخر. أزل المواد المشتركة أولًا',
    subjectAlreadyInClass: 'المادة مضافة إلى هذا الفصل بالفعل',
    offeringDoesNotFit: 'المقرر لا يناسب هذا الصف',
    teacherAlreadyAssigned: 'المعلم مسند إلى هذا المقرر بالفعل',
    notTeacher: 'الحساب المختار ليس حساب معلم',
    alreadyInClass: 'الطالب موجود في هذا الصف بالفعل',
    notStudent: 'الحساب المختار ليس حساب طالب',
    classRequired: 'اختر الصف الذي يدرس معه الطالب',
    alreadyInOffering: 'الطالب مسجل في هذا المقرر بالفعل',
    studyYearRequired: 'اختر السنة التي تُحتسب فيها المادة',
    reasonRequired: 'السبب مطلوب',
    endDateInvalid: 'تاريخ النهاية غير صحيح',
    recitationResultRequired: 'اختر نتيجة التسميع',
    recitationDateInvalid: 'تاريخ التسميع غير صحيح',
    recitationAlreadyPassed: 'سُجّل اجتياز الطالب من قبل. التعديل للإدارة فقط',
    startDateInvalid: 'تاريخ البداية غير صحيح',
    transferDateInvalid: 'تاريخ النقل غير صحيح',
    staleData: 'تغيّرت البيانات. حدّث الصفحة وحاول مرة أخرى',
    // Labels
    semester: { FIRST: 'الفصل الأول', SECOND: 'الفصل الثاني' },
    studyYear: { 1: 'السنة الأولى', 2: 'السنة الثانية', 3: 'السنة الثالثة', 4: 'السنة الرابعة' },
    status: { CURRENT: 'حالي', PASSED: 'ناجح', STAYED: 'لم ينجح', LEFT: 'غادر الصف', MISTAKE: 'أُضيف بالخطأ' },
    kind: { MAIN: 'طالب في الصف', SUBJECT_ONLY: 'مواد محددة' },
    endKind: {
      LEFT: 'مغادرة', REMOVED: 'إزالة', TRANSFERRED: 'نقل',
      SUBJECT_REMOVED: 'أُزيلت المادة من الصف', MISTAKE: 'أُضيف بالخطأ',
    },
    recitation: {
      title: 'تسميع السنة الثالثة: جزءان (40 صفحة) في جلسة واحدة',
      PASSED: 'اجتاز', NOT_PASSED: 'لم يجتز',
    },
    result: { PASSED: 'ناجح: ينتقل إلى السنة التالية', STAYED: 'لم ينجح: يبقى في السنة نفسها' },
    repeat: 'إعادة',
    leftOut: 'مواد مؤجلة',
    incompleteYear: 'غير مكتملة',
    inactive: 'غير نشط',
    action: {
      stopSubject: 'إيقاف المادة', resumeSubject: 'إعادة المادة إلى القائمة',
      left: 'تسجيل مغادرة', removed: 'إزالة', undo: 'تراجع', mistake: 'أُضيف بالخطأ',
      withdrawResult: 'إلغاء النتيجة', nextClass: 'الصف التالي',
    },
    page: {
      waiting: 'قائمة الانتظار', myOfferings: 'مقرراتي', myClasses: 'صفوفي', mySubjects: 'موادي الحالية',
    },
    // Notes and empty lists
    note: {
      noFirstYearClass: 'لا يوجد صف للسنة الأولى في هذا العام',
      yearEndedWithoutResults: 'انتهى العام الأكاديمي ويوجد طلاب بلا نتيجة. عددهم: {count}',
      noTeacher: 'لا يوجد معلم',
      noActiveTeacher: 'لا يوجد معلم نشط',
      takenBefore: 'درس الطالب هذه المادة من قبل',
      subjectOnlyResult: 'ناجح فقط إذا نجح الطالب في كل المواد التي أخذها مع هذا الصف',
      subjectGone: 'لم تعد هذه المادة ضمن مواد الصف: {subject}',
      noFittingClass: 'لا يوجد صف مناسب في العام الجديد',
      noStudentsInClass: 'لا يوجد طلاب في هذا الصف',
      noAssignments: 'لا توجد مقررات مسندة إليك حاليًا',
      noCurrentSubjects: 'لا توجد مواد حالية',
      noClasses: 'لم تُسجَّل في أي صف بعد',
    },
    waiting: {
      recitation: 'بانتظار اجتياز تسميع السنة الثالثة',
      nextClass: 'لم يُحدَّد الصف التالي',
      inactive: 'الحساب غير نشط',
      chooseClass: 'بانتظار اختيار الصف',
    },
    // NEW TEXTS: not in the requirements, for the project owner to review
    needsOwnPlacement: 'لهذا الطالب مواد درسها من قبل. اختر مواده وحده',
    new: {
      academicYears: 'الأعوام الأكاديمية', subjects: 'المواد', classes: 'الصفوف',
      academicRecord: 'السجل الأكاديمي', transfer: 'نقل إلى صف آخر', place: 'إضافة إلى صف',
      addStudents: 'إضافة طلاب', addSubject: 'إضافة مادة', replaceSubject: 'استبدال المادة',
      assignTeacher: 'إسناد معلم', recordResult: 'تسجيل نتيجة السنة', chooseResultFirst: 'سجّل نتيجة السنة أولًا',
      newOffering: 'مقرر جديد', existingOffering: 'مقرر موجود', takeOut: 'إزالة من القائمة',
      sharedOfferingNote: 'لهذه المادة مقرر آخر في الفصل نفسه. اختر «مقرر موجود» فقط إذا كان الصفان سيدرسان معًا، لأن المعلم والمحاضرات والامتحانات ستكون مشتركة.',
      startDate: 'تاريخ البداية', endDate: 'تاريخ النهاية', transferDate: 'تاريخ النقل', reason: 'السبب',
      countedYear: 'السنة المحتسبة', selected: 'المختارون: {count}',
      searchStudent: 'ابحث بالاسم أو رقم الهاتف', showInactive: 'إظهار الحسابات غير النشطة',
      stays: 'تبقى', moves: 'تنتقل', ends: 'تنتهي', starts: 'جديدة',
      notAdded: 'لم يُضف: {name}', saved: 'تم الحفظ', nothingFound: 'لا توجد نتائج',
      noSubjects: 'لا توجد مواد', noClassesYet: 'لا توجد صفوف', noYears: 'لا توجد أعوام أكاديمية',
      noStudentsInOffering: 'لا يوجد طلاب في هذا المقرر', noWaiting: 'لا يوجد طلاب بانتظار صف جديد',
      noRecitation: 'لم يُسجَّل تسميع السنة الثالثة',
    },
  },
} as const
```

Everything after "NEW TEXTS" is not in the requirements and needs the review of the project owner.

## 13. Audit entries

The operations write their entries with `recordChange(change, entries)` in `change.ts`. It adds the user, the IP address and `automatic`, and hides long numbers in `reason`.

The actions of 21.1 join the type `AuditAction`. A new `recordAuditLogs(tx, entries)` writes many entries with one `createMany`, through a new `createAuditLogs` in `src/lib/db/queries/audit-logs.ts`; `recordAuditLog` stays.

Every entry has `userId` (null if automatic), `ipAddress`, and in `details`:

| Actions | Fields besides `warnings`, and `automatic: true` if automatic |
|---------|--------|
| `academic_year_*`, `subject_*`, `class_created`, `class_updated` | ID, `old`, `new` with only the changed fields. For a new class `new` has its subjects too. For a class that moves to another academic year also `offeringIds`, and `students` with the ID and the warnings W1 and W8 of each student who has one |
| `academic_year_deleted`, `subject_deleted`, `class_deleted` | ID, `old` with all values. For a class also `academicYear`, the name of its year |
| `class_subject_added`, `class_subject_removed` | class, offering, subject, semester |
| `teacher_assigned`, `teacher_unassigned` | assignment, teacher, offering, date |
| `class_student_added` | action, student, class, membership, date, `enrolled` |
| `class_student_transferred` | the same, `fromClassId`, `moved`, `ended` |
| `class_student_left`, `class_student_removed` | action, student, class, membership, reason, date, `ended` |
| `class_student_added_by_mistake` | action, student, class, membership, date |
| `class_student_restored` | the same, `undoneActionId`, `old`, `restored`, `movedBack`, `notRestored`. If another class closed, also one `class_student_transferred` with the same action, without `warnings` |
| `enrollment_*` | action, student, class, offering, enrollment, counted year (`old`, `new`), reason, date |
| `year_result_*` | action, student, class, membership, `old`, `new` |
| `year3_recitation_*` | entry, student, `old`, `new` with result and date |

- One entry per student (21.3). A new study year of a class writes one `class_updated` and one `enrollment_study_year_changed` per student, with `enrollmentIds`. A new academic year of a class changes no row of a student, so it has only the entry of the class. A class subject that is added or removed writes one entry for the class and one `enrollment_created` or `enrollment_ended` per student. The entry of the class has the warnings about the class, and the entry of a student the warnings about this student. `enrollment_ended` has `kind: 'SUBJECT_REMOVED'` instead of a reason, and `membershipEnded` if an empty subject-only membership ended with it.
- Everything is written in the same transaction, so a failed entry undoes the change (21.4).
- **Nothing sensitive:** IDs, dates, names of classes and subjects. No phone or ID number (21.5). Reasons and names are free text, so in every text of the audit entry every run of 7 or more digits (0123 or ٠١٢٣) becomes "…", and so does a phone number with spaces or dashes an ID number in groups such as 123 456 789 (found by the final security review), a phone number of another country such as +962 (79) 123.4567 and a passport number such as KB123456 or AB 123456. `hideNumbers()` in `src/lib/security/hide-numbers.ts` has the patterns. Dates, years and counts stay, and so do 6 digits alone. Admin still sees the full reason in the academic record.

## 14. Testing

**How "now" reaches the code.** Operations get `clock: () => Date` in their context, and pure functions and page queries get `today`. The Server Action passes `() => new Date()`. Tests pass their own clock. There is no test switch in production code. Tests of Server Actions use `vi.useFakeTimers({ toFake: ['Date'] })`. End-to-end tests create years relative to the real date.

| Level | Scenarios |
|-------|-----------|
| Unit | `rules.ts`: status table, last day of a semester and the day after, repeats, left-out subjects, all four sources of the counted year, W1 when the count stays the same or falls, W11 |
| Unit | `endingWith`: the day before, on and after the last day of a semester. `planMain`: the table of §7.5, repeats, singles, W10 with W12. `planUndo`: each step of §7.6 |
| Integration | Late recording: the tables of §4 and §7.5 for leaving, single enrollments, transfer and adding with W10, each with its undo; semester dates changed afterwards; a subject added after the result |
| Unit | Warnings: same and different numbers, a student taken out, warnings that are gone, automatic. Days in summer, winter and on change days |
| Unit | Messages: exact texts. Dialog: "رجوع" keeps the form values |
| Integration | Catalog test of `foundation-auth` with the new tables, partial indexes, checks and triggers |
| Integration | Each constraint refuses bad data; DELETE and TRUNCATE fail on all 12 tables, UPDATE on the 3 unchangeable ones |
| Integration | Each operation: success, each error, each warning with and without confirmation, exact audit entry, rollback when the audit entry fails |
| Integration | Examples A, B and C of §8.2; class moved to another year; all orders of leaving, result, mistake and undo |
| Integration, parallel | The tests of the table below |
| Integration | Permission matrix of §11; exact keys of the views; same answer for wrong and forbidden IDs; no secrets in audit entries |
| End-to-end, 360px | Create a year and class, add students, transfer, undo, record results, place; teacher and student pages; no horizontal scrolling |

**Property tests with random actions** (integration, a few hundred steps with a fixed seed, and dates chosen up to 120 days in the past). After each step:

- a student has at most one open main membership, and never counts twice in one offering
- what still counts in a class that ended was completed by the end date of that class
- a leaving, a transfer or a mark that is undone directly gives back the same counting enrollments

**Already tried on PostgreSQL 16.16**, 48 tests with a trial version of the code and the corrections of this document. Each correction was also removed once, and tests failed every time:

| Test | Result |
|------|--------|
| 8 parallel requests, student with 2 subjects | 1 saved, 7 W1 with "4" |
| The 7 confirm "4" at the same time | 1 saved, 6 get new warnings |
| 20 rounds of two main memberships at once | 20 saved, 20 W10, never two open |
| 4 parallel inserts without the lock | 1 saved, 3 refused by the index |
| 20 opposite transfers with a shared offering | 20 saved in 0.12 s, no deadlock |
| One student transferred to two classes at once | 1 saved, 1 `staleData` |
| 60 rounds together with account deactivation | No deadlock |
| Same without rule 2 of §6.1 | Deadlock in 5 of 5 rounds |
| Lock held for 6 seconds by another transaction | `auth.busy` after 5 seconds |
| 100 students with 6 subjects, 800 students and 19,000 enrollments in the database | about 0.15 s |
| Late recording of leaving, transfer, adding with W10 and single enrollments, with undo | 20 tests, as in §4 and §7.5 |
| A subject added after the year result, also on the same day | Not left out, until the result is withdrawn |
| 40 seeds of random actions with late dates, 455 of them undone directly | No rule broken |

When the lock is removed from that code, the tests of the limit and of the two main memberships fail.

The trial covered `addStudents`, `transferStudent`, `placeStudent`, `enrollInSubject`, `endMembership`, `markAddedByMistake`, `undoMembership`, `recordYearResult` (one membership), the access functions and the waiting list. `endEnrollment` and `undoEnrollment` were written and run for the check of the late recording. The other operations of §7 were designed but not run then. The dialog and the Server Action were only type-checked.

## 15. Requirements coverage

Each entry: criterion → section. A script checked that all criteria appear once and that every section exists.

| Requirement | Criterion → section |
|---|---|
| 1. Rule Warnings | 1.1 → 5.2, 10.4, 12; 1.2 → 5.1, 7, 12; 1.3 → 5.2; 1.4 to 1.8 → 5.2; 1.9 → 5.2, 13; 1.10 → 5.2; 1.11 → 5.2; 1.12 → 5.2, 11; 1.13 to 1.17 → 5.5 |
| 2. Academic Years | 2.1 → 7.2; 2.2 → 2.1, D4; 2.3 → 2.1, 7.2; 2.4 → 7.2; 2.5 → 2.2; 2.6 to 2.9 → 2.3, 7.2; 2.10 → 7.2; 2.11 → 4, 7.2; 2.12 → 7.3; 2.13 to 2.14 → 10.1, 12 |
| 3. Subject List | 3.1 to 3.3 → 2.3, 7.2; 3.4 → 2.1, 7.2; 3.5 to 3.6 → 7.2; 3.7 → 2.3, 7.10 |
| 4. Classes | 4.1 to 4.3 → 7.3; 4.4 to 4.5 → 2.3, 7.3; 4.6 → 10.1; 4.7 to 4.11 → 7.3; 4.12 → 2.3, 7.10 |
| 5. Class Subjects | 5.1 to 5.3 → 7.3; 5.4 → 2.3, 7.3; 5.5 to 5.6 → 7.3; 5.7 → 10.1; 5.8 to 5.9 → 2.1; 5.10 to 5.16 → 7.3 |
| 6. Teacher Assignment | 6.1 → 2.2, 7.4; 6.2 to 6.3 → 2.1, 7.4; 6.4 → 2.3, 7.4; 6.5 to 6.12 → 7.4; 6.13 → 2.2, 7.4 |
| 7. Adding Students | 7.1 → 2.2, 7.5; 7.2 to 7.3 → 7.5; 7.4 → 7.5; 7.5 → 2.1, 8.1; 7.6 to 7.7 → 7.5; 7.8 → 2.3, 7.5; 7.9 to 7.12 → 7.5; 7.13 → 2.1, 7.5; 7.14 → 7.5; 7.15 → 4, 10.5; 7.16 → 2.2, 7.5; 7.17 → 2.2, 7.5; 7.18 → 5.4 |
| 8. Single Subjects | 8.1 to 8.4 → 7.7; 8.5 → 2.3, 7.7; 8.6 to 8.9 → 7.7; 8.10 → 7.7; 8.11 → 7.8 |
| 9. Limit of 3 | 9.1 → 4; 9.2 → 5.1, 7.5; 9.3 → 7.3, 7.5, 7.6, 7.7; 9.4 → 6.2; 9.5 → 7.7 |
| 10. Counted Study Year | 10.1 → 2.1, 8.1; 10.2 to 10.4 → 8.1; 10.5 → 7.7, 8.1; 10.6 → 7.7; 10.7 to 10.11 → 8.1 |
| 11. Leaving and Removal | 11.1 → 7.6, 7.7; 11.2 → 7.6; 11.3 to 11.4 → 2.2, 7.6; 11.5 → 7.6; 11.6 → 4, 7.6; 11.7 → 7.6; 11.8 → 7.7; 11.9 → 2.3; 11.10 → 2.1, 10.1; 11.11 → 11; 11.12 → 10.3 |
| 12. Correcting Mistakes | 12.1 → 7.6; 12.2 → 7.6; 12.3 to 12.5 → 7.6; 12.6 → 13; 12.7 to 12.8 → 7.6; 12.9 → 7.6, 9; 12.10 → 9, 11; 12.11 → 4, 10.1; 12.12 → 8.1 |
| 13. Transfer | 13.1 → 2.2, 7.5; 13.2 to 13.6 → 7.5; 13.7 → 4, 7.5; 13.8 → 7.5, 10.1; 13.9 to 13.10 → 7.5; 13.11 → 2.2, 7.5 |
| 14. Year Result | 14.1 → 7.8; 14.2 → 2.1; 14.3 to 14.4 → 4, 7.8; 14.5 → 4; 14.6 to 14.7 → 7.8; 14.8 → 4, 7.8; 14.9 to 14.11 → 7.8; 14.12 → 4, 7.8; 14.13 to 14.14 → 7.8 |
| 15. Moving to the New Year | 15.1 to 15.2 → 9, 10.1; 15.3 → 7.3; 15.4 to 15.5 → 7.5, 10.1; 15.6 → 7.5; 15.7 → 7.5, 10.1; 15.8 to 15.10 → 7.5; 15.11 → 8.1, 8.2; 15.12 → 7.5; 15.13 → 10.1, 12; 15.14 → 10.1; 15.15 → 10.1 |
| 16. Year 3 Recitation | 16.1 → 10.2, 12; 16.2 to 16.6 → 7.9; 16.7 → 6.3, 7.9; 16.8 to 16.11 → 7.9; 16.12 to 16.14 → 7.5, 7.6; 16.15 → 7.9; 16.16 → 2.1 |
| 17. Class Labels | 17.1 to 17.2 → 4; 17.3 → 8.2; 17.4 → 10.2, 11; 17.5 → 10.4 |
| 18. Admin Pages | 18.1 to 18.5 → 10.1; 18.6 → 10.1; 18.7 → 10.1; 18.8 → 10.5; 18.9 → 10.6; 18.10 → 12; 18.11 → 10.6, 11 |
| 19. Teacher and Student Pages | 19.1 to 19.4 → 10.2, 11; 19.5 → 11; 19.6 to 19.8 → 10.2; 19.9 → 11; 19.10 to 19.11 → 10.2; 19.12 to 19.13 → 10.2, 12; 19.14 → 11 |
| 20. Permissions | 20.1 to 20.2 → 10.3, 11; 20.3 → 10.3, 11; 20.4 to 20.7 → 11; 20.8 → 9, 10.3, 11; 20.9 → 6.3; 20.10 → 7.1; 20.11 → 2.3, 6.2; 20.12 → 6.1, 10.3; 20.13 → 7.1 |
| 21. Audit and Later Specs | 21.1 to 21.6 → 13; 21.7 → 9; 21.8 → 9; 21.9 → 2.1; 21.10 to 21.12 → 9; 21.13 → 2.2 |
| 22. Deleting | 22.1 to 22.3, 22.6 to 22.10 → 7.10; 22.4 to 22.5 → 7.10, 10.1 |

## 16. Decisions

All approved by the project manager on 2026-12-26. The requirements and this document follow them.

| # | Criteria | Decision | Where |
|---|----------|----------|-------|
| P1 | 11.6, 13.7 | "Completed" is judged on the chosen leaving or transfer date, not on the day of recording | §4, §7.5, §7.6 |
| P2 | 12.7 | After the undo of a transfer, the page offers "أُضيف بالخطأ" for the wrong class | §7.6, §10.1 |
| P3 | 10.9 | A subject added to a class after the membership had ended or got a year result is not left out | §8.1 |
| P4 | 4.10, 4.11 | Moving a class to another year checks W1 and W8 per student. An offering with counting enrollments through another class also counts as shared | §7.3 |
| P5 | 17.2 | The label of a class comes from an open membership first, then from the latest one | §4 |
| P6 | 12.7 | Undoing "أُضيف بالخطأ" gives back the status from before the mark, also "left" | §7.6 |
| P7 | 12.5 | An undo never opens an empty subject-only membership | §7.6 |
| P8 | 11.1 | A completed single enrollment can be ended, with W4 | §7.7 |
| P9 | 21.5 | Numbers of 7 or more digits in a reason or name are hidden in the audit entry | §13 |
| P10 | 2.11 | Moving the end of a semester to a later day makes the subjects of open memberships active again. W7 is shown | §4 |
| Dates | 6.1, 6.13, 7.1, 7.16, 7.17, 13.1, 13.11, 21.13 | Admin may choose an earlier start or transfer date inside the academic year. Automatic changes use today | §2.2 |

## 17. Changes to `foundation-auth` and risks

**What this spec uses from `foundation-auth`**

| Exists | Not built yet (its task) |
|--------|--------------------------|
| `requireAuth()`, `requireRole()`, `dashboardPath()`, `CurrentUser` in `@/lib/auth` | Login and logout (25 to 27) |
| `getTrustedIpAddress()`, `convertArabicDigits()` in `@/lib/security` | Account list with search and pages, `queries/users.ts` (28). The student picker and the link of 18.6 need it |
| `recordAuditLog()`, `AuditAction` in `@/lib/audit` | Deactivation of accounts, with its lock order (32) |
| `waitForKeys()` in `queries/rate-limits.ts` | Development seed (36) |
| `Button`, `Input`, `ErrorMessage`, `ConfirmDialog`, `Navigation`, `NavLink` | Playwright and its database (38), accessibility tests (40) |
| The three dashboards, `/403`, the scan test for permission checks | |
| Test helpers `next-mocks.ts` (cookies only, no `headers()`) and `no-secrets.ts` | |

**Changes to existing files**

- `AuditAction`, `recordAuditLogs`, `ConfirmDialog` with `children`, `Navigation` and `NavLink`, the scan test for permission checks, `next-mocks.ts` with `headers()`.
- The error table in the design of `foundation-auth` gets `auth.actionForbidden`, and its messages test one more row.
- `tests/integration/schema.test.ts`: new tables, indexes, foreign keys and enums. "Every date and time is `timestamptz(3)`" gets the exception for `date`. Its index query leaves out partial indexes, so these need their own test.
- `users.full_name` gets the Arabic collation, so the account list is sorted correctly too. The default order puts أحمد before إبراهيم. It needs PostgreSQL with ICU: check this with the hosting provider.
- `.kiro/steering/database.md`: the exception for calendar days.

**Risks**

| Risk | Answer |
|------|--------|
| Undo has many combinations | `planUndo` is pure. Property tests with random actions |
| Someone writes to these tables outside `runChange` | Unique indexes and checks still hold. A test searches `src/` for writes to these tables outside `academics/` and `db/queries/` |
| Node.js and PostgreSQL know different clock rules after a change by law | Only Node.js calculates days. The test against PostgreSQL shows a difference early |
| Prisma 7.10.1 prints a deprecation warning of `pg` when it loads relations inside a transaction | Harmless with the pinned versions. Check it when `pg` 9 comes |

**Build order for the tasks**

1. Schema, raw SQL, constraint tests
2. `calendar.ts`, `warnings.ts`, `change.ts` with the parallel tests
3. `rules.ts` and the loaders
4. Years, subjects, classes, class subjects, assignments with their pages
5. `planMain` and `addStudents`, the student picker, the class page
6. Leaving, mistake, undo
7. Transfer, single subjects, counted year
8. Year result, waiting list, placement
9. Recitation, teacher and student pages, access functions
10. End-to-end tests and the check of all criteria
