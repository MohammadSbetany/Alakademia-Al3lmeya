# Design Document

**Status:** approved, 2026-12-27. Requirements: [requirements.md](requirements.md) (141 criteria). Builds on [foundation-auth](../foundation-auth/design.md) (FA), [academic-structure](../academic-structure/design.md) (AS), [lectures-attendance](../lectures-attendance/design.md) (LA), [question-bank-exams](../question-bank-exams/design.md) (QE) and [exam-taking](../exam-taking/design.md) (ET).

Numbers such as 7.5 are criteria of the requirements. "§7" is a section of this document, "AS §7" one of that design. Code blocks were type-checked and run on PostgreSQL 16 with Prisma 7.10.1. §15 says what was tested and what was not. The changes for spec 2 are in [spec2-changes.md](spec2-changes.md).

## 1. Overview and key decisions

Only facts are stored: points of exams, entered grades, releases and decisions of admin. Every grade, average and result is calculated from them when somebody asks. So a stored grade can never be old, and past years are right after every change (7.7).

| # | Decision | Reason |
|---|----------|--------|
| D1 | No table with calculated grades | 2.7, 7.4 and 7.7 need nothing: there is no second value to update. Speed is enough (§15) |
| D2 | A grade is an exact fraction of two `BigInt`. One file rounds, `display.ts`, and it returns text | 5.3. Nobody can calculate with a rounded value, because it is not a number |
| D3 | An entered grade is a row that never changes. A change is a new row with the next number, clearing is a row without a value | The history of 13.4 and "nothing is deleted" (15.7) without a second table |
| D4 | An entered grade keeps the percentage of that moment | 5.2: 17 of 20 stays exactly 17/20, also after several changes |
| D5 | A release writes down the points of every exam that it uses (`USED`) | 3.7: a makeup exam or a new result after the release must not change the final grade by itself |
| D6 | The result of admin's decision "keep" is written down with its points (`KEPT`) | 7.6: the entry leaves the list, and comes back only when the result changes again |
| D7 | One frame, `withGradeEffects()`, around every change that can change a grade, also those of spec 6. It makes the change, compares all grades before and after, and takes everything back when warnings are not confirmed | W49 to W52 need no prediction. The dialog shows exactly what will be saved |
| D8 | Lock: the subject rows, as in QE. No new kind of lock | A change of a grade and a change of an exam already wait for each other. An offering has one subject |
| D9 | Automatic results run after the commit of the change, one transaction for the results and one for the moves of up to 50 students. When a group cannot be saved, each of its students is tried alone (§8.2) | 10.12 |
| D10 | Reasons for a stopped move are not stored. The lists calculate them | They are never old |
| D11 | One file, `student-view.ts`, makes everything that a student gets. It returns texts | 14.5. The question "does the student see this change" (W49) uses the same function, so the two can never differ |
| D12 | "Results released" and "visible to this student" come only from QE §7.1, through ET | One definition for all specs |
| D13 | Activities and recitations use the form and `planBulk` of LA §7.4 | LA was made for it |

**Files**

```
src/lib/grades/
├── index.ts            # Public API
├── fraction.ts         # Exact numbers. Pure
├── display.ts          # Rounding, reading an entered number. Pure
├── subject.ts          # Types of the facts, grade in use, subject grade, list of 7.5. Pure
├── averages.ts         # Semester, year, overall. Pure
├── situation.ts        # Requirement 10: who passed, who waits. Pure
├── student-view.ts     # Everything for a student. Pure
├── staff-view.ts       # Rows for a teacher and for admin. Pure
├── locks.ts            # lockSubjects. Its own file, so that effects.ts and operations.ts do not import each other
├── effects.ts          # The frame of D7
├── operations.ts       # Percentages, pass mark, admin grade, release, decisions
├── activities.ts       # saveActivities
├── automatic.ts        # settleStudents, placeAutomatically
└── recitations.ts      # Semester recitation, required hizb
src/lib/db/queries/
├── grade-facts.ts      # The only reader of the grade tables for a calculation
├── grade-changes.ts    # The locks and every write of the grade tables
├── student-grades.ts   # The two pages of the student. Student pages import only this one
├── grade-lists.ts      # Lists of admin and dashboard numbers
└── grade-pages.ts      # History, release page, recitation pages
src/app/api/offerings/[id]/activities/route.ts
src/app/api/classes/[id]/semester-recitations/route.ts
src/app/actions/{grades,grade-release,semester-recitations}.ts
src/components/grades/  # GradeCard, PartsList, GradesTable, PercentagesForm, ActivitiesForm, GradeChanges, ReleaseList
```

`index.ts` does not export operations: browser code may import the pure functions.

## 2. Data model

### 2.1 Prisma schema

Changed models. The back relations are in `prisma/schema.prisma`.

```prisma
model AcademicYear {
  passMark Int @default(60) @map("pass_mark") @db.SmallInt // 1 to 100. A new year copies it from the year before (5.8)
}
model Offering {
  activitiesPercentage Decimal @default(20) @map("activities_percentage") @db.Decimal(5, 2) // 0 to 100
}
model Enrollment {
  @@unique([id, offeringId]) // Target for the grades: an exam always belongs to the offering of the enrollment
}
model Exam {
  @@unique([id, offeringId]) // Target for the grades
}
```

New models:

```prisma
// ---- grades. Only facts are stored. Every grade, average and result is calculated from them (§3) ----

/// An activities grade (exam_id is null), or an admin grade of an exam. Never updated: a change is a new row, so the table is also the history
model EnteredGrade {
  id           String   @id @default(uuid()) @db.Uuid
  enrollmentId String   @map("enrollment_id") @db.Uuid
  offeringId   String   @map("offering_id") @db.Uuid
  examId       String?  @map("exam_id") @db.Uuid
  number       Int // 1, 2, 3… for this part. The highest one counts
  value        Decimal? @db.Decimal(5, 2) // Null: cleared or removed
  outOf        Decimal  @map("out_of") @db.Decimal(5, 2) // The percentage at the time of entry (5.2)
  savedById    String   @map("saved_by_id") @db.Uuid
  savedAt      DateTime @map("saved_at") @db.Timestamptz(3)

  enrollment Enrollment @relation(fields: [enrollmentId, offeringId], references: [id, offeringId], onDelete: Restrict)
  offering   Offering   @relation(fields: [offeringId], references: [id], onDelete: Restrict)
  exam       Exam?      @relation(fields: [examId, offeringId], references: [id, offeringId], onDelete: Restrict)
  savedBy    User       @relation(fields: [savedById], references: [id], onDelete: Restrict)

  @@unique([enrollmentId, examId, number]) // The activities have their own index in SQL
  @@index([examId])
  @@map("entered_grades")
}

enum ExamDecision {
  USED // A final grade uses exactly these points, whatever the attempt gives later (3.7)
  KEPT // Admin saw this result and did not use it (7.6)
}

/// Never updated. The points are stored exactly, not rounded
model ExamResultDecision {
  id           String       @id @default(uuid()) @db.Uuid
  enrollmentId String       @map("enrollment_id") @db.Uuid
  offeringId   String       @map("offering_id") @db.Uuid
  examId       String       @map("exam_id") @db.Uuid
  number       Int
  kind         ExamDecision
  attemptId    String?      @map("attempt_id") @db.Uuid // Null: nothing submitted, or moved
  movedFromId  String?      @map("moved_from_id") @db.Uuid // The old enrollment, for a moved grade (8.1)
  points       Decimal      @db.Decimal(7, 2) // For a moved admin grade: its value
  total        Decimal      @db.Decimal(7, 2) // and its percentage at the time of entry
  decidedById  String       @map("decided_by_id") @db.Uuid
  decidedAt    DateTime     @map("decided_at") @db.Timestamptz(3)

  enrollment Enrollment   @relation("DecisionEnrollment", fields: [enrollmentId, offeringId], references: [id, offeringId], onDelete: Restrict)
  offering   Offering     @relation(fields: [offeringId], references: [id], onDelete: Restrict)
  exam       Exam         @relation(fields: [examId, offeringId], references: [id, offeringId], onDelete: Restrict)
  attempt    ExamAttempt? @relation(fields: [attemptId, examId], references: [id, examId], onDelete: Restrict)
  movedFrom  Enrollment?  @relation("DecisionMovedFrom", fields: [movedFromId], references: [id], onDelete: Restrict)
  decidedBy  User         @relation(fields: [decidedById], references: [id], onDelete: Restrict)

  @@unique([enrollmentId, examId, number])
  @@index([examId])
  @@map("exam_result_decisions")
}

model GradeRelease {
  id           String    @id @default(uuid()) @db.Uuid
  enrollmentId String    @map("enrollment_id") @db.Uuid
  releasedAt   DateTime  @map("released_at") @db.Timestamptz(3)
  releasedById String    @map("released_by_id") @db.Uuid
  endedAt      DateTime? @map("ended_at") @db.Timestamptz(3)
  endedById    String?   @map("ended_by_id") @db.Uuid

  enrollment Enrollment @relation(fields: [enrollmentId], references: [id], onDelete: Restrict)
  releasedBy User       @relation("ReleaseAdmin", fields: [releasedById], references: [id], onDelete: Restrict)
  endedBy    User?      @relation("ReleaseEnder", fields: [endedById], references: [id], onDelete: Restrict)

  @@index([enrollmentId])
  @@map("grade_releases")
}

model RequiredHizb {
  studyYear   Int      @map("study_year") @db.SmallInt
  semester    Semester
  numbers     Int[]    @db.SmallInt // Sorted, 1 to 60
  updatedById String   @map("updated_by_id") @db.Uuid
  updatedAt   DateTime @map("updated_at") @db.Timestamptz(3)

  updatedBy User @relation(fields: [updatedById], references: [id], onDelete: Restrict)

  @@id([studyYear, semester])
  @@map("required_hizb")
}

/// تسميع الحزب. Never used in a grade or a move (11.11)
model SemesterRecitation {
  id             String           @id @default(uuid()) @db.Uuid
  studentId      String           @map("student_id") @db.Uuid
  academicYearId String           @map("academic_year_id") @db.Uuid
  semester       Semester
  classId        String           @map("class_id") @db.Uuid // The main class in that semester
  studyYear      Int              @map("study_year") @db.SmallInt
  hizbNumbers    Int[]            @map("hizb_numbers") @db.SmallInt // Copied from required_hizb (11.4)
  result         RecitationResult
  recitedOn      DateTime         @map("recited_on") @db.Date
  recordedById   String           @map("recorded_by_id") @db.Uuid
  createdAt      DateTime         @map("created_at") @db.Timestamptz(3)
  updatedAt      DateTime         @updatedAt @map("updated_at") @db.Timestamptz(3)
  cancelledAt    DateTime?        @map("cancelled_at") @db.Timestamptz(3)

  student      User                       @relation("SemesterRecitationStudent", fields: [studentId], references: [id], onDelete: Restrict)
  academicYear AcademicYear               @relation(fields: [academicYearId], references: [id], onDelete: Restrict)
  class        Class                      @relation(fields: [classId], references: [id], onDelete: Restrict)
  recordedBy   User                       @relation("SemesterRecitationRecorder", fields: [recordedById], references: [id], onDelete: Restrict)
  changes      SemesterRecitationChange[]

  @@index([studentId])
  @@index([classId])
  @@map("semester_recitations")
}

model SemesterRecitationChange {
  id           String           @id @default(uuid()) @db.Uuid
  recitationId String           @map("recitation_id") @db.Uuid
  oldResult    RecitationResult @map("old_result")
  oldRecitedOn DateTime         @map("old_recited_on") @db.Date
  cancelled    Boolean
  changedById  String           @map("changed_by_id") @db.Uuid
  createdAt    DateTime         @map("created_at") @db.Timestamptz(3)

  recitation SemesterRecitation @relation(fields: [recitationId], references: [id], onDelete: Restrict)
  changedBy  User               @relation(fields: [changedById], references: [id], onDelete: Restrict)

  @@index([recitationId])
  @@map("semester_recitation_changes")
}
```

### 2.2 Raw SQL

The generated migration `20261227160000_grades` creates the tables. The second one, `20261227160100_grades_rules`, adds what Prisma cannot say:

```sql
-- 1. Duplicates that must be impossible, also for parallel requests
CREATE UNIQUE INDEX entered_grades_activities ON entered_grades (enrollment_id, number) WHERE exam_id IS NULL;
CREATE UNIQUE INDEX grade_releases_one_open ON grade_releases (enrollment_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX semester_recitations_one ON semester_recitations (student_id, academic_year_id, semester) WHERE cancelled_at IS NULL;

-- 2. Values. Prisma leaves its lists nullable, and a check accepts NULL
ALTER TABLE required_hizb ALTER numbers SET NOT NULL;
ALTER TABLE semester_recitations ALTER hizb_numbers SET NOT NULL;
ALTER TABLE academic_years ADD CONSTRAINT academic_years_pass_mark CHECK (pass_mark BETWEEN 1 AND 100);
ALTER TABLE offerings ADD CONSTRAINT offerings_activities_percentage CHECK (activities_percentage BETWEEN 0 AND 100);
ALTER TABLE entered_grades ADD CONSTRAINT entered_grades_values
  CHECK (number >= 1 AND out_of > 0 AND out_of <= 100 AND (value IS NULL OR value BETWEEN 0 AND out_of));
ALTER TABLE exam_result_decisions ADD CONSTRAINT exam_result_decisions_values
  CHECK (number >= 1 AND total > 0 AND points BETWEEN 0 AND total AND (attempt_id IS NULL OR moved_from_id IS NULL)
    AND (attempt_id IS NOT NULL OR moved_from_id IS NOT NULL OR points = 0));
ALTER TABLE grade_releases ADD CONSTRAINT grade_releases_end
  CHECK ((ended_at IS NULL) = (ended_by_id IS NULL));
ALTER TABLE required_hizb ADD CONSTRAINT required_hizb_values
  CHECK (study_year BETWEEN 1 AND 4 AND cardinality(numbers) BETWEEN 1 AND 60 AND 1 <= ALL (numbers) AND 60 >= ALL (numbers)
    AND array_position(numbers, NULL) IS NULL);
ALTER TABLE semester_recitations ADD CONSTRAINT semester_recitations_values
  CHECK (study_year BETWEEN 1 AND 4 AND cardinality(hizb_numbers) BETWEEN 1 AND 60 AND 1 <= ALL (hizb_numbers) AND 60 >= ALL (hizb_numbers)
    AND array_position(hizb_numbers, NULL) IS NULL);

-- 3. Nothing is deleted (15.7). The function exists since academic-structure
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['entered_grades', 'exam_result_decisions', 'grade_releases', 'required_hizb', 'semester_recitations', 'semester_recitation_changes'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_delete BEFORE DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
    EXECUTE format('CREATE TRIGGER refuse_truncate BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['entered_grades', 'exam_result_decisions', 'semester_recitation_changes'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_update BEFORE UPDATE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
END;
$$;
-- A release can only end, once
CREATE TRIGGER refuse_change BEFORE UPDATE ON grade_releases FOR EACH ROW
  WHEN (OLD.ended_at IS NOT NULL OR (NEW.id, NEW.enrollment_id, NEW.released_at, NEW.released_by_id) IS DISTINCT FROM (OLD.id, OLD.enrollment_id, OLD.released_at, OLD.released_by_id))
  EXECUTE FUNCTION refuse_history_change();
-- A cancelled recitation stays cancelled, and it never moves to another student, semester or class
CREATE TRIGGER refuse_change BEFORE UPDATE ON semester_recitations FOR EACH ROW
  WHEN (OLD.cancelled_at IS NOT NULL OR (NEW.id, NEW.student_id, NEW.academic_year_id, NEW.semester, NEW.class_id, NEW.study_year, NEW.hizb_numbers, NEW.created_at)
    IS DISTINCT FROM (OLD.id, OLD.student_id, OLD.academic_year_id, OLD.semester, OLD.class_id, OLD.study_year, OLD.hizb_numbers, OLD.created_at))
  EXECUTE FUNCTION refuse_history_change();
```

### 2.3 Notes

- **One activities grade per enrollment** (4.1) is the row with the highest number and without an exam. Two requests that saved the same number at once would break the unique index; the lock of §6 prevents that before.
- `offering_id` stands twice, in the enrollment and in the row, so that the foreign keys refuse a grade in an exam of another offering.
- `points` and `total` of a decision are copies on purpose: they must stay when the attempt gets other points.
- A `USED` row without a source is the 0 of 3.1 order 4. `attempt_id` and `moved_from_id` are then both empty.
- There is no check that a release ends after it starts: two servers can have slightly different clocks.
- `semester_recitations` can be updated by admin; every old value goes into `semester_recitation_changes` first (11.9).
- The 20% of the activities is the default of the column, beside `createOfficialExams()` of QE (2.1). `insertYear` of AS copies `pass_mark` from the academic year with the latest earlier start (5.8).
- No index beyond those above: every reader starts from enrollments, and all lists were fast enough with 15,050 of them (§15). After a large import, `ANALYZE` is needed; without it the lists took 8 times longer.

## 3. Calculation

### 3.1 Exact numbers

```typescript
export type Fraction = { readonly n: bigint; readonly d: bigint }

const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b))
function make(n: bigint, d: bigint): Fraction {
  if (d === 0n) throw new RangeError('Division by zero')
  const g = gcd(n, d) || 1n, sign = d < 0n ? -1n : 1n
  return { n: (sign * n) / g, d: (sign * d) / g }
}
export const ZERO: Fraction = { n: 0n, d: 1n }
export const whole = (n: number): Fraction => ({ n: BigInt(n), d: 1n })

/** From the text of a decimal, as PostgreSQL and Prisma give it. Never from a JavaScript number with decimals */
export function decimal(text: string): Fraction {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text)
  if (!m) throw new TypeError('Not a decimal')
  const digits = m[3] ?? ''
  return make(BigInt(`${m[1]}${m[2]}${digits}`), 10n ** BigInt(digits.length))
}
export const add = (a: Fraction, b: Fraction) => make(a.n * b.d + b.n * a.d, a.d * b.d)
export const times = (a: Fraction, b: Fraction) => make(a.n * b.n, a.d * b.d)
export const over = (a: Fraction, b: Fraction) => make(a.n * b.d, a.d * b.n)
export const compare = (a: Fraction, b: Fraction) => { const x = a.n * b.d - b.n * a.d; return x < 0n ? -1 : x > 0n ? 1 : 0 }
export const equal = (a: Fraction, b: Fraction) => a.n === b.n && a.d === b.d
export const sum = (all: Fraction[]) => all.reduce(add, ZERO)
/** Null for an empty list: there is no average, and never a 0 */
export const average = (all: Fraction[]) => (all.length === 0 ? null : over(sum(all), whole(all.length)))
/** The same number always gives the same text, for example '51/2'. To compare what a page showed */
export const keyOf = (a: Fraction) => `${a.n}/${a.d}`
```

PostgreSQL gives every decimal as text, `decimal()` reads it. A JavaScript number with decimals never appears.

### 3.2 The facts

`loadFacts(tx, enrollmentIds, now)` in `grade-facts.ts` loads everything that these enrollments depend on, also the old enrollments of a transfer, with a fixed number of queries. The results of exams come from ET, for a list of pairs of exam and student (§19).

```typescript
export type ExamFact = {
  id: string; type: ExamType; name: string | null; percentage: Fraction
  published: boolean; released: boolean
  /** The day in Hebron on which it ends or ended */
  endDay: Day | null
}
export type OfferingFact = {
  id: string; subjectId: string; subject: string; semester: Semester; yearId: string; yearStart: Day; semesterEnd: Day; passMark: number
  activities: Fraction
  /** Midterm, final, additional ones. Not cancelled ones and never a demo exam */
  exams: ExamFact[]
}
/** From exam-taking: the attempt that counts */
export type ResultFact = { kind: 'RESULT' | 'NO_SUBMISSION' | 'RUNNING'; attemptId: string | null; points: Fraction | null; total: Fraction; visible: boolean }
export type Entered = { value: Fraction | null; outOf: Fraction; savedAt: Date; savedById: string; number: number }
export type Decision = { kind: 'USED' | 'KEPT'; attemptId: string | null; movedFromId: string | null; points: Fraction; total: Fraction; number: number }
export type EnrollmentFact = {
  id: string; studentId: string; offering: OfferingFact; membershipId: string; classId: string; className: string
  startedOn: Day; endedOn: Day | null; endKind: EndKind | null; mistake: boolean; createdAt: Date
  transferredFrom: EnrollmentFact | null; transferredTo: boolean
  /** By the ID of the exam. The activities: ACTIVITIES */
  entered: Map<string, Entered>
  used: Map<string, Decision>; kept: Map<string, Decision>
  results: Map<string, ResultFact>
  /** The exams in which the student has a makeup exam that has not ended */
  openMakeups: string[]
  releasedAt: Date | null
}
```

`transferredTo`: the enrollment ended, and the same action started the linked one, whose membership is no mistake. After an undone transfer the link stays in the database (AS 12.1), so the link alone is not enough: a student who then leaves would see "انتقلت علامات هذه المادة" instead of the grades of 8.9.

Demo exams and cancelled exams are never in `exams` (2.10, 9.12). A cancelled exam keeps its rows, so a restored exam has its grades again.

### 3.3 The grade in use

```typescript
function own(e: EnrollmentFact, part: Part): PartGrade | null {
  const entered = e.entered.get(part.key)
  if (!entered?.value) return null
  const visible = part.exam ? part.exam.released && e.results.get(part.key)?.visible !== false : false
  return {
    source: part.exam ? 'ADMIN' : 'ACTIVITIES', points: entered.value, total: entered.outOf,
    attemptId: null, movedFromId: null, missing: false, shown: visible,
  }
}

/** Orders 2 to 5 of 3.1 */
export function resultNow(e: EnrollmentFact, part: Part): PartGrade | null {
  const r = part.exam ? e.results.get(part.key) : undefined
  const usable = r !== undefined && r.visible && compare(r.total, ZERO) > 0 // 5.1: without points there is no grade
  if (usable && r.kind === 'RESULT') {
    return { source: 'RESULT', points: r.points!, total: r.total, attemptId: r.attemptId, movedFromId: null, missing: false, shown: true }
  }
  const moved = movedGrade(e, part)
  if (moved) return moved
  const endDay = part.exam?.endDay
  if (movedIsAwaited(e, part)) return null
  if (usable && r.kind === 'NO_SUBMISSION' && endDay && e.startedOn <= endDay && !(e.endedOn && e.endedOn < endDay)) {
    return { source: 'ZERO', points: ZERO, total: r.total, attemptId: null, movedFromId: null, missing: true, shown: true }
  }
  return null
}

/** Requirement 8.1 to 8.4 */
function movedGrade(e: EnrollmentFact, part: Part): PartGrade | null {
  const old = e.transferredFrom
  if (!old || old.mistake || part.type === 'ADDITIONAL') return null
  const oldPart = partsOf(old.offering).find((p) => p.type === part.type)
  const grade = oldPart && gradeInUse(old, oldPart)
  if (!grade) return null
  if (grade.missing && !(part.exam?.endDay && part.exam.endDay < e.startedOn)) return null // 8.2
  return { ...grade, source: 'MOVED', attemptId: null, movedFromId: old.id }
}

/** 3.1. While the release is open, an exam counts with the points that were written down (3.7) */
export function gradeInUse(e: EnrollmentFact, part: Part): PartGrade | null {
  const entered = own(e, part)
  if (entered) return entered
  const used = e.releasedAt && part.exam ? e.used.get(part.key) : undefined
  if (!used || !counts(part)) return resultNow(e, part)
  const { attemptId, movedFromId, points, total } = used
  return {
    source: movedFromId ? 'MOVED' : attemptId ? 'RESULT' : 'ZERO', points, total, attemptId, movedFromId,
    missing: !attemptId && !movedFromId, shown: e.results.get(part.key)?.visible ?? false,
  }
}

/** 5.1 and 5.2 */
export const worth = (g: Pick<PartGrade, 'points' | 'total'>, percentage: Fraction) => times(over(g.points, g.total), percentage)
```

- `RUNNING`, not released, or hidden by an own makeup exam: `visible` is false, and orders 2 and 4 give nothing (3.3).
- `movedIsAwaited()`: the student submitted the exam in the old class and may not see the result yet, or still has a makeup exam there. Then the exam of the new class gives no 0 (3.3). Before this rule, a transferred student saw a wrong 0 until the old class got its results, and a correction of the old exam in that time took the moved grade out of a final grade and put the 0 in its place.
- The first grade that exists wins (3.1). A missing activities grade gives null, never 0 (3.4).
- A transfer can follow a transfer: `movedGrade()` asks `gradeInUse()` of the old enrollment, and that one its own old enrollment (8.1). A moved 0 counts only when the exam of the new offering ended before the transfer (8.2). Additional exams do not move (8.3), and nothing comes from a membership marked as a mistake (8.10).
- An undone transfer reopens the old enrollment, which still has its own rows. The rows of the new one stay as history (8.7). Its link stays in the database, but `transferredFrom` is null, because the two enrollments do not share the action of the transfer any more. Otherwise the class of the undone transfer, which the student has left, would show the moved activities by 8.9 while they are still hidden in the old class. A shared offering keeps the enrollment and so all grades (8.6). When the undo itself is undone, `renewTransfers()` gives both enrollments the same action again, so the grades move again.
- The mark "أُضيف بالخطأ" on the old class takes the moved grades out of the new one (8.10). Exams of a final grade are written down, but activities are not, so the final grade would lose this part. `markAddedByMistake` runs in `withGradeEffects()`: the release ends after W51 (7.3). `undoMembership` does the same for an enrollment that stays open while its old one is open again.

### 3.4 Subject grade

```typescript
export type GradedPart = Part & { grade: PartGrade | null; worth: Fraction | null }
export type SubjectGrade = {
  /** All parts, also those with 0% */
  parts: GradedPart[]
  /** Of all parts that count */
  total: Fraction
  /** Of the parts that have a grade */
  value: Fraction; of: Fraction
  missing: GradedPart[]
  complete: boolean; final: boolean
  /** Only of a final grade (5.4, 5.7) */
  passed: boolean | null
}
export function subjectGrade(e: EnrollmentFact): SubjectGrade {
  const parts = partsOf(e.offering).map((p) => {
    const grade = gradeInUse(e, p)
    return { ...p, grade, worth: grade && worth(grade, p.percentage) }
  })
  const counting = parts.filter(counts), graded = counting.filter((p) => p.grade)
  const value = sum(graded.map((p) => p.worth!))
  const complete = counting.length > 0 && graded.length === counting.length
  const final = complete && e.releasedAt !== null && !e.endedOn && !e.mistake
  return {
    parts, total: sum(counting.map((p) => p.percentage)), value, of: sum(graded.map((p) => p.percentage)),
    missing: counting.filter((p) => !p.grade), complete, final,
    passed: final ? compare(value, whole(e.offering.passMark)) >= 0 : null,
  }
}
```

A part with 0% stays in `parts`, for the pages, and is not in the sum (2.6).

### 3.5 Averages

`averages.ts` works on the student of AS (`StudentState`) and the facts:

1. Take the enrollments that did not end early and are not a mistake, by subject.
2. The final grade of the latest semester counts, then the enrollment that was created last (9.1). A repeat without a final grade does not replace the older one (9.3).
3. The place is the counted study year of AS and the semester of 9.2: for a repeat the semester of the first completed enrollment, for a left-out subject the semester in which the class had it.
4. Subjects without a final grade and left-out subjects count in "[count] من [total]", not in the average (9.6).
5. Year = average of its semesters, overall = average of the finished years (9.5, 9.8, 9.9). A year is finished with the conditions of 9.7; a single subject of a year that the student did not study in the site never finishes it (9.11).
6. "Latest year result" (9.7) is the one of the later academic year, then of the membership that was opened last: admin may add an older class later. For a left-out subject, the class that has it now gives the semester; when no class has it any more, the first one that had it.

```typescript
export function studentGrades(s: StudentState, facts: EnrollmentFact[], today: Day): StudentGrades {
  const rows = subjectRows(s, facts, today)
  const years = [...new Set(rows.map((r) => r.slot.studyYear))].sort().map((studyYear): YearGrade => {
    const semesters = (['FIRST', 'SECOND'] as const).flatMap((semester): SemesterGrade[] => {
      const subjects = rows.filter((r) => r.slot.studyYear === studyYear && r.slot.semester === semester).map((r) => r.row)
      if (subjects.length === 0) return []
      const values = subjects.flatMap((r) => (r.counting ? [r.counting.grade.value] : []))
      return [{ semester, subjects, count: values.length, total: subjects.length, value: average(values), partial: values.length < subjects.length }]
    })
    const finished = passedYear(s, studyYear) && semesters.every((x) => !x.partial)
    return {
      studyYear, semesters, finished, value: average(semesters.flatMap((x) => (x.value ? [x.value] : []))),
      onlySemester: finished && semesters.length === 1 ? semesters[0].semester : null,
    }
  })
  const finished = years.filter((y) => y.finished)
  return { years, overall: average(finished.map((y) => y.value!)), finishedYears: finished.map((y) => y.studyYear) }
}
```

### 3.6 Rounding

Only here, at the very end, and only for a text:

```typescript
export function exactText(value: string): string {
  return value.includes('.') ? value.replace(/\.?0+$/, '') : value
}
/** A value with at most 2 decimals, such as a percentage */
export function hundredths(value: Fraction): string {
  const h = (value.n * 100n) / value.d, rest = String(h % 100n).padStart(2, '0')
  return exactText(`${h / 100n}.${rest}`)
}

/**
 * One decimal, halves up. Down instead, when the exact grade is below its maximum or the pass mark
 * and the rounded one would not be. A full grade looks exactly like its maximum
 */
export function gradeText(grade: Fraction, max: Fraction, passMark: number | null = null): string {
  if (compare(grade, max) === 0) return hundredths(max)
  const down = (grade.n * 10n) / grade.d
  let tenths = (grade.n * 20n + grade.d) / (grade.d * 2n)
  for (const limit of [max, ...(passMark === null ? [] : [whole(passMark)])]) {
    if (compare(grade, limit) < 0 && compare({ n: tenths, d: 10n }, limit) >= 0) tenths = down
  }
  return exactText(`${tenths / 10n}.${tenths % 10n}`)
}
```

- 5.6 rounds down when only the rounding would reach the pass mark or the maximum: 59.96 is shown as 59.9.
- A pass mark of 60 is compared with the exact grade, so exactly 60 passes and 59.96 does not (5.4).
- A full grade looks like its maximum, also when that has two decimals: 12.25 of 12.25.
- Averages have the limit 100 and no pass mark (9.12).
- A total other than 100 is shown as "[grade] من [total]" (5.5).

`readNumber()` in the same file reads what a person typed: digits ٠١٢٣ and 0123, the signs ".", "," and "٫", at most 2 decimals, not above the maximum (2.3, 4.3, 4.4). Undefined means "not valid", null means "empty", so an empty field is never 0 (4.5).

### 3.7 Proof

- The 12 examples of 5.11 are tests.
- A second program in another language (`second_calculation.py`, Python with its own fractions) reads the tables itself and knows nothing of the first one. 2 × 2,000 random students with transfers, repeats, left-out subjects, makeup exams, corrections, 0%, totals beside 100, admin grades and ended releases: 61,960 subject grades, about 34,000 of them final, 624 overall grades, all averages, texts, waiting results and situations of Requirement 10. **No difference.**
- In an earlier run the comparison found 4 differences. The second program had rounded an average above 100 wrongly. So it does find mistakes.

## 4. Final grades and results that wait

**Final** = open release, not ended early, not a mistake, and every part with a percentage above 0 has a grade. The label and ناجح or لم ينجح exist only then (5.4, 5.7).

**While the release is open**, an exam counts with its `USED` row, also when the attempt has other points now. Order: admin grade, `USED` row, then the live result. The last one happens only when a part had no row, for example because its percentage was 0 at the release and admin changed it later: the frame of §5 writes the row in that same change.

**The list of 7.5** is calculated:

```typescript
/** The grades of an old class still count in the new one (8.1), so its results still need a decision */
export const countsNowhere = (e: EnrollmentFact) => e.mistake || (e.endedOn !== null && !e.transferredTo)
/** 7.5: a result that arrived or changed beside an admin grade or a final grade, and that admin has not decided about */
export type PendingResult = { enrollment: EnrollmentFact; part: Part; inUse: PartGrade | null; result: PartGrade }
export function pendingResults(e: EnrollmentFact): PendingResult[] {
  if (countsNowhere(e)) return []
  return partsOf(e.offering).flatMap((part) => {
    if (!part.exam || (e.endedOn && part.type === 'ADDITIONAL')) return [] // 8.3
    const admin = own(e, part), result = resultNow(e, part)
    if (!result || (!admin && (!e.releasedAt || !counts(part)))) return []
    if (admin ? result.missing : samePoints(e.used.get(part.key), result)) return []
    if (samePoints(e.kept.get(part.key), result)) return []
    return [{ enrollment: e, part, inUse: gradeInUse(e, part), result }]
  })
}
export const samePoints = (a: Pick<PartGrade, 'points' | 'total' | 'attemptId' | 'movedFromId'> | undefined, b: typeof a) =>
  !!a && !!b && a.attemptId === b.attemptId && a.movedFromId === b.movedFromId && equal(a.points, b.points) && equal(a.total, b.total)
```

- An admin grade over a result that is already visible writes a `KEPT` row for it: admin saw that result on the page, so it is no news. A later correction of the exam brings it to the list.
- After a transfer, a result of the old class waits there: its final grade or admin grade is what the new class takes (8.1). So the old enrollment stays on the list, with its old class. A decision changes the moved grade too, with W49 to W52. An additional exam does not move (8.3), so it is not on it.
- A missing submission beside an admin grade is not on the list, because it is no result.
- `waitingResults()` lets SQL find the candidates: another attempt than in the last decision, a correction after it that changes the points, another total, or a transfer. So every correction after the start must set `exams.corrected_at`.
- An exam that is not a part any more (0%) is on the list only when it has an admin grade.

## 5. Effects of a change

### 5.1 The frame

Every change of a grade after the locks (§6) runs in `withGradeEffects(c, scope, options, change)`:

0. Refuse every role but admin with an exception: the warnings have names and grades of other students.
1. Load the facts of the scope: every enrollment of the offering, or of the academic year for a new pass mark, or one enrollment, and always the enrollments that a transfer took from them.
2. Make the change.
3. Load the facts again, with the same moment as in step 1. Otherwise an exam whose results come out in between looks like an effect of this change.
4. For released enrollments, old ones before those that take from them: write new `USED` points for the exams in `refresh`, that is the exam that this change is about. Other exams keep theirs (3.7). More rules:
   - With `recalculated` (percentages, corrected exams), another attempt or a moved grade than the one in `USED` is not taken: it goes on waiting on the list of 7.5 until admin decides (7.6). Only when the moved grade in use is gone, for example because the exam of the old class was cancelled, the next source counts.
   - A moved grade that follows its old exam stays the moved grade, also when an own result waits.
   - A part that had 0% or was cancelled, and counts now, takes the present result. An old `USED` row can be from an earlier release.
   - Nothing is written for a release that ends in the same change.
5. A released grade with a missing part ends its release (7.3).
6. Compare before and after. Build W49 to W52. Not confirmed: return the warnings, and `runChange()` rolls everything back, also step 2.
7. Write the audit entries, the `USED` rows and the ended releases.
8. After the commit, check Requirement 10 for students whose grade became final or partial, or whose result changed between ناجح and لم ينجح (7.9).

For a student with an own makeup exam that is still open, the live result is hidden, and step 4 keeps the old points: "a final grade SHALL stay as it was" (3.3). The same holds for a moved grade while a makeup exam hides it in the old class.

### 5.2 The warnings

| Code | When |
|------|------|
| W46 to W48, W56 | Release only. Grouped by offering, so that admin sees which one. W48 or W56 once for each exam: W56 for a draft. Nobody can take a draft, so no results will come, and the grades were entered by hand (3.5) or moved. The text says to leave the draft: cancelling it would take its percentage out of the grade (2.10) |
| W49 | The text that a student sees changes: calculated with `studentSubject()` before and after. With the names and both grades (1.3) |
| W50 | The grade is final before and after, and ناجح changes |
| W51 | The grade was final and is not any more |
| W52 | A final grade changes, and the main class of that academic year has a year result. One group for each student |
| W53, W54 | Admin records a year result by hand (§8.5) |

W49 to W51 count students, not enrollments. The dialog, the fingerprints and the confirmation are those of AS §5.3; nothing is new there (1.1). A confirmed list with other grades than the present ones has another fingerprint, so the dialog comes again.

### 5.3 Who uses it

| Operation | `refresh` | Entry for each final grade |
|-----------|-----------|----------------------------|
| `changePercentages` | - | `subject_grade_recalculated` |
| `changePassMark` | - | -, only `pass_mark_changed` |
| `saveAdminGrade`, `decideResult` | this exam | - |
| `fillWithZero`, only W49 | - | - |
| `endRelease`, without W49 (6.10) | - | `subject_grade_release_ended` |
| Spec 6: `createExam`, `addQuestions`, `copyQuestions`, `addNewQuestion`, `removeQuestion`, `setPoints`, `correctQuestion`, `cancelExam`, `restoreExam`, `unpublishExam`, `updateExam` | this exam | `subject_grade_recalculated` |
| Spec 6: `giveMakeups`, `changeMakeup`, `withdrawMakeup` | the first two none, `withdrawMakeup` this exam | `subject_grade_recalculated` |

Every operation that makes a final grade partial also writes `subject_grade_release_ended`, also for the open release of a student who left. In the same way `subject_grade_recalculated` is written for the open release of a student who left or was added by mistake, with the grade that the release has: undoing this brings the final grade back, and it must fit the audit log.

Spec 6 calls it through `withExamEffects()` in its own file `exams/effects.ts`, in place of `stopFor()`. Not in `access.ts`: the student side imports that file, and must never reach the grades. The warnings of spec 6 and W49 to W52 are one dialog. A demo exam has only the warnings of spec 6.

A teacher never comes into the frame. For a teacher `withExamEffects()` does what `stopFor()` did: W35 stops a change of the content after the release, before a grade that a student sees could change.

`unpublishExam` is not in the list of QE §8.7, but it is needed: an exam that nobody started and whose results are released gave every student a 0. Back to a draft, this 0 disappears. It has no W35, so a teacher can do this too (QE 9.8). When a final grade of the offering uses these results, only admin may do it (7.1): a teacher gets the text of 4.11, without a name or a grade.

```typescript
export async function withExamEffects<T, Other extends { success: false } = never>(
  c: Change, exam: { id: string; offeringId: string; type: string }, options: { groups?: WarningGroup[]; confirmed: string[]; released?: boolean; keepsFinal?: boolean },
  change: () => Promise<Outcome<T> | Other>, log: (groups: WarningGroup[], saved: T) => Promise<void>
): Promise<Outcome<T> | Other>
```

`released: false` compares nothing: no grade uses the results of an exam before their release (3.3). Every change that adds and takes away no part sends it. Only `createExam`, `cancelExam` and `restoreExam` always compare, because they change the total. Without this, every preparation of an exam holds the lock of the subject longer: the test with 1,200 mixed changes then reached its limit of 30 s on a busy computer.

`log` writes the audit entry of the exam. It gets the warnings about the whole action; W52 is about one student and is only in the entry of that student. `logExam()` takes the names out of W49 (`withoutNames()`).

`updateExam` was missing here, and it can change a grade: when admin moves the end of a released exam, a student who came after the old end gets a 0 (3.2). It has W30 and now W49 too.

The three operations of makeup exams were missing too. After the release of the results, a makeup exam hides the grade of its student until it ends (QE 12.3), and withdrawing it brings another result back. The student sees this in a partial grade, so admin gets W49 with both grades (1.2, 1.3). A final grade stays (3.3, 3.7): `keepsFinal` refreshes nothing. After a withdrawal the result that counts now waits on the list of 7.5; only when there is none, the part has no grade and the release ends with W51 (7.3). In the new class of a transfer, a moved grade follows at once, as after a correction, with W49 to W52.

These operations of spec 6 have no frame: `publishExam` (its end is still to come), `moveQuestion` and `refreshQuestion` (only before the first start), and `rejectRequest`: it changes no grade, but when it was the last thing that the exam waited for, the results come out, as they do by time. The same is true for a makeup exam that is withdrawn before the release of the results. A test (`tests/unit/grades/writes.test.ts`) finds a new operation that writes without the frame.

## 6. Concurrency

### 6.1 Locks

| Change | Locks, in this order |
|--------|----------------------|
| Grades, percentages, release, decisions, activities | user row (AS §6.1) → subject rows `FOR NO KEY UPDATE`, in the order of their IDs |
| Exams (QE §6.1) | user row → subject row → exam row |
| Automatic results | `academic-structure` → subject rows of the students of the group `FOR SHARE`, in the order of their IDs |
| Automatic moves | `academic-structure` only: they read no grade |
| Changes of AS | `academic-structure` only |
| Semester recitation | user row → the unique index decides; students are sorted. A change of admin locks its row |

`lockSubjects(c, where)` in `locks.ts` locks the subjects of offerings or of an academic year, and reads the time again. `lockSubjectsOf(c, studentId)` locks the subjects of one student, `FOR SHARE`.

- The time is read again after the lock, so a release that waited uses the present state of the exams.
- `saveActivities`, `openExam()` and `createExam` check the assignment of the teacher before the lock and again after it: it can end during the wait (14.4).
- **No circle:** nothing that holds a subject row asks for `academic-structure`. This is why automatic results run after the commit and not inside the change.
- `FOR SHARE`: two students of one subject do not wait for each other, only for a change of a grade.
- A change of AS takes no subject lock. A student who leaves in the same second as a release has an open release on an ended enrollment. This is harmless: "final" also needs that the enrollment did not end (8.8).

### 6.2 What happens at the same moment

| At the same moment | Result |
|--------------------|--------|
| Release and a teacher's activities grade (15.9) | The first one is saved. Teacher second: refused with 4.11. Release second: it uses the new grade |
| Release and a corrected answer | One after the other. The stored points always belong to one state of the exam. If the correction is second, admin gets W49 |
| Two teachers, different students (4.8) | Both are saved |
| Two teachers, same student (4.9) | The second one gets the conflict with the saved grade |
| Two teachers record the same recitation (11.8) | One is saved, the other one gets the name in `refused`. Their other students are saved |
| Two admins release the same offering | One release. The second one saves nothing |
| Release and a new makeup exam | Release second: the result is hidden, so the student is not ready (`staleData`). Makeup exam second: the final grade stays (3.3) |
| A result of the list is used, and its makeup exam is withdrawn | Withdrawn first: `staleData`. Used first: the grade stays, and the result that counts now goes to the list |
| Leaving, release, percentages, corrections, cancelling and restoring mixed | 200 random changes by 8 at once: no deadlock, and every stored grade fitted afterwards |

Without `lockSubjects()` the tests that hold the row of the subject (`parallel.test.ts`) fail. The random test alone did not notice it, so both are kept.

### 6.3 Sent twice, and old pages

- Same value again: success, nothing saved, no entry (15.4, AS 20.9).
- Every form sends what it showed: percentages, the number of the entry, the points of the waiting result, the missing parts. Something else is saved now: `staleData` (15.8, AS 20.10).
- Activities use the list `seen` of LA §7.4 with the exact value as key, so a grade that was only scaled by new percentages is recognised as changed; the changed percentage alone is already `staleData` (4.10).

## 7. Operations

### 7.1 Signatures

```typescript
type Op<I, T = null> = (ctx: ChangeContext, input: I) => Promise<Outcome<T>>
type Confirmed = { confirmed: string[] }

// operations.ts, only admin
changePercentages: Op<{ offeringId; seen: Shares; wanted: Shares } & Confirmed>          // Shares = { activities: string; exams: Record<examId, string> }
changePassMark:    Op<{ academicYearId; seen: number; passMark: string } & Confirmed>
saveAdminGrade:    Op<{ enrollmentId; part: string; seen: string; seenResult: string | null; value: string } & Confirmed>   // part: exam ID or 'activities'. Empty value: remove. seen, seenResult: `entry` and `result` of AdminPart
fillWithZero:      Op<{ offeringId; missing: Record<enrollmentId, string[]> } & Confirmed, { students: number }>
releaseGrades:     Op<{ offerings: { offeringId; ready: string[] }[] } & Confirmed, { released: number }>
endRelease:        Op<{ enrollmentIds: string[] } & Confirmed>
decideResult:      Op<{ enrollmentId; examId; use: boolean; result: string } & Confirmed>   // result: resultKey() of the list

// activities.ts, admin and teachers with an open assignment
saveActivities:    Op<{ offeringId; percentage: string; grades: { id; value: string; seen: (string | null)[] }[] }, ActivitiesSaved>

// recitations.ts
recordRecitations: Op<{ classId; semester; recitedOn: Day; hizb: number[]; results: { studentId; result }[] }, { saved: string[]; refused: { id; name }[] }>   // Admin, teacher. classId: from the URL. hizb: what the page showed
changeSemesterRecitation: Op<{ id; seen: { result; recitedOn }; result: RecitationResult | null; recitedOn: Day }>   // Admin. Null: cancelled
setRequiredHizb:   Op<{ studyYear; semester; seen: number[]; numbers: number[] }>                              // Admin

// automatic.ts. Not a Server Action, except through tryAgain
settleStudents(ids: string[], clock): Promise<void>
placeAutomatically(studentId: string, clock): Promise<Stopped | null>
placeWaiting(ids: string[], clock): Promise<void>                                        // For placeAfter() of AS
stoppedMoves(tx, studentIds, today): Promise<Map<string, Stopped>>                       // For the waiting list (10.3)
tryAgain: Op<{ studentId }, Stopped | null>                                              // Admin: settleResults, then placeAutomatically
```

All run in `runChange(ctx, work, null)`: no lock `academic-structure`. The first line of each one checks the role, `saveActivities` and `recordRecitations` also the assignment, inside the transaction (14.4).

### 7.2 Percentages and pass mark

- The page sends all percentages. The keys must be exactly the parts that exist now, otherwise an exam was added or cancelled: `staleData`.
- One entry for the offering with old and new values and the total, and one `subject_grade_recalculated` for each final grade that changed (15.2).
- After the subject, `lockExam()` for every exam whose percentage changes, in the order of the IDs, as for every change of an exam (QE §6.1).
- W49 counts everybody whose text changes, also a full grade whose parts have other percentages now, and a student who sees only the 0 of an exam that they did not take.
- A total other than 100 is saved. The page shows 2.4 whenever the total is not 100, also after spec 6 added, cancelled or restored an exam (2.5, 2.10).
- The percentages belong to the offering, so all classes have the same (2.9).
- The pass mark also locks the row of its year after the subjects: a year without subjects has no other row to wait for.
- The pass mark changes W50 and W52 for every offering of the year. W49 comes too where a final grade that a student sees changes its result: this is a visible change (7.2).

### 7.3 Admin grade

`saveAdminGrade` is for one part of one student, also for an enrollment that ended early (8.9), not for a mistake. "Of any exam that is a part" (3.5): a part with 0% is refused. The value is out of the percentage of today.

- The result that the page showed gets a `KEPT` row: admin saw it, so it does not come to the list of 7.5. A later or a corrected one does, also when it came between opening the page and saving: the form sends the shown result as `seenResult`. The page of one student must show it, also behind an admin grade.
- `seen` is `entryKey()` of the page: the number of the last entry and the percentage. Another percentage now is `staleData` (15.8): 17 of 20 must not become 17 of 40.
- 15.4 compares what the entries are worth today: 15 of 20 is the same as 30 of 40.
- Removing uses the next source (3.6). If nothing is left in a final grade, W51 ends the release.
- For the activities, admin and teacher write the same kind of row (4.1). The action name tells the difference: `activities_grade_*` from the form, `admin_grade_*` from the page of one student and from "احتساب الناقص صفرًا".

### 7.4 Activities

1. Check the right, take the lock, compare the shown percentage (4.10), refuse at 0% with the text of 4.12.
2. Read every value; one wrong value saves nothing and names the field (4.4).
3. `planBulk` with the students whose grade is not released. A conflict saves nothing and gives the saved grades (4.9).
4. Save the others. Released students come back with names (4.11). This also applies to admin on this form: a final grade is changed on the page of the student, with the warnings of 7.2.
   The answer is a `BulkResult` of `useBulkSave()`: `{ saved: false, conflicts }` or `{ saved: true, values, released }`.

### 7.5 Release

- The dialog sends, for each offering, the enrollments that it showed as ready, without those that admin took out (6.4). If one of them is not ready any more: `staleData`. Somebody who became ready meanwhile is not released unseen.
- Nobody ready: 6.7. Everybody already released: success, nothing saved.
- The operations check the limits of §11.4 too: 60 offerings, 1,000 students. With both at the limit, the dialog and the release together took 0.7 s without automatic results, and 2.7 to 3.9 s with 280 year results (§15).
- The group of W46 to W48 and W56 has the name of the subject. When two offerings of one release have the same subject, the names of their classes follow it.
- Each release writes the `USED` points, the release and one entry per student with the final grade.
- Later students use the same action; the others are not touched (6.9). There is no check of dates (6.11).
- `fillWithZero` saves an admin grade of 0 for each missing part. It sends the missing parts that the page showed; others now: `staleData`. It needs no W50 to W52, because a grade that is not ready is not final. A student sees nothing of it before the release, except where 12.3 shows the exam already: for these students W49 comes (7.2), as for `saveAdminGrade`. A student who left cannot be filled.
- `endRelease` leaves W49 out only for the grades whose release it ends (6.10).

### 7.6 Waiting results

`decideResult` sends the shown result (`resultKey()`: the attempt and its exact points), so a second correction in between is `staleData`. The same decision sent twice is a success and saves nothing. Its entries also have the grade that was in use. "اعتماد النتيجة" removes the admin grade and refreshes the `USED` points, with W49 to W52. "إبقاء العلامة الحالية" writes a `KEPT` row and changes no grade.

## 8. Automatic results and moves

### 8.1 The situation

Pure, in `situation.ts`:

```typescript
export type MainSituation =
  | { state: 'NOT_YET' }
  /** Only the last condition of 10.1 is missing (10.6) */
  | { state: 'WAITS'; membership: MembershipState; failed: Failed[] }
  | { state: 'PASSED'; membership: MembershipState }
export function mainSituation(s: StudentState, facts: EnrollmentFact[], today: Day): MainSituation {
  const m = openMain(s)
  if (!m) return { state: 'NOT_YET' }
  const inYear = facts.filter((f) => f.offering.yearId === m.class.year.id && !f.endedOn && !f.mistake)
  const second = inYear.some((f) => f.membershipId === m.id && f.offering.semester === 'SECOND') // 10.7
  if (!second || !inYear.every((f) => subjectGrade(f).final)) return { state: 'NOT_YET' }
  const failed = failedSubjects(s, facts, today)
  return failed.length > 0 ? { state: 'WAITS', membership: m, failed } : { state: 'PASSED', membership: m }
}

/** 10.11. Null: no result, because a grade is not final, or nothing is left in the membership */
export function subjectOnlyResult(facts: EnrollmentFact[], membershipId: string): 'PASSED' | 'STAYED' | null {
  const grades = facts.filter((f) => f.membershipId === membershipId && !f.endedOn && !f.mistake).map(subjectGrade)
  if (grades.length === 0 || !grades.every((g) => g.final)) return null
  return grades.every((g) => g.passed) ? 'PASSED' : 'STAYED'
}
```

- "Every enrollment of that academic year" includes subjects with other classes (10.1). This decides the open point of spec 2.
- A failed subject of any year stops it as long as it is the counting grade, also at the end of the next year (Decision 2). A left-out subject does not (10.8).
- No average and no recitation is read (10.9).

### 8.2 Saving it

`settleStudents(ids, clock)` runs after the commit of a release or change, before the answer:

1. One read without a lock finds the students with something to do. After most releases this is nobody. If this read fails, every student of it is tried alone.
2. For each group of 50 of them, one transaction: locks of §6.1, load again, results of single subjects (10.11), then the main classes (10.1), through `recordYearResultIn()` of AS with the actor `automatic` (15.3).
3. For those whose main class got ناجح now: a second transaction for the moves, through `placeStudentsIn()` (10.2). A student whose move is stopped is left out of it, and the others are placed.
4. When a transaction of a group fails, nothing of it is saved. Then each student of this group is tried alone, in the same way. So an error stays with its student and goes to the log with the ID only. The others go on, and the release stays (10.12).

One student after the other needed about 100 queries and 50 ms for each, and the answer of the release waits for all of them: 24 s when 500 students finished their year with one release.

A result that admin recorded by hand is never touched: `result_action.recorded_by_id` is not null. The result of a main class never changes by itself after it is recorded (7.8).

`recordYearResultIn` skips W17 for an automatic change of single subjects, because no class depends on that result. It accepts null to withdraw it, when a grade is not final any more.

### 8.3 The move

`placeWaiting(studentIds, clock)` places groups of 50 students, and `placeAutomatically(studentId, clock)` one. Each group runs in its own `runChange` with the lock `academic-structure`:

1. `planMoves()` answers for each student in this order: nothing when the student does not wait after ناجح (a later main class, year 4, another result), then `BY_HAND`, `NO_CLASS` (also for a next class that does not fit any more, AS 15.3), `MISTAKE`, `OWN_PLACEMENT`, or the placement in the next class with all its subjects.
2. `placeStudentsIn()` places the students. One whose warnings stop the move is left out.

`placeAutomatically()` returns null (placed, or nothing to place) or `Stopped`. It reads no grade, because the result does not change any more (7.8), so it locks no subject. `stoppedMoves(tx, studentIds, today)` asks the same `planMoves()` and then `planPlacements()` for a page of the waiting list. When nothing stops the move and the student still waits, the last try failed: `ERROR`.

| Reason | Shown on `/admin/waiting` (10.3) |
|--------|-------|
| `NO_CLASS` | The reason of AS 15.2 for a missing next class |
| `WARNINGS` | The reasons of AS 15.2 and the text of each warning, for example W4 for a semester that has ended. W11 and W9 are left out when a reason says the same already: "بانتظار اجتياز تسميع السنة الثالثة" and "الحساب غير نشط" |
| `OWN_PLACEMENT` | "لهذا الطالب مواد من الصف التالي درسها من قبل. اختر مواده وحده" |
| `MISTAKE` | "سبق أن أُضيف الطالب إلى الصف التالي بالخطأ" (10.5) |
| `BY_HAND` | "سجّلت الإدارة نتيجة هذا الطالب، فاختر صفه بنفسك", without "إعادة المحاولة": this student waits for admin as in AS (10.5) |
| `ERROR` | "تعذّر النقل التلقائي" |

`OWN_PLACEMENT` follows AS 15.12, where a student who took one of the subjects before is not placed together with others. "With all its subjects" (10.2) would make the student repeat a subject without anybody deciding it.

The list shows 20 students, so it calls `stoppedMoves()` for these 20, which saves nothing. The page puts it beside `getWaitingPage()`: `student-views.ts` of AS cannot import it, because student pages use that file.

### 8.4 Trying again

`placeAutomatically` runs again after the commit when the year 3 recitation becomes اجتاز, when admin sets or changes the next class (for its students who wait), and when an account is reactivated (10.4). The three operations of AS call `placeAfter(c, studentIds)`; it adds `placeWaiting()` to `afterCommit`. "إعادة المحاولة" is `tryAgain`: it checks admin in an own short transaction, then the two automatic changes run as always. Its audit entries are automatic ones, without a user. After a success, the latest main class is the new one and has no result, so a second try does nothing.

The answer of `releaseGradesAction` has the summary of 10.13 (`year`). The automatic changes run before the answer, so `yearOutcome()` in `queries/year-outcome.ts` only reads what they saved, in one read-only state. It asks the queries of the two lists for the students of this release, so its numbers and the lists agree. Moved and ناجح in year 4 count only since the start of the release. Nobody gets لم ينجح by a release (10.6): these students wait for the decision of admin, and the summary says so. If the summary cannot be read, the release stays a success without it. `/admin/grades/release/last` shows it again: `lastYearOutcome()` finds the last release by its moment, which all its rows share, and asks the same query. Nothing is saved for it.

### 8.5 Lists, and a result by hand

- **"طلاب بانتظار قرار الإدارة"** (10.6): `waitingForResult()` finds candidates in SQL and decides with the pure functions of §8.1. It gives the main class, or for single subjects their class, sorted by name. It has students with a failed subject, and students whose automatic result is missing although nothing is missing for it, with "تعذّر النقل التلقائي" and "إعادة المحاولة" (10.12).
- The second group also has students who reach the situation without a change of a grade, for example because the last open subject was left. AS changes do not record a year result by themselves: admin sees the student here and decides with one tap (§18).
- **By hand** (10.10): the results page of AS shows for each student the final grades, the failed subjects and those without a final grade. `resultWarnings()` in `later-specs.ts` gives W53 with the subjects of that academic year without a final grade, for a single-subject membership only its own ones. It gives W54 when admin chooses لم ينجح and no subject has لم ينجح as its counting grade, or when the result of single subjects differs from `subjectOnlyResult()`. While that is null, only W53 comes. For a main class W53 and W54 can come together. The rule is `resultByHandWarnings()` in `situation.ts`.

## 9. Semester recitation and links to spec 2

### 9.1 Recitation

- The class of the student is the main class in that semester; after a transfer the later one (11.3). It gives the study year, and the hizb numbers of that year are copied into the row (11.4).
- So the page has one group for each main class of that semester, and sends one request for one class. A student whose main class is another one now, or other hizb numbers than the page showed: `staleData`.
- No hizb set: nothing is saved, with 11.5. A semester that has not started, or a student without a main class then: `staleData`, because the page does not offer it. A future date: the message of AS 16.3.
- `INSERT … ON CONFLICT DO NOTHING` on the partial unique index: the first one wins (11.8). The same person with the same result again, after a lost answer, is a success.
- A teacher may record only for students with an enrollment that did not end early in an offering of that semester with an open assignment of the teacher (11.6). One other student in the request refuses the request.
- No function of §3 and §8 reads these tables. The scan test `tests/unit/grades/recitation-scan.test.ts` has the list of the files that know them (11.11).

### 9.2 Links to spec 2

`hasAcademicRecords` gets one query, for W16 (8.11):

```sql
SELECT EXISTS (SELECT 1 FROM entered_grades g JOIN enrollments e ON e.id = g.enrollment_id WHERE e.membership_id = $membership)
    OR EXISTS (SELECT 1 FROM semester_recitations r JOIN class_memberships m ON m.student_id = r.student_id AND m.class_id = r.class_id
               WHERE m.id = $membership AND r.cancelled_at IS NULL)
```

The exact texts for AS are in [spec2-changes.md](spec2-changes.md): 8.11 and 14.13 for automatic results, the two inner functions, `afterCommit`, `planPlacement`, `placeAfter`, `resultWarnings` and `LeftOut.semester`.

## 10. Secrecy

| Rule | How |
|------|-----|
| One release check | `released` comes from `isReleased()` and `visible` from `isVisibleTo()` of QE §7.1. This spec has no own condition about dates |
| One file for students | Pages of students call only `studentPage()` and `studentSubject()`. They return texts, no fact, no fraction, no ID of an exam |
| Averages | Use only final grades. A student who has a final grade already sees all its parts, so an average shows nothing new |
| No trace of a preparation | A student sees no "ready", no number of missing parts, no draft of an additional exam, no time and no person (12.7, 14.5) |
| Hidden admin grade | An admin grade of an exam without released results is hidden from the student until the release of the subject grade (12.3), and from teachers too, because the source would show who entered it (13.3). What would be there without it stays visible (`shownGrade()`): a grade from the old class must not disappear at the moment when admin enters one (14.5) |
| One moment | Every page and count with grades runs in `oneState()` (`src/lib/db/one-state.ts`). Otherwise a release from before a change and a grade from after it could stand together and show a hidden grade |
| Teachers | `teacherRow()` has a fixed list of fields, and is null for a student who left or was added by mistake. No average, repeat, other offering or person (13.3) |
| A student who left | An additional exam that ended after this day, and that the student did not take, is not mentioned, as in the list of own exams (ET 1.2, `isLater()`) |
| Answers of refused actions | The text only, the same for an ID that does not exist (14.3) |

```typescript
/** Null: the student sees nothing of this enrollment (8.10) */
export function studentSubject(e: EnrollmentFact, g = subjectGrade(e)): StudentSubject | null {
  if (e.mistake) return null
  if (e.endedOn && e.transferredTo) return { state: 'MOVED' }
  const left = e.endedOn !== null
  // The code asks shownGrade() for exams, see the table above
  const visible = (p: GradedPart) => {
    if (!p.grade) return false
    if (g.final) return true
    // 8.9: what the student submitted, and the activities. A missing submission of a student who left is not a 0
    return left ? (p.exam ? p.grade.shown && !p.grade.missing : true) : p.grade.shown
  }
  const parts = g.parts
    .filter((p) => p.type !== 'ADDITIONAL' || p.exam!.published || (g.final && counts(p))) // A draft is not mentioned (QE 9.7)
    .map((p) => ({ ...p, grade: visible(p) ? p.grade : null }))
  const seen = parts.filter((p) => p.grade && compare(p.percentage, ZERO) > 0)
  const value = seen.reduce((x, p) => add(x, p.worth!), ZERO), of = seen.reduce((x, p) => add(x, p.percentage), ZERO)
  return {
    state: g.final ? 'FINAL' : 'PARTIAL',
    grade: g.final ? totalText(g, e.offering.passMark) : seen.length > 0 ? partialText(value, of) : null,
    passed: g.passed,
    parts: parts.map((p) => ({
      name: partName(p), percentage: hundredths(p.percentage),
      grade: p.grade && compare(p.percentage, ZERO) > 0 ? gradeText(p.worth!, p.percentage) : p.grade ? gradeText(percentOf(p), HUNDRED) : null,
      note: compare(p.percentage, ZERO) === 0 ? 'NOT_COUNTED' : p.grade?.missing ? 'NOT_SUBMITTED' : null,
    })),
  }
}
```

**The test**, as in QE §9: a school in which almost everything about one student is hidden. Then only hidden data changes, four times: correct answers, admin grades, activities, kept results, name and percentage of a draft, grades and releases of other students. The answer must stay the same, byte for byte. Seven planted mistakes must be found: the sum of staff, "ready", the number of missing parts, the draft, only the order of the subjects, the row of a teacher, and the number of an entry. All seven were found. The same for a teacher and an exam before its release.

Every new function that returns something to a student joins this test.

## 11. Pages and actions

### 11.1 Student

| Page | Content |
|------|---------|
| `/student/grades` "علاماتي" | Overall grade with the names of its years, then years and semesters, newest first. A card for each subject with parts, percentages, grade or "علامة جزئية", "إعادة", and "نتائج سابقة" closed below (12.1 to 12.5). Semester recitation in each semester, or "لم يُسجَّل بعد" (11.10). A year or semester without a final grade: "لم تصدر العلامة بعد" in place of the average, because "0 من 1" looks like a grade of zero (9.6, 9.7). Nothing to show: "لا توجد علامات بعد" (12.8) |
| `/student/classes/[id]` (AS) | For each subject the card of the enrollment in that class, also when a repeat replaced it. Moved: "انتقلت علامات هذه المادة إلى صف آخر" (12.6) |
| Dashboard | Link to "علاماتي" |

A part with 0% shows its result out of 100 and "لا يُحتسب في العلامة". The student takes the ID from the session only.

### 11.2 Teacher

| Page | Content |
|------|---------|
| `/teacher/offerings/[id]` (AS) | For each student: parts, grade or partial grade, "صادرة", semester recitation (13.1). Pages of 20 as in AS 19.3 |
| `/teacher/offerings/[id]/activities` | The form of 4.6: all students on one page, search, class filter, "بلا علامة" filter and count, `SaveBar`. Released: the grade as text with 4.11. 0%: 4.12 |
| `/teacher/offerings/[id]/recitations?class=` | Students of one class with a main class, two buttons each as in LA §7.5, one date for all, the required hizb above. Recorded results as text |

### 11.3 Admin

| Page | Content |
|------|---------|
| `/admin/offerings/[id]` (AS) | Percentages with "المجموع" and the line of 2.4; table of all students, also those who left; for each grade its source (13.4). Links to the activities form and the release |
| `/admin/offerings/[id]/percentages` | One field for each exam and the activities, total while typing (2.2) |
| `/admin/offerings/[id]/activities` | The form of the teacher |
| `/admin/grades/enrollments/[id]` | One student in one offering: each part with source, person, time and all earlier values, admin grade, remove, "إلغاء الإصدار" |
| `/admin/grades/release?year=&semester=&class=&ready=1` | Offerings with total and the three numbers (6.2). One or several can be chosen. Below each one the students who are not ready with the missing parts (6.5), selection for "احتساب الناقص صفرًا" |
| `/admin/grades/release/last` | The summary of 10.13 for the last release, with its date |
| `/admin/grades/results` | 7.5 with both buttons |
| `/admin/grades/decisions` | 10.6 with class, failed subjects, grades, link to the result (AS 14.1), "إعادة المحاولة" |
| `/admin/recitations` | Required hizb for the 8 semesters; choice of year, semester and class for recording; change and cancel with a confirmation, old values below |
| `/admin/academic-years/[id]/edit` (AS) | Pass mark |
| `/admin/classes/[id]/results` (AS) | 10.10 |
| `/admin/waiting` (AS) | §8.3 |
| `/admin/students/[id]` (AS) | All grades, averages, older results and recitations (13.5) |
| Dashboard | Three numbers with links (13.6), counted by the same functions as the lists. Each stands on its card and, above zero, also at the top (FA 20.8), and `cache()` of React counts it once |

Lists in pages of 20 (the release page 10), "لا توجد نتائج", and "الصفحة غير موجودة" for a wrong ID (13.7). `readyEnrollments()`, `waitingResults()` and `waitingForResult()` calculate the whole list, then the page cuts 20 out. With 1,000 students all three together take 0.8 to 1.1 s (§15), so the dashboard loads its three numbers in an own `Suspense` part and does not wait for them.

### 11.4 Actions and routes

One thin Server Action for each operation of §7.1, in the form of AS §10.3: `authorizeChange([...])`, Zod with `strictObject`, one operation, `refresh()`. Limits in Zod: texts of numbers 10 characters, 60 offerings and 1,000 students in one release, 500 students in one form, 60 hizb numbers. A form with `useChange()` always sends `confirmed`, so the schemas of the actions without warnings accept it too.

Two route handlers, `POST /api/offerings/[id]/activities` and `POST /api/classes/[id]/semester-recitations`, for the forms of LA §7.4: `hasOwnOrigin(request.headers)`, `authorizeChange`, `readInput`, the operation, `answer`. A route does not reload the page, so typed values stay.

`V` of the form is the exact value as text, for example `"17/1"`, or null, not hundredths as LA §7.4 proposed: a scaled grade such as 17 × 10 ÷ 30 has no exact hundredths. The field shows the value with at most 2 decimals if that is exact, otherwise rounded as everywhere. After the release there is no field, and the grade is a text with one decimal like on every other page (5.5). It is sent only when the user changes it.

### 11.5 Components and phone layout

| Component | Purpose |
|-----------|---------|
| `GradeCard` | Subject, grade, result as `StatusBadge` with text, `PartsList` below. For student, teacher and admin with their own types |
| `GradesTable` | Cards at 360 px, a table from 768 px |
| `PercentagesForm` | Fields with `inputMode="decimal"`, total in a `role="status"` area |
| `ActivitiesForm` | One row for each student: name, class, field, "من [max]". The wrong field has `aria-invalid` and its text below |
| `GradeChanges` | The list of 1.3 below all warnings of `WarningDialog`, in every form that uses it: the name, and "[old] ← [new]" under it. It scrolls inside the dialog |
| `PartActions` | Enter and remove a grade on the page of one student, each with a dialog. The field starts empty, and an empty one is an error: only the button for it removes a grade |
| `ReleaseList` | Checkboxes stay while filters change, as in AS §10.5 |

- Numbers stand in `<bdi>`, so "17 من 20" keeps its order. The arrow of `GradeChanges` points to the left, from old to new in Arabic.
- "ناجح" and "لم ينجح" always as words, never only a color. Buttons at least 44 px.
- `useLeaveGuard` for percentages, activities and recitations.
- Loading: skeleton cards of the same height, in a `Suspense` part inside the page, below the role check. No `loading.tsx`, also not for staff: it starts the answer with 200 before the page has checked the user, so a refused visitor gets no 307 and `tests/e2e/permissions.spec.ts` fails (tried on 2026-12-27). Only the release page calculates long enough to need it. The dashboard numbers have their own `Suspense` parts (§11.3).

## 12. Permissions

A = allowed, F = forbidden (page `/403`, or the text of AS 20.2), L = `/login`, N = "الصفحة غير موجودة".

| Page or action | Admin | Teacher with an open assignment | Other teacher | Student | Visitor, deactivated |
|---|:-:|:-:|:-:|:-:|:-:|
| Pages below `/admin` | A | F | F | F | L |
| `/teacher/offerings/[id]` and below | F | A | F | F | L |
| `/student/grades`, `/student/classes/[id]` | F | F | F | A, own data | L |
| `saveActivities` | A | A; released: text of 4.11 | F | F | L |
| `recordRecitations` | A | A for own students of 11.6; recorded: text of 11.8 | F | F | L |
| `changePercentages`, `changePassMark`, `saveAdminGrade`, `fillWithZero`, `releaseGrades`, `endRelease`, `decideResult`, `setRequiredHizb`, `changeSemesterRecitation`, `tryAgain` | A | F | F | F | L |
| Wrong ID | N, action `staleData` | F | F | F | L |

- Queries for a teacher have the open assignment inside the query, as in AS §11. An ended assignment closes the page and the action with the next request (14.4).
- A teacher gets 4.11 only for students of an offering with an own open assignment. Everybody else gets the text of AS 20.2 before anything is read (14.2).
- `settleStudents` and `placeAutomatically` have no Server Action. `tryAgain` is for admin.

## 13. Messages

`// N` marks 29 texts that are not in the requirements. The project owner should read them.

```typescript
export const gradesMessages = {
  warning: {
    W46: 'مجموع النسب {total}% وليس 100%. ستكون العلامة النهائية من {total}.',
    W47: 'بعض الطلاب لم تكتمل علاماتهم، ولن تصدر علاماتهم النهائية الآن. عدد الطلاب: {count}.',
    W48: 'لم تصدر نتائج هذا الامتحان بعد: {exam}.',
    W56: 'هذا الامتحان مسودة ولم يُنشر في الموقع: {exam}. إذا كان ورقيًا فتابع، وستُحتسب علاماته المحفوظة. اترك المسودة كما هي، لأن إلغاءها يُخرج نسبة الامتحان من العلامة.',
    W49: 'ستتغير علامات يراها الطلاب. عدد الطلاب: {count}.',
    W50: 'ستتغير النتيجة في المادة بين «ناجح» و«لم ينجح». عدد الطلاب: {count}.',
    W51: 'ستتحول علامات نهائية صادرة إلى علامات جزئية. عدد الطلاب: {count}.',
    W52: 'سُجّلت نتيجة السنة: {label}. لن تتغير مع هذا التغيير.',
    W53: 'لم تصدر كل علامات الطالب في هذه السنة: {subjects}.',
    W54: 'هذه النتيجة لا توافق علامات الطالب الصادرة.',
  },
  grades: {
    // The student
    title: 'علاماتي', none: 'لا توجد علامات بعد', overall: 'المعدل العام', overallLater: 'يظهر المعدل العام بعد إكمال سنة دراسية',
    overallYears: 'محسوب من: {years}', // N
    yearGrade: 'علامة السنة', // N
    semesterGrade: 'علامة الفصل', // N
    onlySemester: 'محسوبة من {semester} فقط', partialAverage: 'علامة جزئية', partialSemester: 'علامة جزئية (المواد المحسوبة: {count} من {total})',
    repeated: 'إعادة', earlier: 'نتائج سابقة', movedAway: 'انتقلت علامات هذه المادة إلى صف آخر',
    // A subject
    activities: 'الأنشطة', noGrade: 'لا توجد علامة', partNone: 'لم تصدر العلامة بعد', notCounted: 'لا يُحتسب في العلامة', notSubmitted: 'لم يُقدَّم الامتحان',
    finalOf: '{grade} من {total}', partial: 'علامة جزئية: {sum} من {total} حتى الآن', passed: 'ناجح', failed: 'لم ينجح', moved: 'منقولة',
    movedFrom: 'منقولة من {class}', // N
    // Percentages and pass mark
    percentages: 'النسب', // N
    editPercentages: 'تعديل النسب', // N
    percentage: 'النسبة', total: 'المجموع: {total}%', totalNot100: 'مجموع النسب {total}% وليس 100%', passMark: 'علامة النجاح',
    percentageInvalid: 'النسبة يجب أن تكون رقمًا بين 0 و100، بمنزلتين عشريتين على الأكثر',
    passMarkInvalid: 'علامة النجاح يجب أن تكون رقمًا صحيحًا بين 1 و100',
    // Activities form
    outOf: '{grade} من {max}', withoutGrade: 'بلا علامة', withoutGradeCount: 'بلا علامة: {count}', save: 'حفظ العلامات', saved: 'تم حفظ العلامات',
    conflict: 'غيّر شخص آخر علامات بعض الطلاب، ولم يُحفظ شيء. راجع علاماتهم ثم احفظ مرة أخرى',
    savedNow: 'المحفوظ الآن: {grade}', // N
    noActivities: 'لا تُحتسب الأنشطة في هذا المقرر', valueInvalid: 'أدخل رقمًا بين 0 و{max}، بمنزلتين عشريتين على الأكثر',
    alreadyReleased: 'صدرت العلامة النهائية. التعديل للإدارة فقط',
    // Admin grade, release
    adminGrade: 'علامة من الإدارة',
    enterAdminGrade: 'إدخال علامة من الإدارة', // N
    removeAdminGrade: 'إزالة علامة الإدارة', release: 'إصدار العلامات',
    released: 'صادرة', // N
    readyFilter: 'جاهزة للإصدار',
    counts: 'جاهزة: {ready} · غير جاهزة: {notReady} · صادرة: {released}', // N
    notReady: 'غير جاهزة. ينقص: {parts}', // N
    confirmRelease: 'ستصدر علامات {count:student:genitive} في {subject}، وسيرى كل طالب علامته مباشرة.', // N
    releaseDone: 'تم إصدار العلامات', // N
    fillZero: 'احتساب الناقص صفرًا',
    confirmZero: 'سيُحفظ صفر من الإدارة لكل جزء ناقص. عدد الطلاب: {count}.', // N
    endRelease: 'إلغاء الإصدار', nothingReady: 'لا توجد علامات مكتملة لإصدارها',
    becomes: 'تصبح', // N. For screen readers, in place of the arrow of `GradeChanges`
    // Lists
    pendingTitle: 'نتائج امتحانات بانتظار القرار', inUse: 'العلامة الحالية', newGrade: 'العلامة الجديدة', // N: inUse, newGrade
    useResult: 'اعتماد النتيجة', keepGrade: 'إبقاء العلامة الحالية',
    decisionsTitle: 'طلاب بانتظار قرار الإدارة',
    failedSubjects: 'مواد لم ينجح فيها الطالب', // N
    recordResult: 'تسجيل نتيجة السنة', // N
    automaticFailed: 'تعذّر النقل التلقائي', tryAgain: 'إعادة المحاولة',
    tookSubjects: 'لهذا الطالب مواد من الصف التالي درسها من قبل. اختر مواده وحده', // N
    placedByMistake: 'سبق أن أُضيف الطالب إلى الصف التالي بالخطأ', // N
    // The offering and the page of one student, for staff
    student: 'الطالب', studentsAndGrades: 'الطلاب والعلامات', subjectGrade: 'علامة المادة', activitiesGrades: 'علامات الأنشطة', // N
    ended: 'انتهى التسجيل', toOffering: 'العودة إلى المقرر', // N
    enterGrade: 'إدخال علامة', removeGrade: 'إزالة العلامة', // N. For the activities, whose grade is often from the teacher
    actionFor: '{action}: {part}', // N. For screen readers
    // History (admin)
    history: 'سجل العلامة', // N
    source: { ADMIN: 'علامة من الإدارة', RESULT: 'نتيجة الامتحان', ACTIVITIES: 'علامة الأنشطة', MOVED: 'منقولة', ZERO: 'لم يُقدَّم الامتحان' }, // N: RESULT, ACTIVITIES
    cleared: 'أُزيلت العلامة', // N
    noSubmissionInList: 'لم يُقدَّم الامتحان: 0', // N
  },
  semesterRecitation: {
    title: 'تسميع الحزب', result: 'تسميع {hizb}: {result}', none: 'لم يُسجَّل بعد',
    // By how many numbers there are. {hizb} above is one of the first three, in the genitive (src/lib/i18n/hizb.ts)
    numbered: { one: 'الحزب {numbers}', two: 'الحزبين {numbers}', more: 'الأحزاب {numbers}' },
    required: { one: 'الحزب المطلوب', two: 'الحزبان المطلوبان', more: 'الأحزاب المطلوبة' }, // N
    save: 'حفظ التسميع', // N
    saved: 'تم حفظ التسميع', PASSED: 'اجتاز', NOT_PASSED: 'لم يجتز',
    hizbInvalid: 'رقم الحزب يجب أن يكون بين 1 و60', hizbMissing: 'لم يُحدَّد الحزب المطلوب لهذا الفصل',
    exists: 'سُجّلت نتيجة التسميع من قبل. التعديل للإدارة فقط',
    confirmCancel: 'ستُلغى نتيجة التسميع. تبقى القيمة القديمة في السجل.', // N
    noMainClass: 'لا يحتاج إلى تسميع في هذا الفصل', // N
  },
} as const
```

The dates of a recitation use the existing `academics.recitationDateInvalid`.

## 14. Audit entries

The 16 action names of 15.1 join `AuditAction`. Entries are written with `recordChange()` in the same transaction (15.5).

| Action | `details` |
|--------|-----------|
| `grade_percentages_changed` | `offeringId`, `old`, `new` (changed ones only), `total` |
| `pass_mark_changed` | `academicYearId`, `old`, `new`. There are no entries of the students, so this one has the confirmed W52 of each student, with `studentId` |
| `activities_grade_*` | student, enrollment, offering, class, `old`, `oldOutOf`, `new`, `outOf` |
| `admin_grade_saved`, `admin_grade_removed` | the same with `part`; `missing: true` from "احتساب الناقص صفرًا" |
| `exam_result_accepted`, `exam_result_declined` | student, enrollment, offering, class, `examId`, `attemptId`, `movedFromId`, `points`, `total`, `old`, `oldOutOf` (the grade in use until then) |
| `subject_grade_released` | student, enrollment, offering, class, `grade`, `passed` |
| `subject_grade_release_ended`, `subject_grade_recalculated` | the same with `old`, `new` |
| `recitation_hizb_changed` | `studyYear`, `semester`, `old`, `new` |
| `semester_recitation_*` | `recitationId`, `studentId`, `classId`, date, result or `old` and `new` |
| `year_result_*`, placement | AS, with `automatic: true` |

- One entry for each student, with the confirmed warnings that belong to this student (15.2). `withoutNames()` removes the names of the others from W49; the count stays.
- No phone number, ID number, question or answer (15.6).

## 15. Testing

| Level | Scenarios |
|-------|-----------|
| Unit | `fraction`, `display`: every limit and one step beside it; the 12 examples; exact texts |
| Unit, scan | Only `student-view.ts` in pages of students; the grade tables only in the files of §1; no rounding outside `display.ts`; recitations not in §3 and §8 |
| Integration | Constraints and triggers; each operation with success, each error, each warning with and without confirmation, its entry, and a rollback when the entry fails |
| Integration | Random students against the second calculation; lists against brute force |
| Integration | Secrecy test of §10. The matrix of §12, with the IDs of others |
| Integration, parallel | The table of §6.2 |
| End-to-end, 360 px | Teacher enters activities, a conflict, lost connection; admin releases with W47; student sees the grade; correction with the dialog of 1.3; student moves up |

**Already tried** with a trial version of the code on PostgreSQL 16:

| Test | Result |
|------|--------|
| Migrations and schema | Applied, no difference |
| Constraints and triggers | 34 forbidden statements, all refused |
| Calculation | §3.7 |
| Operations | 3 long stories: release, W46 to W52, conflicts, lost answer, corrections, percentages, pass mark, makeup exam after the release, cancel and restore, fill with zero, automatic results and moves, W9 stops a move, second try |
| Secrecy | §10 |
| Parallel | §6.2 |
| Lists | The three lists of admin equal brute force |
| Speed of the trial, 1,000 students, 15,050 enrollments, 32,348 attempts | Page of a student 23 to 35 ms, offering with 364 students 43 to 62 ms, dialog of percentages 93 to 176 ms, saving them 0.4 to 1.1 s. Release of 60 offerings with 331 students and 34 automatic results 3.0 s; 10.8 s while other programs used the whole computer |
| Release and parallel tests of QE with the frame, once | 11 passed, 3 failed: one expects only W31 where W49 is right now (§19); one expects W30 after going back to a draft, which already failed without this spec; one has a limit of 5 s and took 5.2 s on the busy computer |

**Speed of the finished code** (task 37): `npm run measure:grades`. 1,000 students in 28 classes after four years: 24,818 enrollments, 55,718 attempts with 2.2 million answers, 45,967 decisions, transfers, repeated subjects, makeup exams, corrections after a release. Middle times of three runs, 2026-12-27, Apple M4, load 3 to 8. The limits are the numbers of the trial above. Where it had none, they are own ones: marked with *.

| What | Run 1 | Run 2 | Run 3 | Limit |
|------|-------|-------|-------|-------|
| Student: my grades / one class | 22 / 15 ms | 20 / 15 ms | 20 / 16 ms | 35 ms |
| Offering, 20 of 248 students: admin / teacher | 13 / 11 ms | 17 / 17 ms | 11 / 8 ms | 62 ms |
| Form of activities, 248 students | 45 ms | 73 ms | 48 ms | 100 ms* |
| Percentages form / dialog / save, 248 students | 1 / 141 / 145 ms | 1 / 136 / 151 ms | 1 / 133 / 144 ms | 62 / 176 / 1,100 ms |
| Pass mark of a year: dialog / save | 1.4 / 2.0 s | 1.1 / 1.6 s | 1.1 / 1.5 s | 3 s* |
| Lists: ready / results / students that wait | 358 / 796 / 981 ms | 396 / 671 / 641 ms | 238 / 522 / 604 ms | 1 s* each |
| Dashboard, the three together | 1.1 s | 0.8 s | 0.9 s | 1.7 s |
| Ready results of an exam with 7 classes | 69 ms | 76 ms | 73 ms | 100 ms* |
| Release at both limits: 60 offerings, 985 grades, about 280 year results and 160 moves | 3.6 s | 2.5 s | 2.6 s | 3 s |
| Release of the last subject: about 510 year results and 310 moves | 5.0 s | 4.7 s | 4.2 s | 10 s |
| Results by hand of 250 students: dialog / save | 0.5 / 0.5 s | 0.4 / 0.4 s | 0.4 / 0.5 s | 1 s* |

One more run after the last changes (the list of students that wait, the summary of the year), 2026-12-28, the same computer with nothing else running: every limit held. Release at both limits 2.44 s (267 year results, 162 moves); release of the last subject 3.99 s (516 year results, 311 moves); students that wait after the releases 570 to 579 ms; summary of the year with 18 classes 328 to 353 ms; dashboard 529 to 545 ms; pass mark of a year, dialog 1.0 s and save 1.68 s; results by hand of 250 students 0.41 and 0.42 s.

With 250 students the same work took a quarter to a fifth of these times for lists and releases, so nothing grows faster than the academy. What was slow before:

- **Automatic results and moves**, one student after the other: 24 s for 510 students on a busy computer. Now in groups (§8.2).
- **A result by hand** read the grades once for each student in one transaction: 4 s for 250, so the 1,000 that the action allows would have reached the limit of 10 s. Now one read (`resultWarnings()`).
- **The list of students that wait** read all years of everybody who ever repeated a subject, so it grew with every year, and took 1.0 to 1.4 s after a release. It was changed after the three runs: now it reads only these single subjects. SQL still says who can wait because of the main class.
- **W24** sorted all lectures that meet by Arabic names: 130 ms for 50 students, now 35 ms.
- **JIT.** PostgreSQL expects 10 to 100 times more rows than the lists have, so with JIT it compiles their queries each time. The connection says `jit=off` (the client in the design of FA), and `npm run db:deploy` saves it at the app role. This computer has no JIT, so this was not measured.

**Not tried:** what happens when a function in `afterCommit` throws; the code that catches it was written last and only type-checked. The pages, Server Actions, routes, phone layout and permissions over HTTP. W53 and W54, `tryAgain`, `placeAfter`, `planPlacement`, the query of §9.2 and `grade-pages.ts` are only described. The change of a pass mark in a new year, the seed, and the migration behind the newest `master` too.

**Seed** (15.10): two offerings with final grades, one ready, one partial with a hidden exam, one with a total of 90; a student with a failed subject, one with a repeat, one with single subjects, one on each list; both recitation results and one semester without a hizb.

## 16. Requirements coverage

Each entry: criterion → section. A script checked that all 141 criteria appear once and that every section exists.

| Requirement | Criterion → section |
|---|---|
| 1. Warnings | 1.1 → 5.2; 1.2 → 5.2, 8.5, 13; 1.3 → 5.2, 11.5 |
| 2. Percentages | 2.1 → 2.3; 2.2 → 11.3, 12; 2.3 → 3.6, 13; 2.4 to 2.5 → 7.2, 5.3; 2.6 → 3.4, 11.1; 2.7 → 1, 3.3; 2.8 → 5.1, 5.2; 2.9 → 7.2; 2.10 → 3.2, 5.3 |
| 3. Grades of the parts | 3.1 to 3.4 → 3.3; 3.5 → 7.3; 3.6 → 7.3; 3.7 → 4, 5.1 |
| 4. Activities | 4.1 → 2.3, 7.3; 4.2 → 7.4, 12; 4.3 to 4.5 → 3.6, 7.4; 4.6 → 11.2; 4.7 → 11.4; 4.8 → 6.2; 4.9 to 4.12 → 7.4 |
| 5. Calculation | 5.1 → 3.3, 3.4; 5.2 → 2.1, 3.3; 5.3 → 3.1, 3.6; 5.4 → 3.4, 3.6; 5.5 to 5.6 → 3.6; 5.7 → 3.4, 10; 5.8 → 2.3; 5.9 to 5.10 → 7.2, 13; 5.11 → 3.7 |
| 6. Release | 6.1 → 7.1, 12; 6.2 → 11.3; 6.3 → 3.4, 4; 6.4 → 7.5; 6.5 → 11.3; 6.6 to 6.7 → 7.5; 6.8 → 1, 10; 6.9 → 7.5; 6.10 → 5.3, 7.1; 6.11 → 7.5 |
| 7. After the release | 7.1 → 7.4; 7.2 to 7.3 → 5.1, 5.2; 7.4 → 5.3; 7.5 → 4, 11.3; 7.6 → 7.6; 7.7 → 1; 7.8 → 8.2; 7.9 → 5.1 |
| 8. Transfer, leaving | 8.1 to 8.4 → 3.3; 8.5 → 10, 11.3; 8.6 to 8.7 → 3.3; 8.8 → 3.5, 6.1; 8.9 → 7.3, 10; 8.10 → 3.3, 10; 8.11 → 9.2 |
| 9. Averages | 9.1 to 9.9 → 3.5; 9.10 → 11.1, 13; 9.11 → 3.5; 9.12 → 3.5, 3.6 |
| 10. Result and move | 10.1 → 8.1, 8.2; 10.2 to 10.3 → 8.3; 10.4 → 8.4; 10.5 → 8.2, 8.3; 10.6 → 8.5; 10.7 to 10.9 → 8.1; 10.10 → 8.5; 10.11 → 8.1, 8.2; 10.12 → 8.2, 8.5; 10.13 → 8.4 |
| 11. Recitation | 11.1 → 7.1, 13; 11.2 to 11.6 → 9.1; 11.7 → 11.2, 11.4; 11.8 → 6.2, 9.1; 11.9 → 2.3, 11.3; 11.10 → 11.1; 11.11 → 9.1 |
| 12. Student pages | 12.1 to 12.2 → 11.1; 12.3 → 10; 12.4 to 12.6 → 11.1, 10; 12.7 → 10; 12.8 → 11.1 |
| 13. Staff pages | 13.1 → 11.2; 13.2 to 13.3 → 10; 13.4 to 13.7 → 11.3 |
| 14. Permissions | 14.1 to 14.4 → 12; 14.5 → 10; 14.6 → 12; 14.7 → 10, 12 |
| 15. Audit | 15.1 to 15.3 → 14; 15.4 → 6.3; 15.5 to 15.6 → 14; 15.7 → 2.2; 15.8 → 6.3; 15.9 → 6.2; 15.10 → 15 |

## 17. What later specs get

| Spec | Uses |
|------|------|
| 9 `results-publishing` | `loadFacts()` and `gradeInUse(e, part)`: full marks when `points` equals `total` and `missing` is false. Compare the fractions, never a text. It must also check `released` and `visible` itself: an admin grade exists before the results are released. A moved grade belongs to the new enrollment (RP 2.5) |
| 9 | Its hook for "the grade changed" belongs into step 7 of §5.1, and into `releaseGrades` and `fillWithZero` |
| 10 `practice-exams` | Nothing |

## 18. Contradictions and open points

No product rule was changed. Where two criteria do not fit together, the design takes the careful way:

| # | Point | Taken |
|---|-------|-------|
| C1 | 12.2 shows every part, QE 9.7 hides a draft exam from students. An additional exam can be a draft with a percentage | A student does not see a draft before the subject grade is final, and never one with 0%: admin can prepare it after the release |
| C2 | 3.2 gives 0 to a student who left after the exam ended, 8.9 shows only submitted exams | The 0 is not shown to that student, and staff sees it. It counts nowhere, because the enrollment ended |
| C3 | 4.1 has one activities grade, 6.6 saves an admin grade for the activities | One grade. Only the audit name differs (§7.3) |
| C4 | 10.2 says "all its subjects", AS 15.12 does not place a student who took one of them before | Not automatic; admin decides (§8.3) |
| C5 | 10.1 speaks of a release or a later change. A student can also reach the situation by leaving a subject | No automatic result, but the student is on the list of 10.6 with "إعادة المحاولة" (§8.5) |
| C6 | Admin withdraws an automatic result. The grades still say ناجح | It is not recorded again by itself at once. The student is on the list of 10.6; a later change of a grade of this student records it again. To stop this, admin records a result by hand |
| C7 | 10.11 does not say what happens when a release of a single subject ends | The automatic result is withdrawn |
| C8 | AS W17 warns before a changed result with a later class. 10.11 changes the result of single subjects by itself | No W17 there (spec2-changes.md) |
| C9 | Percentages may total more than 100, so an average can be above 100 | Shown as it is. 2.4 warns admin |
| C10 | 5.9 names W50 and W52 for the pass mark, 7.2 names W49 to W52 | W49 comes too when a visible result changes |
| C11 | `unpublishExam` after the release removes a visible 0 | Same warnings as other changes (§5.3) |

None of them needs a decision before the tasks. C4 to C6 are the ones that admin will notice.

## 19. Changes to earlier specs, risks, build order

The changes to earlier specs are listed here. An audit action `exam_attempt_continued` is not one of them: the owner refused it (ET §17).

**`academic-structure`:** [spec2-changes.md](spec2-changes.md), W46 to W54 in `WarningParams` and in the texts.

**`question-bank-exams`**

| Where | Change |
|-------|--------|
| `exams/effects.ts` | `withExamEffects()` (§5.3) |
| The ten operations of §5.3 | Call it in place of `stopFor()`. `createExam`, `unpublishExam` and `restoreExam` get `confirmed`, and their dialogs too. The three operations that add questions share `addRows()` |
| Audit entries of these operations | Written in the callback `log`, so that they have all confirmed warnings |
| Test "cancelled and restored" | Expects W31 and W49 when students already saw a 0 |
| `createOfficialExams` | Nothing, the 20% is a column default |

**`exam-taking`:** `examResultsOf(tx, pairs, now)` in its own file `lib/db/queries/exam-points.ts`, with the SQL of the points: one row for each pair of exam and student, with points, total and `visible`, never a key. `examResults()` in `exam-results.ts` calls it. The file is one of the `READERS` of `tests/unit/answer-secrecy.test.ts`: of the student side only the exam page (through `exam-results.ts`) and the two grade pages may reach it, and the grade pages never reach `exam-results.ts`. Its test is in `tests/integration/exam-taking/results.test.ts`. Every correction after the start must set `exams.corrected_at`; it does today, and the list of 7.5 depends on it.

**`lectures-attendance`:** nothing. `planBulk` and the form are used as they are.

**`foundation-auth`:** the 16 names in `AuditAction`; the scan test accepts the two routes; navigation and seed.

**Risks**

| Risk | Answer |
|------|--------|
| A new operation changes a grade without the frame | A scan test: `exams.percentage`, `points`, `state`, `version`, `activities_percentage`, `pass_mark` and the grade tables are written only in the files that use it |
| Somebody shows a student the row of staff | The scan and the secrecy test of §10 |
| The lists get slow after many years | They calculate all candidates. 1.7 s with 1,000 students and one unrealistic number of waiting results (5,886). First step then: limit the list to the last academic years |
| The points come from the single answers, about 340 MB after four years | They are fast while the database keeps them in memory. With 13 other programs that filled the memory and the disk, the same query with the same plan took 33 s instead of 0.2 s, because it read 42,000 pages from the disk (task 37). The site stops such a page after 20 s. First step: more memory for PostgreSQL. Second: an index of `exam_answers` that also holds the chosen option; it makes each save in an exam slower, so measure the exam again |
| A large release takes long | 5 s when 500 students finish their year with it, so 10 s or more are possible on a slow server. The release is committed first, and the page shows a waiting state. A second tap does nothing |
| The server stops between the release and the automatic results | The students are on the list of 10.6 with "إعادة المحاولة" |
| Rules of the academy change | Pure functions in one folder, and a second program that must agree |

**Build order for the tasks**

1. Schema, raw SQL, constraint tests; `pass_mark` in `insertYear`
2. `fraction.ts`, `display.ts`, `subject.ts` with the examples; `examResultsOf`; `grade-facts.ts`
3. `averages.ts`, `situation.ts`, the random students and the second calculation
4. `student-view.ts`, `staff-view.ts`, secrecy test
5. Changes of AS: inner functions, `afterCommit`, hooks
6. `effects.ts`, percentages, pass mark, admin grade
7. The frame in spec 6, its tests again
8. Activities: operation, route, form
9. Release, fill with zero, end, waiting results; parallel tests
10. Automatic results and moves, lists, `tryAgain`, W53 and W54
11. Semester recitation: operations, route, pages
12. Pages of the student
13. Pages of teacher and admin, dashboard numbers
14. Permission matrix, seed, speed, end-to-end, check of all criteria
