# Design Document

**Status:** approved, 2026-12-27. Requirements: [requirements.md](requirements.md) (123 criteria). Builds on [foundation-auth](../foundation-auth/design.md) (FA) and [academic-structure](../academic-structure/design.md) (AS).

Numbers such as 7.13 are criteria of the requirements. "§6" is a section of this document, "AS §6" one of that design. Code blocks were type-checked and run on PostgreSQL 16.16 with Prisma 7.10.1 and Next.js 16.5.3, except blocks marked as signatures. §12 says what was tested and what was not.

## 1. Overview and key decisions

Admin changes lectures through Server Actions, as in AS: one operation, one transaction, warnings, audit entries. Teachers and admin save attendance through one route handler. One SQL definition says who belongs to a lecture, and everything uses it.

| # | Decision | Reason |
|---|----------|--------|
| D1 | A lecture is stored as `day date`, `start_time time(0)`, `end_time time(0)`: what the clock in Hebron shows. "Now" is changed into a Hebron day and time and compared with them | New clock rules never move a lecture. A stored UTC moment would be shown one hour wrong after such a change (§3) |
| D2 | One SQL definition of the attendance list, `withAttendanceList(lectures, studentId?)`, for saved lectures and for lectures that are only planned (W23) | Lists, totals, states, warnings and later specs must agree. Counting thousands of lectures must happen in SQL, and a second definition in TypeScript would drift |
| D3 | No table for the history of deactivations | `users.deactivated_at` is enough: 5.9 puts a reactivated student back on every list in between |
| D4 | Lecture changes take the lock `academic-structure`. Saving attendance does not: it locks only the row of its lecture | 60 classes saved at the same moment: slowest 0.4 s instead of 0.9 s, and a long admin action cannot stop the teachers (§6) |
| D5 | `attendance` has the status that is valid now, one row per lecture and student. `attendance_values` has every saved value and never changes | 8.6 needs all values. "Old value and old recorder" in one row would lock an admin row late, with a possible deadlock against a deactivation |
| D6 | Each choice is sent with `seen`: the statuses that may be saved now as far as the page knows | One rule covers 7.11, 7.13 and 7.14, without version numbers and without a table of requests (§7) |
| D7 | Saving is a route handler, not a Server Action | Next.js sends the Server Actions of a page one after another. A hanging one would block the second try after 20 seconds (7.10) |
| D8 | One status per lecture: scheduled, cancelled, mistake. "تراجع" always gives a scheduled lecture | Three words in the requirements, three values. No history column: the audit log has it |
| D9 | The single lecture and the weekly preview use the same operation, `createLectures(slots)` | 3.10: there is no "series". The preview is a page that only reads |
| D10 | Moves of an enrollment are read in the order in which they were saved, not by their date | A transfer after an undo can have an earlier date |
| D11 | The form that saves many values together knows nothing about attendance | `grades` 4.6 to 4.11 and its recitations use it again (§7.4) |
| D12 | No new package | Nothing here needs one |

**Files**

```
src/lib/lectures/
├── index.ts          # Public API
├── time.ts           # Slots, started, ended, overlap, weekly slots, 6.2 to 6.8. Pure
├── checks.ts         # W19 to W23, for one or many lectures
├── lectures.ts       # createLectures, previewWeekly, updateLectures, closeLectures, restoreLecture
├── attendance.ts     # saveAttendance
├── admin-views.ts    # What admin sees
├── input.ts          # Zod schemas
└── views.ts          # What a teacher or student may see
src/lib/bulk-save/    # plan.ts (server), state.ts (page). Both pure
src/lib/http/save-route.ts        # Origin, size, Zod and answer of a route handler
src/lib/academics/lecture-clashes.ts   # W24
src/lib/db/queries/
├── attendance-list.ts    # The list (§4)
├── lectures.ts           # Reading, locking and writing lectures, findClashes
├── attendance.ts         # Lock and list of one lecture, saving
└── lecture-pages.ts      # Lists of lectures, states, totals, student and admin pages
src/app/actions/lectures.ts
src/app/api/lectures/[id]/attendance/route.ts
src/components/bulk-save/     # useBulkSave, useLeaveGuard, SaveBar, post
src/components/lectures/      # AttendanceForm, LectureCard, LectureForm, WeeklyPreview, LectureSelection
```

`lecture-clashes.ts` is in `academics/`, because the operations there call it. `lib/lectures` imports `lib/academics`, never the other way round.

## 2. Data model

### 2.1 Prisma schema additions

```prisma
enum LectureStatus {
  SCHEDULED
  CANCELLED // ملغاة
  MISTAKE // أُضيفت بالخطأ. Only admin sees it
}

enum AttendanceStatus {
  PRESENT // حاضر
  LATE // متأخر
  ABSENT // غائب
}

// The day and the times are what the clock in Hebron shows, never a moment in UTC
model Lecture {
  id         String        @id @default(uuid()) @db.Uuid
  offeringId String        @map("offering_id") @db.Uuid
  day        DateTime      @db.Date
  startTime  DateTime      @map("start_time") @db.Time(0)
  endTime    DateTime      @map("end_time") @db.Time(0)
  status     LectureStatus @default(SCHEDULED)
  createdAt  DateTime      @map("created_at") @db.Timestamptz(3) // The operations set it, for 10.6
  updatedAt  DateTime      @updatedAt @map("updated_at") @db.Timestamptz(3)

  offering   Offering     @relation(fields: [offeringId], references: [id], onDelete: Restrict)
  attendance Attendance[]

  @@index([offeringId, day])
  @@index([day])
  @@map("lectures")
}

// The status in use, at most one per lecture and student
model Attendance {
  lectureId    String            @map("lecture_id") @db.Uuid
  studentId    String            @map("student_id") @db.Uuid
  enrollmentId String            @map("enrollment_id") @db.Uuid // Through which the student was on the list
  membershipId String            @map("membership_id") @db.Uuid // With which class. An enrollment can move, this stays
  status       AttendanceStatus? // Null: changed back to "not recorded"
  createdAt    DateTime          @map("created_at") @db.Timestamptz(3)
  updatedAt    DateTime          @map("updated_at") @db.Timestamptz(3)

  lecture    Lecture           @relation(fields: [lectureId], references: [id], onDelete: Restrict)
  student    User              @relation(fields: [studentId], references: [id], onDelete: Restrict)
  enrollment Enrollment        @relation(fields: [enrollmentId], references: [id], onDelete: Restrict)
  membership ClassMembership   @relation(fields: [membershipId, studentId], references: [id, studentId], onDelete: Restrict)
  values     AttendanceValue[]

  @@id([lectureId, studentId])
  @@index([studentId])
  @@map("attendance")
}

// Every value that was ever saved, also the one in use. Never changed or deleted
model AttendanceValue {
  id        String            @id @default(uuid()) @db.Uuid
  lectureId String            @map("lecture_id") @db.Uuid
  studentId String            @map("student_id") @db.Uuid
  status    AttendanceStatus?
  savedById String            @map("saved_by_id") @db.Uuid
  savedAt   DateTime          @map("saved_at") @db.Timestamptz(3)

  attendance Attendance @relation(fields: [lectureId, studentId], references: [lectureId, studentId], onDelete: Restrict)
  savedBy    User       @relation(fields: [savedById], references: [id], onDelete: Restrict)

  @@index([lectureId, studentId, savedAt])
  @@map("attendance_values")
}
```

New relation fields on existing models: `User.attendance Attendance[]`, `User.savedAttendance AttendanceValue[]`, `Offering.lectures`, `ClassMembership.attendance`, `Enrollment.attendance`.

- `lectures.created_at` has no default: the operation sets it, because 10.6 compares it.
- An `attendance` row points to the enrollment (12.9) and to the membership of the lecture day. The enrollment can move to another class later, so its own membership would not be enough for 5.5 and 5.11.
- `status` null is "لم يُسجَّل" after a correction (6.9). A student without a row has the same meaning. No row is written for students nobody recorded (6.1).

### 2.2 Raw SQL

A second migration, after the one that Prisma generates. `prisma migrate diff` finds no difference afterwards.

```sql
-- One scheduled lecture per offering, day and start time, also for parallel requests (2.5)
CREATE UNIQUE INDEX lectures_one_per_start
  ON lectures (offering_id, day, start_time) WHERE status = 'SCHEDULED';

-- The same day, so the end is after the start (2.4). TIME also knows 24:00, which no page can enter
ALTER TABLE lectures ADD CONSTRAINT lectures_times CHECK (end_time > start_time AND end_time < '24:00');

-- Nothing is ever deleted (4.12). The function comes from academic-structure
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['lectures', 'attendance', 'attendance_values'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_delete BEFORE DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
    EXECUTE format('CREATE TRIGGER refuse_truncate BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
END;
$$;
CREATE TRIGGER refuse_update BEFORE UPDATE ON attendance_values
  FOR EACH ROW EXECUTE FUNCTION refuse_history_change();
```

- 12.9 (one status per student and lecture) is the primary key of `attendance`.
- (Added 2026-12-28, migration `20261228140000_attendance_recorded`:) `CREATE INDEX attendance_recorded ON attendance (lecture_id) WHERE status IS NOT NULL`. A partial index, so it is raw SQL too. It counts the recorded students of each lecture without a look into the table (§4.3, `maybeIncomplete()`); after four years it has 3 MB.
- The unique index gives P2002, and `runChange` turns it into `staleData`. The operations look first, so the user normally gets the text of 2.5. With the global lock the index is only the second safety.
- The database role of the app later needs SELECT, INSERT and UPDATE on `lectures` and `attendance`, and only SELECT and INSERT on `attendance_values` (security plan, "Before hosting").

## 3. Lecture time

Every comparison uses text: `YYYY-MM-DD` and `HH:MM` sort correctly. Raw queries return days and times as text, so no `Date` object can shift them.

`calendar.ts` of AS gets one function, and the types `Time` and `Now`, so `lib/academics` never imports `lib/lectures`:

```typescript
/** What the clock in Hebron shows at this moment, for example { day: '2026-10-05', time: '09:30' } */
export type Now = { day: Day; time: Time }
export function hebronNow(instant: Date): Now
```

```typescript
export type Slot = { day: Day; start: Time; end: Time }

const reached = (day: Day, time: Time, now: Now) => now.day > day || (now.day === day && now.time >= time)

export const hasStarted = (s: Slot, now: Now) => reached(s.day, s.start, now)
export const hasEnded = (s: Slot, now: Now) => reached(s.day, s.end, now)
/** 6.3, 6.4: the lecture day, not the end of the lecture */
export const dayHasEnded = (s: Slot, now: Now) => now.day > s.day
export const sameSlot = (a: Slot, b: Slot) => a.day === b.day && a.start === b.start && a.end === b.end
/** 1.3: one that starts when the other one ends is no overlap */
export const overlap = (a: Slot, b: Slot) => a.day === b.day && a.start < b.end && b.start < a.end

/** 6.2 to 6.8. Null: may record now. `now` is the moment when the request arrived */
export function recordingRefused(s: Slot, role: 'ADMIN' | 'TEACHER', now: Now): MessageKey | null {
  if (!hasStarted(s, now)) return 'lectures.notStarted'
  if (role === 'TEACHER' && dayHasEnded(s, now)) return 'lectures.dayEnded'
  return null
}

/** First and last day */
export type Period = { start: Day; end: Day }
/** 3.2: the semester, or the rest of it while it runs */
export const defaultPeriod = (semester: Period, today: Day): Period =>
  semester.start < today && today <= semester.end ? { start: today, end: semester.end } : { ...semester }

export type WeeklyTime = { weekday: number; start: Time; end: Time } // 0 is Sunday
export const MAX_LECTURES = 200

/** 3.1 to 3.8. `existing` has the scheduled lectures of the offering. Pure calendar days, so no clock change matters */
export function weeklySlots(
  times: WeeklyTime[], { start: first, end: last }: Period, existing: Slot[]
): { create: Slot[]; exists: Slot[] } | { error: MessageKey } {
  const empty = times.length === 0 || times.some((t) => !t.start || !t.end) || !first || !last
  if (empty) return { error: 'lectures.timesRequired' }
  if (times.some((t) => t.end <= t.start)) return { error: 'lectures.endBeforeStart' }
  // Two lectures of one offering cannot start together (2.5)
  if (new Set(times.map((t) => `${t.weekday} ${t.start}`)).size < times.length) return { error: 'lectures.alreadyExists' }
  if (last < first) return { error: 'academics.endBeforeStart' }
  const starts = new Set(existing.map((s) => `${s.day} ${s.start}`))
  const create: Slot[] = []
  const exists: Slot[] = []
  const inOrder = [...times].sort((a, b) => a.start.localeCompare(b.start))
  for (let day = first; day <= last; day = nextDay(day)) {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
    for (const { start, end } of inOrder.filter((t) => t.weekday === weekday)) {
      (starts.has(`${day} ${start}`) ? exists : create).push({ day, start, end })
      if (create.length > MAX_LECTURES) return { error: 'lectures.tooMany' }
    }
  }
  return create.length > 0 ? { create, exists } : { error: 'lectures.nothingNew' }
}

const nextDay = (day: Day): Day => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
```

- **A new clock rule.** Tested with Asia/Amman, which keeps summer time all year, as the "new rule": a lecture stored as a UTC moment moves from 10:00 to 11:00, the stored day and time do not move. The lecture times never need the time zone data, only "now" does. If Node.js does not know a new rule yet, buttons open or close one hour early or late, but no page shows a wrong time. So Node.js gets its updates before a rule changes.
- **Where PostgreSQL uses its own time zone data:** only for past moments, `users.deactivated_at` and `lectures.created_at`.
- **The nights of the clock change** (28 March and 24 October 2026) were tested minute by minute. In October one hour comes twice. A lecture at 01:30 would start twice; nothing breaks.
- **The end of the day** (6.3, 6.4) is the first moment of the next date in Hebron. A lecture ends on its own date (2.4), so 23:59 is the latest end.
- **Server time** (6.5): `arrivedAt` is the first statement of the route handler. Waiting for the session, the database or a lock does not count. `saved_at` in the history is taken after the lock.
- **Showing times:** `format.ts` gets `formatDay(day)`, `formatWeekday(day)` and `formatSlot(slot)`. They read the text as UTC and format it with `timeZone: 'UTC'`, 0123 digits and 12 hours with ص and م, as the other times of the site. `formatSlot` gives both times without the day: "10:00 ص – 11:30 ص". Numbers inside an Arabic line get `<bdi>`.
- **Entering times:** `<input type="date">` and `<input type="time">`. They give exactly this text, on every device.

## 4. The attendance list

### 4.1 The definition

```typescript
/**
 * Who belongs to which lecture (Requirement 5). The only definition: pages, saving, warnings and later specs use it.
 * It gives the start of a WITH query. After it, `attendance_list` has one row per lecture and student:
 *   lecture_id, student_id, enrollment_id, membership_id, status, listed (false: only kept because of 5.4), until
 *
 * `lectures` selects lecture_id, offering_id and day. A lecture that is not saved yet has its new ID already, so it
 * works too.
 */
export const withAttendanceList = (lectures: Prisma.Sql, studentId?: string) => Prisma.sql`
  WITH wanted AS MATERIALIZED (${lectures}),
  taken AS (
    -- 5.2: a transfer date belongs only to the new class. 5.3: a completed enrollment has no end, but its class may have
    SELECT e.id, e.student_id, e.offering_id, e.membership_id, e.started_on, e.created_at, COALESCE(LEAST(
      e.ended_on - (e.end_kind = 'TRANSFERRED')::int,
      CASE WHEN cm.mistake_action_id IS NULL THEN cm.ended_on - (cm.end_kind = 'TRANSFERRED')::int END
    ), 'infinity') AS last_day
    FROM enrollments e JOIN class_memberships cm ON cm.id = e.membership_id
    WHERE e.offering_id IN (SELECT offering_id FROM wanted)
      ${studentId ? Prisma.sql`AND e.student_id = ${studentId}::uuid` : Prisma.empty}
  ),
  steps AS (
    -- With which class: the first one, then one step for each move, in the order in which admin saved them
    SELECT t.id, '-infinity'::timestamptz AS saved_at, t.started_on AS from_day, COALESCE((
      SELECT m.from_membership_id FROM enrollment_moves m WHERE m.enrollment_id = t.id ORDER BY m.created_at LIMIT 1
    ), t.membership_id) AS membership_id
    FROM taken t
    UNION ALL
    SELECT m.enrollment_id, m.created_at, m.moved_on, m.to_membership_id
    FROM enrollment_moves m JOIN taken t ON t.id = m.enrollment_id
  ),
  periods AS (
    -- Until the next class. A class marked as a mistake between two valid ones is no gap: the enrollment continued (5.9)
    SELECT s.id, s.membership_id, s.from_day, cm.mistake_action_id IS NULL AS valid, COALESCE(
      min(s.from_day) FILTER (WHERE cm.mistake_action_id IS NULL) OVER later, min(s.from_day) OVER later, 'infinity'
    ) - 1 AS to_day
    FROM steps s JOIN class_memberships cm ON cm.id = s.membership_id
    WINDOW later AS (PARTITION BY s.id ORDER BY s.saved_at ROWS BETWEEN 1 FOLLOWING AND UNBOUNDED FOLLOWING)
  ),
  attended AS (
    SELECT t.student_id, t.offering_id, t.id AS enrollment_id, p.membership_id, p.from_day, t.created_at,
      LEAST(p.to_day, t.last_day) AS to_day,
      max(LEAST(p.to_day, t.last_day)) OVER (PARTITION BY t.id) AS until
    FROM periods p JOIN taken t ON t.id = p.id
    WHERE p.valid AND p.from_day <= LEAST(p.to_day, t.last_day)
  ),
  listed AS (
    -- 5.5: once, also if one enrollment ended and another one started on this day
    SELECT DISTINCT ON (w.lecture_id, a.student_id) w.lecture_id, a.student_id, a.enrollment_id, a.membership_id, a.until
    FROM wanted w
    JOIN attended a ON a.offering_id = w.offering_id AND w.day BETWEEN a.from_day AND a.to_day
    JOIN users u ON u.id = a.student_id
    WHERE u.deactivated_at IS NULL OR w.day <= (u.deactivated_at AT TIME ZONE 'Asia/Hebron')::date -- 5.8, 5.9
    ORDER BY w.lecture_id, a.student_id, a.from_day DESC, a.created_at DESC
  ),
  recorded AS (
    SELECT w.lecture_id, r.student_id, r.enrollment_id, r.membership_id, r.status, m.mistake_action_id IS NOT NULL AS mistake
    FROM wanted w
    JOIN attendance r ON r.lecture_id = w.lecture_id AND r.status IS NOT NULL
      ${studentId ? Prisma.sql`AND r.student_id = ${studentId}::uuid` : Prisma.empty}
    JOIN class_memberships m ON m.id = r.membership_id
  ),
  attendance_list AS (
    SELECT lecture_id, student_id, COALESCE(l.enrollment_id, r.enrollment_id) AS enrollment_id,
      COALESCE(l.membership_id, r.membership_id) AS membership_id, r.status, l.lecture_id IS NOT NULL AS listed, l.until
    FROM listed l FULL JOIN recorded r USING (lecture_id, student_id)
    WHERE l.lecture_id IS NOT NULL OR NOT r.mistake -- 5.4 and 5.7
  )`

/** Lectures that exist, for example Prisma.sql`l.id = ...` */
export const existingLectures = (where: Prisma.Sql) =>
  Prisma.sql`SELECT l.id AS lecture_id, l.offering_id, l.day FROM lectures l WHERE ${where}`
```

| Case | How |
|------|-----|
| 5.1, 5.3 started, not ended early | `taken` gives the first and last day of each enrollment. Without `ended_on` there is no last day, whatever happened to the semester or the year result |
| 5.3 completed, and then the student left the class | The membership has an end, the enrollment has none: the earlier of the two days is the last one. A membership by mistake does not count here, `valid` decides about it |
| 5.2 left, removed, subject removed | The end date is the last day |
| 5.2 transferred to another offering | The day before the transfer date; the new enrollment starts on the date |
| 5.5 moved with the same offering | One enrollment with several periods from `enrollment_moves`. Each lecture gets the class of its day |
| 5.4 recorded attendance | `FULL JOIN`: a recorded status keeps the student on the list. `listed` is false then |
| 5.7 class marked as a mistake | The period is not valid, and its recorded statuses are left out. If the enrollment went on in the old class, there is no gap |
| 5.8, 5.9 deactivated | No lectures after the day of the deactivation. After a reactivation `deactivated_at` is null, so all are back |
| 5.9 opened again | `ended_on` is null again, so all lectures in between are back |

The SQL does not look at the status of the lecture, so a cancelled or restored lecture keeps its list (4.7, 4.8). Callers decide which lectures they ask for.

### 4.2 Who uses it

| Function in `queries/` | For |
|------------------------|-----|
| `loadRecordable(tx, lectureId, withOthers)` | Recording page, lecture page and saving. For admin also the students of 5.10 |
| `findClashes(tx, planned)` | W21 to W23. A new lecture has its UUID already, so it is asked like a saved one |
| `lecturePage(tx, { where, states?, order, page }, now)` | Every list of lectures, with the state of 8.2. A page number after the last page gives the last page |
| `lecturesWith(filter)`, `taughtBy(teacherId)`, `SECTIONS`, `fromToday(today)`, `endedLectures(now)` | The conditions for `where`, joined with `allOf()`: the filters of 8.1, the permission of a teacher, today, next and past, today and later for the dashboards, and 8.3 |
| `countMissing(tx, now)` | Number on the dashboard |
| `countsByStudent(tx, { offeringId, studentIds, teacherId }, now)` | 8.5 with `teacherId: null`, 9.5 |
| `studentLectures(tx, studentId, { part, page, classId?, offeringId? }, now)` | Requirement 10 |
| `findTaughtStudent(tx, …)`, `studentInOffering(tx, { offeringId, studentId, teacherId, page }, now)` | 9.5, one student for the teacher. Both need an open assignment and an enrollment that did not end early (AS 19.3) |
| `countsByEnrollment(tx, studentId, now)` | 8.7: the numbers of each enrollment. What 5.7 hides is in a row of its own with `mistake: true` |
| `enrollmentLectures(tx, { studentId, enrollmentId, page }, now)` | 8.7: the lectures of one enrollment in pages of 20. A lecture that is a mistake is there only with a recorded status |
| `savedValues(tx, lectureId)` | 8.6: every value with name and time |

**Later specs** use `withAttendanceList` for lectures only. Attendance never affects grades (6.10): `lib/grades` must not import it, and the final check searches for that.

### 4.3 State and totals

- The state is calculated in the query, in the order of the table of 8.2: cancelled, mistake, not started, no students, nobody, some, all. Nothing is stored, so a new student on the list turns "سُجّل الحضور" into "الحضور ناقص" by itself.
- `lecturePage` without a filter by state chooses the 20 lectures first and counts only these. With this filter it looks at every lecture that can have the state, but `withOpenLists()` builds few of their lists. It compares, for each lecture, the number of statuses with the number of students (one reading of the partial index `attendance_recorded`). A lecture with a status for everybody, and no status of a class that is marked as a mistake, is settled: the number of its statuses is the length of its list, so the state is known. For all others `withAttendanceList` still decides alone. The same for `countMissing`. The page is cut out before the names of classes and teachers are looked up.
- "محاضرات ينقصها الحضور" is `lecturePage` with ended, scheduled lectures and the two states of 8.3. While the lecture day has not ended, the text of 8.4 is beside it.
- The filters by class and teacher find what the page shows: subjects that are still in the class, and open assignments.
- Totals per student count only lectures that have started and take place. A future lecture is not "لم يُسجَّل".

### 4.4 Speed

500 students, 5 years, 16,800 lectures, 15,000 enrollments, 411,375 statuses. Medians, while other work kept the computer busy:

| Query | Time |
|-------|------|
| One lecture | 2 ms |
| 20 lectures of a page, one offering, one day | 5 to 6 ms |
| One student, all years | 12 ms |
| All lectures of one semester (5,040) | 0.27 s |
| Missing attendance: newest semester, all 5 years | 0.21 s, 0.59 s (before `withOpenLists()`) |

A search by state in all 5 years reads the blocks of this table (8 KB each, `EXPLAIN (ANALYZE, BUFFERS)`), on every page of the result:

| Search | Before `withOpenLists()` | With it |
|--------|--------|---------|
| Recorded, first page | 7,200, and 10,000 of temporary files | 3,500 |
| Recorded, page 500 | 107,000, and 10,000 of temporary files | 3,500 |
| Missing | 8,300, and 2,500 of temporary files | 3,500 |

The dashboard number covers all years, so it is loaded inside `<Suspense>`: the page does not wait for it. No stored counter: it would have to follow every change of AS.

## 5. Lectures: operations and warnings

### 5.1 Signatures

```typescript
// Signatures. All use runChange with the lock of AS, and all take `confirmed`
type ShownLecture = Slot & { id: string; status: LectureStatus }  // As the page showed it, also its status. Different now: academics.staleData (12.8)

createLectures(ctx, { offeringId, lectures: Slot[], confirmed }): Promise<Outcome<{ ids: string[] }>>
updateLectures(ctx, { lectures: ShownLecture[], day?, start, end, confirmed }): Promise<Outcome<null>>
closeLectures(ctx, { lectures: ShownLecture[], status: 'CANCELLED' | 'MISTAKE', confirmed }): Promise<Outcome<null>>
restoreLecture(ctx, { lecture: ShownLecture, confirmed }): Promise<Outcome<null>>

// Reads only
previewWeekly(tx, { offeringId, times, from, to }, now):
  Promise<{ create: (Slot & { codes: WarningCode[] })[]; exists: Slot[] } | { error: MessageKey }>
```

| Operation | Steps after the lock |
|-----------|----------------------|
| `createLectures` | Offering exists; end after start (2.4); no equal start, also inside the input (2.5); W19 to W23; insert all; one entry per lecture. One statement for all, so all or none (3.9) |
| `updateLectures` | Lock the rows; compare with `ShownLecture`; a new date only for a single lecture; already as wanted: success without an entry (12.8); refused ones (below); W25, W19 to W23; update; entries |
| `closeLectures` | Lock; compare; already so: success without an entry; W25; update; entries. A cancelled lecture can become a mistake, not the other way round |
| `restoreLecture` | Lock; compare; 2.5; W19, W21 to W23 (not W20: it is no new time); update; entry |

- **Several lectures (4.9, 4.10).** If one is refused, nothing is saved. The answer has `refused: { id, error }[]` for all of them, and the page marks these lectures with their reason and a button to take them out. Reasons: `alreadyExists` (2.5, also two selected lectures of one offering that would get the same start), `recordedNotStarted` (4.3), `notScheduled` (4.7). At most 200 at once.
- **An edit form** is `updateLectures` with one lecture. It is refused for a cancelled one, and the page does not offer it (4.7).
- **A double click on "إضافة"** gives the text of 2.5 for the second request. Nothing is created twice.
- **4.11:** AS changes no lecture. The mark "خارج تواريخ الفصل" is calculated in `lecturePage`.
- **2.7:** nothing asks for a teacher, class, student or a current semester.

### 5.2 Weekly lectures

The page `/admin/offerings/[id]/lectures/weekly` keeps the period and the times in the URL (`?from=&to=&t=0-1000-1100&t=…`), so going back works, and shows the preview of `previewWeekly`. `weeklySlots` works with calendar days in UTC, so no clock change matters.

- Period filled in: the semester, or today until its end while it runs (3.2).
- Every lecture has a checked box, weekday, date, times and the short names of its warnings. Admin unticks holidays (3.4). Existing ones are listed as "موجودة بالفعل" without a box (3.5).
- "إنشاء المحاضرات" sends the ticked slots to `createLectures`. It checks everything again, so a preview that is old now cannot do harm: a lecture that exists by then gives 2.5.
- More than 200 new lectures: the text of 3.8 instead of the preview. The Zod schema of the action has the same limit.

### 5.3 Warnings

New entries in `WarningParams` of AS:

```typescript
W19: { days: Day[] }
W20: { slots: Slot[] }
W21: { slots: Slot[] }
W22: { teacher: string; subject: string; slots: Slot[] }
W23: { subject: string; count: number; slots: Slot[] }
W24: { subject: string; other: string; count: number }
W25: { subject: string; count: number; slots: Slot[] }
W26: None
```

`AUTOMATIC_GOES_ON` becomes `['W13', 'W24']` (1.7).

- **Once per text, with all dates (1.5).** W22 is grouped by teacher and subject, W23 and W25 by subject. `warningText()` fills `{date}` and `{time}` for one slot. For several it ends the sentence after the subject and shows the dates as a list below, as W1 does with its subjects. `warningDates()` gives these lines. W25 always has them, with its subject, because its text does not say which lecture it is. The list scrolls inside the dialog.
- **W21 to W23** use one query for overlapping pairs, one for the open assignments, and one for the attendance lists of both sides. The people are compared in memory with sets. One query for everything timed out: PostgreSQL cannot estimate the list.
- **W23 counts students on both lists.** For lectures in the future these are the students who count now.
- **W24** is in `clashWarnings(tx, people, now)`: `people` has for each person the offerings that the action gives and the others they have. One query for 100 students. `count` is the number of lectures of the new subject that have not ended and overlap. Two other offerings of one subject, for example of two classes of a teacher, give one warning, and a lecture that overlaps both counts once (1.5). It is called in `addStudents`, `transferStudent`, `placeStudent(s)`, `enrollInSubject`, `replaceSubject`, `addClassSubject`, `undoMembership`, `undoEnrollment`, `withdrawYearResult` and `assignTeacher`. AS §5.3 also names `updateClass`, but there no student gets another offering, so it needs no call. `planMain`, `planSingle` and `planUndo` give the offerings for it in `takes`. `planPlacement` does not show W24, because it names why an automatic placement was stopped, and W24 never stops one (1.7).
- **W26** has one group per student, so admin can take a student out in the dialog.

**198 weekly lectures against a full schedule:** preview 0.22 s, check 0.17 s, saving with 198 audit entries 0.32 s, moving 99 of them 0.03 s.

## 6. Concurrency

`runChange` of AS gets a third parameter, the name of the lock, or null for none:

```typescript
export async function runChange<T>(
  ctx: ChangeContext, work: (change: Change) => Promise<Outcome<T>>, lock: string | null = 'academic-structure'
): Promise<Outcome<T>>
```

Everything else stays: the account of the user is checked and locked first, deadlocks are tried again, `lock_timeout` gives `auth.busy`.

| Change | Locks, in this order |
|--------|----------------------|
| Lecture operations | `academic-structure`, user `FOR SHARE`, lectures by ID `FOR NO KEY UPDATE` |
| Saving attendance | user `FOR SHARE`, the lecture `FOR NO KEY UPDATE` |

**Why no global lock for attendance.** 60 classes of 40 students at the same moment, while admin adds 190 lectures, with the connection pool of 10, two runs each:

| Lock | Median | Slowest |
|------|--------|---------|
| Only the lecture | 0.21 and 0.26 s | 0.30 and 0.39 s |
| `academic-structure` for all | 0.47 and 0.44 s | 0.83 and 0.88 s |

More important than the numbers: with the shared lock, an admin action that takes seconds would stop all teachers at the end of an hour.

**Why this is safe**

| At the same time | Result |
|------------------|--------|
| Two people save one lecture (7.13, 7.14) | The second waits for the lecture row, then compares with what the first one saved. 60 rounds, no lost choice |
| Saving, and moving or cancelling the lecture | Both lock the lecture row. Either the save sees the new time and stops (7.16), or the change sees the recorded attendance (4.3, W25). 40 rounds, never both |
| Saving, and a leaving, transfer or deactivation of a student | The order does not matter: a status that was recorded stays (5.4) |
| Saving, and the mark "أُضيف بالخطأ" | Admin may miss W16 by a moment. The attendance is kept and can be undone with the mark |
| Saving, and the end of the teacher's assignment | The assignment is read in the statement that locks the lecture. A request that reached this point first still counts; the next one is refused (11.6) |
| Saving, and the deactivation of the teacher | `FOR SHARE` on the user, as in AS. No deadlock in 40 rounds |

**Speed of one save**, with history and audit entries: 40 students 11 to 17 ms, 100 students 20 to 29 ms, 250 students 46 to 71 ms, a repeated save 3 to 7 ms. The number of statements does not depend on the number of students.

## 7. Saving attendance

### 7.1 What the page sends and the server compares

Each choice has the student, the new status, and `seen`. `seen` starts with the status the page showed. If a request gets no answer, the sent status is added, because nobody knows whether it was saved.

```typescript
/**
 * Many values that one person changes on one page and saves together: attendance, later grades and recitations.
 * `seen` has every value that may be saved now as far as the page knows: the one it showed, and the ones it sent
 * without getting an answer.
 */
export type Choice<V> = { id: string; value: V; seen: V[] }
export type Conflict<V> = { id: string; value: V }

export type BulkPlan<V> = {
  save: { id: string; old: V; value: V }[]
  /** Another person saved something else in the meantime. `value` is what is saved now */
  conflicts: Conflict<V>[]
  /** Not in `stored`: may not be changed here */
  unknown: string[]
}

/** Pure. `stored` is read after the lock, and has only what this person may change */
export function planBulk<V>(stored: ReadonlyMap<string, V>, choices: Choice<V>[]): BulkPlan<V> {
  const plan: BulkPlan<V> = { save: [], conflicts: [], unknown: [] }
  for (const { id, value, seen } of choices) {
    if (!stored.has(id)) { plan.unknown.push(id); continue }
    const old = stored.get(id)!
    if (old === value) continue // Already so, for example after a lost answer
    if (seen.includes(old)) plan.save.push({ id, old, value })
    else plan.conflicts.push({ id, value: old })
  }
  return plan
}
```

| Saved now | Result |
|-----------|--------|
| Same as the choice | Nothing to do, no entry (12.4, 7.11) |
| In `seen` | Save it |
| Something else | Conflict: another person saved it. Nothing of the request is saved (7.14) |
| Student not on the list | Not saved, only counted (7.15) |

After a conflict `seen` is the reported status, so the next save wins (7.14). Choices for different students never meet (7.13).

One case stays open: a request without an answer hangs in the network, the user takes the choice back to the first status and saves again, and only then the first request arrives. It saves the old choice, and the page shows it after the next load. A table of request IDs would close this; it is too rare to be worth it.

### 7.2 The operation

```typescript
/** Null: not recorded */
export type Status = AttendanceStatus | null
export type SaveResult =
  | { saved: false; conflicts: Conflict<Status>[] }
  /** `values`: what is saved now for the students of the page. `notInList`: refused students, without names (7.15) */
  | { saved: true; notInList: number; values: Record<string, Status> }

const actionOf = (old: Status, status: Status): AuditAction => {
  if (status === null) return 'attendance_cleared'
  return old === null ? 'attendance_recorded' : 'attendance_changed'
}

/**
 * Saves the choices of one page together. `arrivedAt` is taken before anything else, so waiting does not count (6.5).
 * It does not take the lock of academic-structure: only the lecture is locked.
 */
export function saveAttendance(
  ctx: ChangeContext,
  arrivedAt: Date,
  input: { lecture: Slot & { id: string }; choices: Choice<Status>[]; confirmed: string[] }
): Promise<Outcome<SaveResult>> {
  if (ctx.actor === 'automatic' || ctx.actor.role === 'STUDENT') return Promise.resolve(fail('auth.actionForbidden'))
  const { id: actorId, role } = ctx.actor
  return runChange<SaveResult>(ctx, async (c) => {
    const lecture = await lockForRecording(c.tx, input.lecture.id, role === 'TEACHER' ? actorId : null)
    // The permission comes before every other answer (11.3, 11.5, 11.9)
    if (!lecture) return fail(role === 'ADMIN' ? 'academics.staleData' : 'auth.actionForbidden')
    if (lecture.status !== 'SCHEDULED' || !sameSlot(lecture, input.lecture)) return fail('academics.staleData') // 7.16
    const refused = recordingRefused(lecture, role, hebronNow(arrivedAt))
    if (refused) return fail(refused)

    const rows = await loadRecordable(c.tx, lecture.id, role === 'ADMIN')
    const byStudent = new Map(rows.map((row) => [row.studentId, row]))
    const plan = planBulk(new Map(rows.map((row) => [row.studentId, row.status])), input.choices)
    if (plan.conflicts.length > 0) return { success: true, data: { saved: false, conflicts: plan.conflicts } } // 7.14

    const changes = plan.save.map(({ id, old, value }) => {
      const row = byStudent.get(id)!
      const student = { id, name: row.name }
      return { row, old, status: value, groups: row.shown ? [] : groupWarnings(student, [{ code: 'W26', params: {} }]) }
    })
    const stop = unconfirmed(changes.flatMap(({ groups }) => groups), input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    if (changes.length > 0) {
      await saveValues(c.tx, lecture.id, changes.map(({ row, status }) => ({ ...row, status })), actorId, c.now)
      await recordChange(c, changes.map(({ row, old, status, groups }) => ({
        action: actionOf(old, status),
        details: {
          lectureId: lecture.id, offeringId: lecture.offeringId, ...slotOf(lecture),
          studentId: row.studentId, classId: row.classId, old, new: status,
          warnings: groups.flatMap(({ warnings }) => warnings),
        },
      })))
    }

    // Only students of the page: the others of 5.10 are not in the answer unless they were sent (11.10)
    const sent = new Set(input.choices.map(({ id }) => id))
    const values = new Map(rows.filter((row) => row.shown || sent.has(row.studentId)).map((row) => [row.studentId, row.status]))
    for (const { row, status } of changes) values.set(row.studentId, status)
    return { success: true, data: { saved: true, notInList: plan.unknown.length, values: Object.fromEntries(values) } }
  }, null)
}
```

The order is fixed: permission, moved or cancelled, time, conflict, W26, save (11.9). A teacher without an assignment, a wrong ID and a lecture marked as a mistake give the same answer (11.5).

A student whose attendance in this lecture is hidden by 5.7 is not one of the other students of 5.10, also with another enrollment on other days. So the hidden status is never overwritten; it comes back when the mark is undone.

### 7.3 The route handler

```typescript
import { z } from 'zod'
import { fail } from '@/lib/academics/change'
import { authorizeChange } from '@/lib/academics/server-context'
import { answer, answerTo, forbidden, readInput } from '@/lib/http/save-route'
import { saveAttendance, timeInput } from '@/lib/lectures'
import { hasOwnOrigin } from '@/lib/security'

const status = z.enum(['PRESENT', 'ABSENT']).nullable()
const choice = z.strictObject({ id: z.uuid(), value: status, seen: z.array(status).min(1).max(3) })
const input = z.strictObject({
  lecture: z.strictObject({ day: z.iso.date(), start: timeInput, end: timeInput }),
  choices: z.array(choice).min(1).max(1000).refine((all) => new Set(all.map(({ id }) => id)).size === all.length),
  confirmed: z.array(z.string().length(64)).max(1000),
})

/** Saves the attendance of one lecture. A route and not a Server Action, because actions of one page wait for each other */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const arrivedAt = new Date() // Before anything that can wait (6.5)
  if (!hasOwnOrigin(request.headers)) return forbidden()
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return forbidden()

  const id = z.uuid().safeParse((await params).id)
  // Like an ID that does not exist
  if (!id.success) return answer(fail(ctx.actor.role === 'ADMIN' ? 'academics.staleData' : 'auth.actionForbidden'))
  const body = await readInput(request, input)
  if (!body) return answer(fail('academics.staleData'))
  return answerTo('Saving attendance failed:', () =>
    saveAttendance(ctx, arrivedAt, { ...body, lecture: { id: id.data, ...body.lecture } }))
}
```

```typescript
const MAX_BYTES = 256 * 1024

/** The input of a request with JSON. Null: another type, too large, broken, or not as the schema wants it */
export async function readInput<T>(request: Request, schema: z.ZodType<T>): Promise<T | null> {
  // An HTML form of another site cannot send this type
  if (request.headers.get('content-type') !== 'application/json') return null
  const length = request.headers.get('content-length') // Missing: a stream without a known size
  if (length === null || !(Number(length) <= MAX_BYTES)) return null
  const parsed = schema.safeParse(await request.json().catch(() => null))
  return parsed.success ? parsed.data : null
}

export const answer = (outcome: Outcome<unknown>) => Response.json(outcome, {
  status: !outcome.success && 'error' in outcome && outcome.error === 'auth.actionForbidden' ? 403 : 200,
  headers: { 'Cache-Control': 'no-store' },
})
export const forbidden = () => answer(fail('auth.actionForbidden'))

/** Runs the operation. After an unexpected error the page must not think that it knows the result, so there is no JSON */
export async function answerTo(failure: string, operation: () => Promise<Outcome<unknown>>): Promise<Response> {
  try {
    return answer(await operation())
  } catch (error) {
    logUnexpectedError(failure, error)
    return new Response(null, { status: 500 })
  }
}
```

- **Origin check:** `hasOwnOrigin()` in `src/lib/security/origin.ts`, shared with `books-library`. Next.js checks the origin of Server Actions, not of route handlers. Together with `SameSite=Lax` and the JSON content type, another site cannot send this request.
- **No session:** `requireAuth()` redirects. `fetch` runs with `redirect: 'manual'`, and the page opens `/login?expired=1` (11.8).
- An unexpected error is logged with `logUnexpectedError()` and gives 500 without content. The page then shows the text of 7.10.
- The answer has the statuses of the students on the page and nothing else (11.10).
- `authorizeChange()` now has a typed `actor` with `id` and `role`.

### 7.4 The form, used again by `grades`

`src/lib/bulk-save/` and `src/components/bulk-save/` do not know attendance. `V` is the type of a value: a status here, a grade or a recitation there.

```typescript
type Item<V> = { saved: V; choice: V; seen: V[] }
export type BulkState<V> = { items: Record<string, Item<V>>; sent: Record<string, V> }
export type BulkEvent<V> =
  /** Rows that appear after the page was loaded. Known rows stay as they are */
  | { type: 'rows'; values: Record<string, V> }
  | { type: 'choose'; values: Record<string, V> }
  | { type: 'reset'; id: string }
  | { type: 'send' }
  /** `values`: everything that is saved now. An ID that was sent and is missing here was refused */
  | { type: 'saved'; values: Record<string, V> }
  | { type: 'conflict'; conflicts: Conflict<V>[] }
  /** Refused, or stopped by a warning: nothing was saved */
  | { type: 'refused' }
  | { type: 'noAnswer' }

const shown = <V>(value: V): Item<V> => ({ saved: value, choice: value, seen: [value] })

export const start = <V>(values: Record<string, V>): BulkState<V> => ({
  sent: {}, items: Object.fromEntries(Object.entries(values).map(([id, value]) => [id, shown(value)])),
})

/** What the next request must contain. Also a choice that is back at the shown value, when another one may be saved */
export const unsaved = <V>({ items }: BulkState<V>): Choice<V>[] => Object.entries(items)
  .filter(([, { choice, seen }]) => seen.some((v) => v !== choice))
  .map(([id, { choice, seen }]) => ({ id, value: choice, seen }))

/** Pure. The only place that knows what the page showed, chose and sent */
export function reduce<V>(state: BulkState<V>, event: BulkEvent<V>): BulkState<V> {
  const items = { ...state.items }
  switch (event.type) {
    case 'rows':
      for (const [id, value] of Object.entries(event.values)) items[id] ??= shown(value)
      return { ...state, items }
    case 'choose':
      for (const [id, choice] of Object.entries(event.values)) items[id] = { ...items[id], choice }
      return { ...state, items }
    case 'reset':
      items[event.id] = { ...items[event.id], choice: items[event.id].saved }
      return { ...state, items }
    case 'send':
      return { ...state, sent: Object.fromEntries(unsaved(state).map((c) => [c.id, c.value])) }
    case 'saved':
      for (const [id, item] of Object.entries(items)) {
        const saved = id in event.values ? event.values[id] : item.saved
        // A choice made while the request was running stays
        const newer = id in state.sent ? item.choice !== state.sent[id] : item.choice !== item.saved
        items[id] = { saved, choice: newer ? item.choice : saved, seen: [saved] }
      }
      return { items, sent: {} }
    case 'conflict':
      for (const { id, value } of event.conflicts) items[id] = { ...items[id], saved: value, seen: [value] }
      return { items, sent: {} }
    case 'refused':
      return { ...state, sent: {} }
    case 'noAnswer':
      for (const [id, value] of Object.entries(state.sent)) {
        if (!items[id].seen.includes(value)) items[id] = { ...items[id], seen: [...items[id].seen, value] }
      }
      return { items, sent: {} }
  }
}
```

| Part | Does |
|------|------|
| `useBulkSave<V, Extra>(initial, send)` | Keeps the state above. `save()`, `choose()`, `valueOf()`, `savedOf()` for the status that is really saved, `pending`, `notice` (saved, conflict, error), warnings with `confirm()`, `back()` and `drop()` |
| `post(url, body)` | `fetch` with the limit of 20 seconds. Null means "nobody knows" (offline, time over, 5xx, broken answer) |
| `useLeaveGuard(active)` | Asks before leaving (7.12) |
| `SaveBar` | Totals, messages and the button, always on the screen (7.6) |

- `pending` is a normal state, not `useTransition`: an open async transition holds back every click on a link. A `ref` stops a second tap that comes before the next render (7.9).
- A choice made while the request runs is kept and is unsaved afterwards.
- When the server sends new rows, for example after `refresh()`, the hook takes in only rows that it does not know. A known row changes only with the answer of a save.
- The page never shows "تم حفظ الحضور" without an answer from the server that says so (7.10).
- `useLeaveGuard` has four listeners: `beforeunload` for closing and reloading; clicks on links, caught before `next/link` sees them; other forms, for logging out; and the Navigation API for the back button, in browsers that have it. No link needs to know about it.

**What `grades` does with it**

| Its criterion | How |
|---------------|-----|
| 4.3 to 4.5 values | `V` is the grade in hundredths, or null. The field keeps its text and calls `choose()` with the parsed value; while a text is wrong, the page does not send |
| 4.7 texts, LA 7.9 to 7.12 | Own `label` and saved text, the rest is the same |
| 4.8, 4.9 | `planBulk`, nothing to add |
| 4.10 percentage changed | The body has the shown percentage; different: `staleData`, as `lecture` here |
| 4.11 released grades | Released students are not in `stored`, so they come back in `unknown`. The route answers their IDs as `Extra`, and the page shows the names |
| 11.7 recitations | The same with the result as `V` |

These specs have their own route handler with `save-route.ts` and their own row component.

### 7.5 The recording page

- One client component gets all rows. Search and class filter are state of the component, so choices stay (7.5).
- "تحديد الباقين حاضرين" works on the rows that are shown after search and filter, and only on لم يُسجَّل (7.2).
- Each row: name, class and status as text, three buttons of at least 72×44 px, below the name where they do not fit beside it, with `aria-pressed` and the label "حاضر: [name]". The chosen one has a check mark and a color (7.17). A second tap takes the choice back (7.4).
- Not started, or the day has ended for a teacher: the same list without buttons and bar, with the text of 6.2 or 6.4. If the day ends while the page is open, the server refuses, and the choices stay visible (6.6).
- Admin gets a second list, "طلاب لم يكونوا مسجلين في هذا التاريخ", below the first. A student who is saved there moves up (5.10). Taking such a student back to لم يُسجَّل moves the student down again.
- Messages are in the bar in a `role="status"` area, because the user is somewhere in a long list.

Tried in Chromium at 360×640 with 40 students: 5 taps for 3 absent students (7.3), bar visible at every scroll position, no horizontal scrolling, all targets at least 44 px.

## 8. Pages and actions

### 8.1 Admin

| URL | Content |
|-----|---------|
| `/admin/lectures?from=&to=&class=&subject=&teacher=&state=&page=` | "المحاضرات". Default: today. Boxes for several lectures: new times, cancel, mistake (4.9) |
| `/admin/lectures/missing?page=` | "محاضرات ينقصها الحضور" (8.3) |
| `/admin/lectures/[id]` | Lecture, its actions, recording form, history of each status (8.6), hidden attendance of 5.7 with its mark |
| `/admin/lectures/[id]/edit` | Date and times |
| `/admin/offerings/[id]/lectures/add` | One lecture |
| `/admin/offerings/[id]/lectures/weekly` | §5.2 |
| `/admin/offerings/[id]?lectures=` | Existing page: gets the lectures in pages of 20, and three numbers beside each student (8.5) |
| `/admin/offerings/[id]/sheet?kind=&month=` | Sheets to print (8.10) |
| `/admin/students/[id]` | Existing page: gets the numbers for every enrollment, with a link to its lectures (8.7) |
| `/admin/students/[id]/attendance?enrollment=&page=` | The lectures of one enrollment with date and status |
| `/admin/dashboard` | Links and the number of 8.3 |
| `/teacher/dashboard`, `/student/dashboard` | The lectures of today or the next one (FA 20.9, 20.10), from `getTeacherToday()` and `getStudentToday()`, which use the queries of the lists |

- Filters are a normal GET form. Wrong values in the URL are ignored after Zod. "Every period" is possible: both dates empty.
- The selection of 4.9 covers the lectures of the page that is shown. Changing the page or a filter empties it.
- A cancelled or wrong lecture shows its attendance without buttons (4.7) and "تراجع" (4.8). Each action asks first with `ConfirmDialog`; the warnings come in the same dialog.
- The sheets (8.10): `OfferingSheets` for both roles, `getOfferingSheets()` in `sheet.ts`. `month` is YYYY-MM; without a month that has a lecture it is the present one, the next one or the last one. The students of a month come from `withAttendanceList()`, so the paper and the recording page have the same names. Two lectures on one day are two columns with their times. More than 12 lectures go on in a second sheet, because the columns are too narrow for a pen otherwise. The print rules are those of `globals.css`; the table repeats its head on each page of paper.
- The history is grouped by student, newest first: status, name of the person, date and time. Only admin gets it (9.7).
- A wrong ID or a text that is no UUID: "الصفحة غير موجودة" (8.9).

### 8.2 Teacher

| URL | Content |
|-----|---------|
| `/teacher/lectures?today=&next=&past=` | "محاضراتي": اليوم, القادمة, السابقة. Each part has its own pages |
| `/teacher/lectures/[id]` | Recording form, or the list to read |
| `/teacher/offerings/[id]?lectures=` | Existing page: gets the lectures, and three numbers beside each student (9.5) |
| `/teacher/offerings/[id]/students/[studentId]/attendance?page=` | One student in this offering |
| `/teacher/offerings/[id]/sheet?kind=&month=` | The sheets of §8.1 for an own offering (9.9) |

- Every query has the condition `taughtBy(teacherId)`: open assignment and no mistake. It is part of the query, never a check afterwards, so a foreign and a wrong ID look the same (11.4, 11.5).
- "اليوم" has all lectures of today, also those that have ended. The button is on those that have started and are not cancelled (9.3).
- A cancelled lecture shows "ملغاة" and no list (4.7).
- Nothing says that a student left later, repeats the subject, or who recorded a status (5.6, 9.4, 9.7).

### 8.3 Student

| URL | Content |
|-----|---------|
| `/student/lectures?page=` | "محاضراتي": lectures that have not ended |
| `/student/attendance?class=&offering=&page=` | "سجل الحضور", grouped by class and subject, with totals |
| `/student/classes/[id]` | Existing page: each subject links to its attendance (10.5) |

- `studentLectures` takes the student from the session. `class` and `offering` in the URL only narrow the own list, so a foreign ID gives an empty list with the text of 10.10.
- Ended enrollments (10.6): lectures until the last day that were added to the site until that day, and every lecture with a recorded status.
- The totals belong to the whole subject, also when its lectures are on two pages (10.4). A repeated subject is another class, so it is another group (10.7).
- A status that is recorded while the lecture still runs is shown on "محاضراتي" too, so 10.8 holds from the first request.
- If the ended lectures of one group continue on the next page, its title is repeated there.

### 8.4 Server Actions

`createLecturesAction`, `updateLecturesAction`, `closeLecturesAction`, `restoreLectureAction`, in the form of AS §10.3: `authorizeChange(['ADMIN'])`, Zod with `strictObject`, one operation, `refresh()`. Times are checked with `/^([01]\d|2[0-3]):[0-5]\d$/`, dates with `changeInput.day` of AS, lists with 1 to 200 entries. An empty field gives `lectures.timesRequired` (2.3, 3.6). `createLecturesAction` also accepts an empty list: when admin has taken out every lecture of the preview, the answer is the text of 3.7.

### 8.5 Phone layout and navigation

- Lectures are cards: subject and state on the first line, weekday, date and times on the second, classes and teachers below, then the button.
- Bottom navigation of AS §10.6: teacher الرئيسية, محاضراتي, مقرراتي; student الرئيسية, محاضراتي, صفوفي (later علاماتي and امتحاناتي; AS §10.6). Admin gets "المحاضرات" on the dashboard, because four links are already there.
- `SaveBar` must be above the bottom navigation. `globals.css` has the height of the navigation as `--bottom-nav-height` (0 without a navigation at the bottom), and the bar uses it for `bottom`. If the labels of the links ever need two lines, this height must change too.

## 9. Permissions

A = allowed, F = forbidden (page `/403`, or the text of AS 20.2 for an action), L = `/login`, N = "الصفحة غير موجودة".

| Page or action | Admin | Teacher with open assignment | Other teacher | Student | Visitor, deactivated |
|---|:-:|:-:|:-:|:-:|:-:|
| Pages below `/admin` of this spec | A | F | F | F | L |
| The four Server Actions of §8.4 | A | F | F | F | L |
| `POST /api/lectures/[id]/attendance` | A | A from the start until the end of the day; else the texts of 6.2 and 6.4 | F | F | L |
| `/teacher/lectures` | F | A | A, with the text of AS 19.2 | F | L |
| `/teacher/lectures/[id]` | F | A | F | F | L |
| `/teacher/offerings/[id]/students/[studentId]/attendance` | F | A if the student is shown in the offering (AS 19.3) | F | F | L |
| `/teacher/offerings/[id]/sheet` | F | A | F | F | L |
| `/student/lectures`, `/student/attendance` | F | F | F | A, own data | L |
| Wrong ID | N, action `staleData` | F | F | F | L |
| Lecture marked as a mistake | A | F | F | F | L |

There is no student page for a single lecture, so there is nothing to guess (11.4).

**What leaves the server.** `views.ts` builds these objects, and a test compares the exact keys (11.10):

| View | Fields |
|------|--------|
| `getTeacherLectures`, `getTeacherOfferingLectures`: lecture | ID, subject, semester, classes, day, start, end, state |
| `getTeacherLecture`: the form | The lecture as above, the reason why the teacher cannot record now (or null), and the rows: student ID, full name, class, status. No rows while it is cancelled (4.7) |
| `getTeacherOfferingLectures`, `getTeacherStudent`: numbers | Three numbers for each student of the page |
| `getTeacherStudent` | Name, class, subject and semester for the title; lectures with day, times and status |
| `getOfferingSheets` | Subject, semester, year, the months, and for each class its name, the days and the full names. No ID |
| `getStudentLectures` | day, start, end, cancelled, status, subject, semester, class, academic year; and once the day of today |
| `getStudentAttendance` | The same, grouped: subject, semester, class, academic year and two totals once, then the lectures |

A view for a teacher gives null for a wrong ID, a foreign one, a mistake and an ended assignment, and the page then answers `/403`. The first argument of every view is the ID of the user from the session.

The student gets no lecture ID, no state of 8.2 (it tells whether others are recorded) and no number of students (10.9). `listed` goes only to admin, because it tells that a student left (9.4). The teachers' names are only on admin pages.

## 10. Messages

The keys join `ar.ts` through the same way as the messages of AS. A script found every quoted text of the requirements here or in AS.

```typescript
export const lecturesMessages = {
  warning: {
    W19: 'موعد المحاضرة خارج تواريخ الفصل الدراسي: {date}.',
    W20: 'هذا الموعد مضى: {date}، {time}.',
    W21: 'للمقرر محاضرة أخرى في هذا الوقت: {date}، {time}.',
    W22: 'لدى المعلم {teacher} محاضرة أخرى في هذا الوقت: {subject}، {date}، {time}.',
    W23: 'لدى بعض الطلاب محاضرة أخرى في هذا الوقت: {subject}، {date}، {time}. عدد الطلاب: {count}.',
    W24: 'محاضرات {subject} تتعارض مع محاضرات {other}. عدد المحاضرات: {count}.',
    W25: 'سُجّل حضور هذه المحاضرة. عدد الطلاب: {count}.',
    W26: 'لم يكن الطالب مسجلًا في المقرر في تاريخ المحاضرة.',
  },
  lectures: {
    // Errors
    timesRequired: 'التاريخ ووقت البداية ووقت النهاية مطلوبة',
    endBeforeStart: 'وقت النهاية يجب أن يكون بعد وقت البداية',
    alreadyExists: 'توجد محاضرة لهذا المقرر في الموعد نفسه',
    nothingNew: 'لا توجد محاضرات جديدة في هذه الفترة',
    tooMany: 'الحد الأقصى 200 محاضرة في المرة الواحدة',
    recordedNotStarted: 'سُجّل حضور هذه المحاضرة، فلا يمكن نقلها إلى موعد لم يبدأ بعد',
    notStarted: 'يبدأ تسجيل الحضور عند بداية المحاضرة',
    dayEnded: 'انتهى يوم المحاضرة. تسجيل الحضور وتعديله للإدارة فقط',
    // Labels
    status: { PRESENT: 'حاضر', LATE: 'متأخر', ABSENT: 'غائب', NONE: 'لم يُسجَّل' },
    state: {
      CANCELLED: 'ملغاة', MISTAKE: 'أُضيفت بالخطأ', NOT_STARTED: 'لم تبدأ', NO_STUDENTS: 'لا يوجد طلاب',
      NOT_RECORDED: 'لم يُسجَّل الحضور', PARTLY: 'الحضور ناقص', RECORDED: 'سُجّل الحضور',
    },
    page: {
      lectures: 'المحاضرات', missing: 'محاضرات ينقصها الحضور', mine: 'محاضراتي', attendance: 'سجل الحضور',
      today: 'اليوم', next: 'القادمة', past: 'السابقة',
    },
    action: {
      add: 'إضافة محاضرة', addWeekly: 'إضافة محاضرات أسبوعية', cancel: 'إلغاء المحاضرة', mistake: 'أُضيفت بالخطأ',
      record: 'تسجيل الحضور', restPresent: 'تحديد الباقين حاضرين', save: 'حفظ الحضور',
    },
    // Notes and empty lists
    exists: 'موجودة بالفعل',
    outside: 'خارج تواريخ الفصل',
    teacherUntilMidnight: 'يمكن للمعلم التسجيل حتى نهاية اليوم',
    recordToday: 'سجّل الحضور قبل نهاية اليوم',
    totals: 'حاضر: {present}، متأخر: {late}، غائب: {absent}، لم يُسجَّل: {notRecorded}',
    studentTotals: 'حاضر: {present}، متأخر: {late}، غائب: {absent}',
    saved: 'تم حفظ الحضور',
    stillMissing: 'بقي طلاب بلا تسجيل. عددهم: {count}',
    conflict: 'غيّر شخص آخر حضور بعض الطلاب، ولم يُحفظ شيء. راجع حضورهم ثم احفظ مرة أخرى',
    notInList: 'لم يُحفظ حضور بعض الطلاب لأنهم ليسوا في القائمة. عددهم: {count}',
    others: 'طلاب لم يكونوا مسجلين في هذا التاريخ',
    noStudents: 'لا يوجد طلاب في هذه المحاضرة',
    noLectures: 'لا توجد محاضرات',
    noNextLectures: 'لا توجد محاضرات قادمة',
    noPastLectures: 'لا توجد محاضرات سابقة',
    // NEW TEXTS: not in the requirements, for the project owner to review
    notScheduled: 'المحاضرة ملغاة أو أُضيفت بالخطأ، فلا يمكن تعديلها',
    new: {
      date: 'التاريخ', start: 'وقت البداية', end: 'وقت النهاية', weekday: 'اليوم', from: 'من تاريخ', to: 'إلى تاريخ',
      addTime: 'إضافة موعد', removeTime: 'إزالة الموعد', preview: 'عرض المحاضرات', create: 'إنشاء المحاضرات',
      selected: 'عدد المحاضرات المختارة: {count}', changeTimes: 'تغيير الوقت', edit: 'تعديل الموعد',
      search: 'ابحث بالاسم', allClasses: 'كل الصفوف', allStates: 'كل الحالات', filter: 'عرض',
      history: 'سجل التغييرات', savedBy: 'سُجّل بواسطة: {name} بتاريخ {date}',
      // Added in task 3: allSubjects, allTeachers, takeOut, warningDate, warningSubjectDate, warningName (short
      // names for the weekly preview), confirm (title and text of each confirmation). See ar.ts
    },
  },
  bulk: {
    noAnswer: 'تعذّر الحفظ. تحقق من الاتصال وحاول مرة أخرى',
    new: { leave: 'لم تُحفظ اختياراتك بعد. هل تريد مغادرة الصفحة؟' },
  },
} as const
```

Everything in the groups `new` and the text `notScheduled` is not in the requirements and needs the review of the project owner. "جارٍ التنفيذ…" is `ui.pending` of FA. "تراجع", "أُضيف بالخطأ", "الصفحة غير موجودة", the text of 3.6 for the dates and the texts of AS 19.2, 20.2, 20.4 and 20.10 exist in AS.

## 11. Audit entries

The eight actions of 12.1 join `AuditAction`. One entry per lecture, and for attendance one per student (12.2), written with `recordAuditLogs` in the same transaction (12.5).

| Action | `details` besides `warnings` |
|--------|------------------------------|
| `lecture_created` | `lectureId`, `offeringId`, `old: null`, `new: { day, start, end }` |
| `lecture_updated` | the same with both slots |
| `lecture_cancelled`, `lecture_added_by_mistake`, `lecture_restored` | `lectureId`, `offeringId`, `day`, `start`, `end`, `old` and `new` status |
| `attendance_recorded`, `attendance_changed`, `attendance_cleared` | `lectureId`, `offeringId`, `day`, `start`, `end`, `studentId`, `classId`, `old`, `new` |

- Only IDs, days, times and statuses. Warnings have names of teachers and subjects, no phone or ID number (12.6).
- For several lectures each entry has the warnings of the whole action, as admin confirmed them.
- `hasAcademicRecords` gets one query: a status that is not null with this student and membership, also of a cancelled lecture (12.10).

## 12. Testing

| Level | Scenarios |
|-------|-----------|
| Unit | `time.ts`: edges of 6.2 to 6.5, both nights of the clock change, a new clock rule, overlap (1.3), weekly slots with 200 and 201 lectures, holidays, existing ones |
| Unit | `checks.ts`: grouping of 1.5. `planBulk`, `reduce`: the table of §7.1, and random orders of lost, late and repeated requests of two pages |
| Unit | Messages: exact texts. `views.ts`: exact keys. `save-route.ts`: origin, size, type |
| Integration | Constraints: bad times, equal starts, DELETE and TRUNCATE on 3 tables, UPDATE on `attendance_values` |
| Integration | The list: each row of the table of §4.1, and random actions compared with a second implementation without SQL |
| Integration | Each operation: success, each error, each warning with and without confirmation, exact entries, rollback when the entry fails |
| Integration | Each page query, with each state, page 2, and the IDs of other people |
| Integration, parallel | The table of §6 |
| Integration | The matrix of §9 for pages, actions and the route |
| Component | `AttendanceForm`: choices, search, totals, conflict, taps while saving |
| End-to-end, 360px | Admin adds weekly lectures; teacher records; offline, lost answer, 20 seconds, two people; student sees the status; leaving with unsaved choices |
| Final check | Search in `src/`: no import of attendance in `lib/grades`; no writes to the 3 tables outside `queries/` |

**Already tried** with a trial version of the code, on PostgreSQL 16.16:

| Test | Result |
|------|--------|
| Schema and raw SQL after the migrations of AS | Valid, no difference |
| List: 7 scenarios, and 12 seeds of random actions against a second implementation | Equal. Five mistakes put into the SQL on purpose were all found |
| Lecture operations | 5 tests: warnings, refusals, history, repeated requests |
| Saving | 5 tests; 30 rounds of different students, 30 of the same students, 40 against moving, cancelling and deactivation: no deadlock, nothing lost |
| `planBulk` and `reduce` | 5,000 random stories of two pages: never "saved" without being saved, never a foreign status overwritten without a conflict |
| Page queries | States, sections, missing list, totals, student pages, hidden attendance |
| Clock | §3, also with the computer in another time zone |
| Browser (Chromium, production build) | 27 checks: 5 taps, offline, lost answer, 20 seconds without an answer, second try in 0.1 s, two fast taps, conflict, leaving by link, back button, form and reload, a link during a hanging save, ended session |
| Route | Foreign and missing origin, no session, student, other teacher, claimed role, wrong ID, other content type, broken JSON, extra fields, same student twice, 300 KB: all refused |

**Not tried:** the pages of §8 except the recording page, the second list for admin and the dialog of W26 in the browser, the four Server Actions, the list of dates in `warningText()`, W24 in the operations of AS that did not exist then, Safari and Firefox, screen readers, and the bar together with the bottom navigation.

**Seed (12.11):** lectures of the last weeks, today and the next weeks for two offerings, relative to the real date, with present, absent and not recorded, one cancelled, one mistake and one with missing attendance.

## 13. Requirements coverage

Each entry: criterion → section. A script checked that all 125 criteria appear once and that every section exists.

| Requirement | Criterion → section |
|---|---|
| 1. Warnings for Lectures | 1.1 → 5.3; 1.2 → 5.3, 10; 1.3 → 3, 5.3; 1.4 to 1.5 → 5.3; 1.6 to 1.7 → 5.3 |
| 2. Adding One Lecture | 2.1 → 8.1; 2.2 → 3; 2.3 → 8.4, 10; 2.4 → 2.2, 5.1; 2.5 → 2.2, 5.1; 2.6 to 2.7 → 5.1 |
| 3. Weekly Lectures | 3.1 to 3.5 → 5.2; 3.6 → 5.2, 8.4; 3.7 to 3.8 → 3, 5.2; 3.9 to 3.10 → 5.1, 5.2 |
| 4. Changing Lectures | 4.1 to 4.4 → 5.1; 4.5 → 5.1, 8.2, 9; 4.6 → 5.1; 4.7 → 4.3, 5.1, 8.1; 4.8 to 4.10 → 5.1; 4.11 → 5.1, 4.2; 4.12 → 2.2 |
| 5. Attendance List | 5.1 to 5.5 → 4.1; 5.6 → 4.1, 8.2; 5.7 → 4.1, 4.2, 8.1; 5.8 to 5.9 → 4.1; 5.10 → 4.2, 7.5; 5.11 → 2.1, 4.1, 8.2; 5.12 → 10 |
| 6. Who and When | 6.1 → 2.1; 6.2 to 6.4 → 3, 7.2, 7.5; 6.5 → 3, 7.3; 6.6 → 7.5; 6.7 to 6.8 → 3, 7.2; 6.9 → 2.1, 7.1; 6.10 → 4.2, 12 |
| 7. Recording Page | 7.1 → 4.2, 7.5; 7.2 to 7.5 → 7.5; 7.6 → 7.4; 7.7 to 7.8 → 7.2, 10; 7.9 to 7.10 → 7.4; 7.11 → 7.1; 7.12 → 7.4; 7.13 to 7.14 → 6, 7.1; 7.15 → 7.1; 7.16 → 6, 7.2; 7.17 → 7.5 |
| 8. Admin Pages | 8.1 → 8.1; 8.2 to 8.4 → 4.3, 8.1; 8.5 to 8.7 → 4.2, 8.1; 8.8 → 4.2, 10; 8.9 to 8.10 → 8.1 |
| 9. Teacher Pages | 9.1 to 9.3 → 8.2; 9.4 → 8.2, 9; 9.5 → 4.2, 8.2; 9.6 → 8.2; 9.7 → 8.2, 9; 9.8 → 4.2, 8.2, 10; 9.9 → 8.2, 9 |
| 10. Student Pages | 10.1 to 10.8 → 8.3; 10.9 → 9; 10.10 → 8.3, 10 |
| 11. Permissions | 11.1 to 11.2 → 9; 11.3 to 11.5 → 7.2, 9; 11.6 → 6, 7.2; 11.7 → 8.2, 9; 11.8 → 7.3, 9; 11.9 → 7.2; 11.10 → 7.3, 9 |
| 12. Audit and Safe Changes | 12.1 to 12.3 → 11; 12.4 → 7.1; 12.5 to 12.6 → 11; 12.7 → 5.2, 8.4; 12.8 → 5.1, 7.1; 12.9 → 2.1, 2.2; 12.10 → 11; 12.11 → 12 |

**One function for the origin check:** `hasOwnOrigin(headers)` in `src/lib/security/origin.ts` (books-library §10) replaces `isSameOrigin` of §7.3 (decided 2026-12-27).

## 14. Changes of the requirements (approved 2026-12-27)

| Criterion | Problem | New text |
|-----------|---------|----------|
| 7.16 | A teacher has the page open, and admin marks the lecture as a mistake. 7.16 wants the text of AS 20.10, but 11.5 wants the same answer as for a wrong ID (AS 20.2). The design follows 11.5, so nobody learns that the lecture exists | WHEN the lecture was moved or cancelled after the page was opened, THE system SHALL save nothing and show the message of AS 20.10; WHEN it was marked "أُضيفت بالخطأ", THE system SHALL do the same for admin and answer a teacher as in 11.5 |
| 7.3 | 40 rows do not fit on a phone screen, so the user must scroll to reach a student | WHEN a list has 40 students and 3 of them are absent, THE page SHALL need at most 5 taps, not counting scrolling, from the open list to the saved attendance |

## 15. Changes to earlier specs, risks, build order

**`academic-structure`** (build these with its tasks if they are still open, else as the first task here)

| Where | Change |
|-------|--------|
| `change.ts` | Third parameter `lock` of `runChange`; optional `refused: { id, error }[]` in the error of `Outcome` |
| `calendar.ts` | `hebronNow()` |
| `warnings.ts`, `i18n/warnings.ts` | W19 to W26, W24 in `AUTOMATIC_GOES_ON`, a list of dates in `warningText()` |
| `server-context.ts` | `authorizeChange()` returns an actor with `id` and `role` |
| The operations of §5.3 | One call of `clashWarnings()`. `updateClass` leaves the list of AS §5.3 |
| `transferStudent`, `undoMembership`, everything that writes `enrollment_moves` | Set `created_at` to `c.now`, because D10 depends on it. The default of Prisma is right too (the time of the call, tested), but a raw INSERT would get the start of the transaction, before the wait for the lock |
| `later-specs.ts` | The query of §11 |

**`foundation-auth`:** eight names in `AuditAction`; `formatDay`, `formatWeekday`, `formatSlot`; the scan test accepts `authorizeChange` in route handlers too, and requires `hasOwnOrigin(request.headers)` in every handler that changes data; the seed; navigation links and the height variable; the schema test gets the exception for `time`.

**`grades`:** uses §7.4. Its design must not copy the form.

**`.kiro/steering/database.md`:** the exception for `date` and `time` columns.

**Risks**

| Risk | Answer |
|------|--------|
| A new kind of end or move in AS changes who is on a list | One definition, and the random test against the second implementation. It must run with every change of AS |
| Clock rules change | §3: update Node.js in time. Lectures never move |
| The number of 8.3 grows with the years | 0.6 s for 5 years, loaded separately. If it gets slow: only the current and the last academic year, after asking the owner |
| Several hundred students in one offering | The form is one page (7.1). Measured up to 250 students on the server, not in the browser |
| No general rate limit for the route | `security.md` asks for one per IP and user. It exists for no action yet. It belongs in one place for all routes, best at the proxy: decide before hosting |

**Build order for the tasks**

1. Changes in AS and FA, schema, raw SQL, constraint tests
2. `time.ts`, `hebronNow`, formats, clock tests
3. `withAttendanceList` with the scenarios and the random test
4. `checks.ts`, `createLectures`, W19 to W23; then `updateLectures`, `closeLectures`, `restoreLecture`
5. `clashWarnings` in the operations of AS, `hasAcademicRecords`
6. `bulk-save`: `plan.ts`, `state.ts`, hook, guard, bar
7. `saveAttendance`, `save-route.ts`, the route, parallel tests
8. Recording page for teacher and admin, with W26 and the history
9. Page queries and `views.ts`; admin pages with weekly preview and selection
10. Teacher pages, student pages, additions to existing pages, dashboards, navigation
11. Seed, end-to-end tests, permission matrix, check of all criteria
