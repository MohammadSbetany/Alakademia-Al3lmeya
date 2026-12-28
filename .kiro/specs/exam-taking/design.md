# Design Document

**Status:** approved, 2026-12-27. Requirements: [requirements.md](requirements.md) (150 criteria). Builds on [foundation-auth](../foundation-auth/design.md) (FA), [academic-structure](../academic-structure/design.md) (AS), [lectures-attendance](../lectures-attendance/design.md) (LA) and [question-bank-exams](../question-bank-exams/design.md) (QE).

Numbers such as 6.7 are criteria of the requirements. "§5" is a section of this document, "QE §6" one of that design. GR, RP and PE are `grades`, `results-publishing` and `practice-exams`. Code blocks come from the prototype, where they were type-checked and run on PostgreSQL 16.16 with Prisma 7.10.1 and Next.js 16.5.3. It was deleted with task 31; Git keeps it. §14 says what was tested and what was not.

## 1. Overview and key decisions

One attempt is one row. It says when it ends, and everything else follows from that. The browser gets all questions at once, keeps choices that are not saved, and sends them again until the server confirms them. The server alone decides what counts.

| # | Decision | Reason |
|---|----------|--------|
| D1 | One column `ends_at` says when an attempt ends. At the start it is the deadline. A submission, a makeup exam or a withdrawal moves it back to that moment and writes `end_kind`. **Running means: now is before `ends_at`** | The automatic end needs no job and no second condition that somebody can forget (3.5). At the deadline nothing happens in the database, and nothing can fail |
| D2 | A change of the duration, the end or a makeup exam moves `ends_at` of the running attempts in the same transaction | An ended attempt never opens again, also after a later end (3.8). Calculating the deadline from the exam at each request could not do this |
| D3 | A request counts from the moment its whole body has reached the server, before any wait for the database | A slow database costs the student nothing. A request that was opened before the deadline and filled in later is late |
| D4 | Every choice has two numbers: the number of the page that made it, and its place in this page. The larger pair wins, in the database | One rule for quick changes, wrong order, repetition, two tabs and a phone that comes back (5.4, 5.5, 6.6). No clock of a device is used |
| D5 | Opening the running exam raises the page number of the attempt. Only a request with this number may save or submit | "The page that was opened last" (6.7) without a connection that stays open |
| D6 | Three route handlers, no Server Action | Server Actions of one page run one after the other and stop working after a new version of the site is installed. An exam must survive both. LA §7 has the same reason |
| D7 | The page of the running exam contains no question. A `POST` brings them, and they live only in the memory of the component | Preloading, the back button and a cache can show nothing, and opening a page never changes data (13.5, 16.5) |
| D8 | The order of the questions is stored at the start, also without shuffling. The order of the options is calculated from a random seed that never leaves the server | A removed question returns to its old place, an added one comes last, and moving a question in the exam changes no running attempt (4.7, 8.3, 8.4) |
| D9 | Every answer of the server says how long the attempt still runs, and has a short mark (`tag`) for the content. Only when the mark is new, the questions come again | A correction reaches the page with the next answer (8.1). The mark does not change when only the correct answer changes (8.5) |
| D10 | Points are calculated when somebody reads them, by one SQL query. Nothing is stored | Corrections apply at once (10.4), and saving never touches a correct answer (13.3) |
| D11 | The limit of 120 requests is counted in the memory of the server. The makeup request of QE 11.6 counts too | It protects the database, so it must not need it. With several servers the real limit is a little higher. Every change holds the row of its user, so a flood of an action without a limit keeps admin from deactivating this user |

**Files**

```
src/lib/exams/
├── attempts.ts         # startAttempt, openAttempt, saveAnswers (also submits)
├── attempt-rules.ts    # Shuffling, order, content mark. Pure
├── intro-answers.ts    # Check of the answers before the exam. Pure
├── attempt-route.ts    # The common beginning of the three routes
└── request-limit.ts    # 120 requests per minute
src/lib/db/queries/
├── own-exams.ts        # Own exam, own period, states, open exams. No correct answers
├── exam-attempts.ts    # Reads and writes of attempts, also for spec 6: startedStudents, answeredIntro, moveDeadlines, endWithdrawn, hasAttempts. No correct answers
└── exam-results.ts     # Points, results, lists for staff. Reads answer_keys
src/lib/auth/exam-link.ts    # The only address a login may return to
src/app/api/exams/[id]/attempt/route.ts      # POST: start
src/app/api/attempts/[id]/page/route.ts      # POST: this page is in use
src/app/api/attempts/[id]/answers/route.ts   # PUT: save, submit, ask for changes
src/app/exams/[id]/page.tsx, attempt/page.tsx
src/app/student/exams/page.tsx
src/components/exam-taking/  # ExamScreen, ExamBar, QuestionPager, SubmitDialog, StartExam, EndText, EndedHere, ResultView, attempt-client.ts, kept-choices.ts
src/components/exams/        # ExamLink, AttemptList, AttemptView, IntroAnswers (staff)
```

## 2. Data model

### 2.1 Prisma schema additions

```prisma
enum AttemptEnd {
  SUBMITTED // By the student
  REPLACED // The student started a makeup exam (9.3)
  WITHDRAWN // Admin withdrew the makeup exam (9.5)
}

// One student takes one exam or makeup exam once
model ExamAttempt {
  id            String      @id @default(uuid()) @db.Uuid
  examId        String      @map("exam_id") @db.Uuid
  studentId     String      @map("student_id") @db.Uuid
  makeupId      String?     @unique @map("makeup_id") @db.Uuid
  enrollmentId  String      @map("enrollment_id") @db.Uuid // 10.7
  startedAt     DateTime    @map("started_at") @db.Timestamptz(3)
  endsAt        DateTime    @map("ends_at") @db.Timestamptz(3) // The deadline. A submission moves it back to its own moment. Running = before it
  endKind       AttemptEnd? @map("end_kind") // Null: running, or ended by the time
  endsSetAt     DateTime    @map("ends_set_at") @db.Timestamptz(3) // When ends_at was written last
  questionOrder String[]    @map("question_order") @db.Uuid // Exam questions at the start, in the order of this attempt. Later ones come after them
  optionSeed    String?     @map("option_seed") @db.Uuid // Null: the options are not shuffled. Never sent to the browser
  pageNumber    Int         @default(0) @map("page_number") // The page in use: the one that was opened last (6.7)

  exam         Exam              @relation(fields: [examId], references: [id], onDelete: Restrict)
  student      User              @relation(fields: [studentId], references: [id], onDelete: Restrict)
  makeup       ExamMakeup?       @relation(fields: [makeupId, examId, studentId], references: [id, examId, studentId], onDelete: Restrict)
  enrollment   Enrollment        @relation(fields: [enrollmentId], references: [id], onDelete: Restrict)
  answers      ExamAnswer[]
  introAnswers ExamIntroAnswer[]

  @@unique([id, examId]) // Target for the answers
  @@index([examId, studentId, startedAt])
  @@index([studentId, endsAt])
  @@index([enrollmentId])
  @@map("exam_attempts")
}

model ExamAnswer {
  attemptId  String   @map("attempt_id") @db.Uuid
  questionId String   @map("exam_question_id") @db.Uuid
  examId     String   @map("exam_id") @db.Uuid // So that the database refuses a question of another exam
  optionKey  Int      @map("option_key") @db.SmallInt
  page       Int // With `place`: the order of the choices (6.6)
  place      Int
  savedAt    DateTime @map("saved_at") @db.Timestamptz(3) // When the request had arrived

  attempt  ExamAttempt  @relation(fields: [attemptId, examId], references: [id, examId], onDelete: Restrict)
  question ExamQuestion @relation(fields: [questionId, examId], references: [id, examId], onDelete: Restrict)

  @@id([attemptId, questionId])
  @@index([questionId])
  @@map("exam_answers")
}

// Written with the start and never changed (18.7). Only admin reads it (18.8)
model ExamIntroAnswer {
  attemptId  String @map("attempt_id") @db.Uuid
  questionId String @map("intro_question_id") @db.Uuid
  text       String? // Open question
  boxes      Int[]   @db.SmallInt // Checkboxes: places in ExamIntroQuestion.boxes, from 0

  attempt  ExamAttempt       @relation(fields: [attemptId], references: [id], onDelete: Restrict)
  question ExamIntroQuestion @relation(fields: [questionId], references: [id], onDelete: Restrict)

  @@id([attemptId, questionId])
  @@index([questionId])
  @@map("exam_intro_answers")
}
```

The other side of each relation is in `User`, `Enrollment`, `Exam`, `ExamQuestion`, `ExamMakeup` and `ExamIntroQuestion`.

### 2.2 Raw SQL

```sql
-- 1. One attempt in the exam itself, also for parallel requests (9.1). For a makeup exam, the unique makeup_id does it
CREATE UNIQUE INDEX exam_attempts_one_in_exam ON exam_attempts (exam_id, student_id) WHERE makeup_id IS NULL;

-- 2. Values. Prisma leaves its lists nullable, and a check accepts NULL
ALTER TABLE exam_attempts ALTER question_order SET NOT NULL;
ALTER TABLE exam_intro_answers ALTER boxes SET NOT NULL;
ALTER TABLE exam_attempts
  ADD CONSTRAINT exam_attempts_times CHECK (ends_at >= started_at AND ends_set_at >= started_at),
  -- An action ends an attempt at its own moment or, for a request that waited, a little earlier. Never in the future
  ADD CONSTRAINT exam_attempts_end CHECK (end_kind IS NULL OR ends_at <= ends_set_at);
ALTER TABLE exam_answers
  ADD CONSTRAINT exam_answers_values CHECK (option_key BETWEEN 1 AND 4 AND page >= 1 AND place >= 1);
ALTER TABLE exam_intro_answers
  ADD CONSTRAINT exam_intro_answers_one CHECK (
    CASE WHEN text IS NULL THEN cardinality(boxes) BETWEEN 1 AND 10 AND boxes <@ '{0,1,2,3,4,5,6,7,8,9}'::smallint[]
    ELSE cardinality(boxes) = 0 AND text <> '' AND char_length(text) <= 1000 END
  );

-- 3. Nothing is deleted (16.4). The function exists since academic-structure
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['exam_attempts', 'exam_answers', 'exam_intro_answers'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_delete BEFORE DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
    EXECUTE format('CREATE TRIGGER refuse_truncate BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
END;
$$;
CREATE TRIGGER refuse_update BEFORE UPDATE ON exam_intro_answers
  FOR EACH ROW EXECUTE FUNCTION refuse_history_change();
CREATE TRIGGER refuse_new_start BEFORE UPDATE OF id, exam_id, student_id, makeup_id, enrollment_id, started_at, question_order, option_seed
  ON exam_attempts FOR EACH ROW EXECUTE FUNCTION refuse_history_change();

-- 4. An ended attempt never runs again (3.8)
CREATE FUNCTION keep_attempt_ended() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.end_kind IS NOT NULL OR NEW.ends_set_at >= OLD.ends_at AND NEW.ends_at > OLD.ends_at THEN
    RAISE EXCEPTION 'This attempt has ended';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER keep_attempt_ended BEFORE UPDATE OF ends_at, end_kind, ends_set_at ON exam_attempts
  FOR EACH ROW EXECUTE FUNCTION keep_attempt_ended();

-- 5. An ended attempt gets no answer (16.6). `saved_at` is the time that decides
CREATE FUNCTION refuse_late_answer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.attempt_id, NEW.exam_question_id) <> (OLD.attempt_id, OLD.exam_question_id)
    OR NOT EXISTS (SELECT 1 FROM exam_attempts a WHERE a.id = NEW.attempt_id AND a.end_kind IS NULL AND NEW.saved_at < a.ends_at)
  THEN
    RAISE EXCEPTION 'This attempt has ended';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER refuse_late_answer BEFORE INSERT OR UPDATE ON exam_answers
  FOR EACH ROW EXECUTE FUNCTION refuse_late_answer();
```

### 2.3 Notes

- `ends_at` before `now()` cannot be a check of the database, because time passes without a change. The trigger compares with `ends_set_at` instead, which is written with every change of `ends_at`. So the database itself refuses to open an ended attempt again.
- (Added 2026-12-28:) the clock of the server can be set back, and then `now` is before the start of an attempt. `exam_attempts_times` would refuse such an end, and the student could not submit. So every query that ends an attempt or moves its deadline writes `GREATEST(now, started_at)` (`notBeforeStart` in `queries/exam-attempts.ts`: `submitAttempt`, `replaceRunning`, `moveDeadlines`, `endWithdrawn`).
- The foreign key `(makeup_id, exam_id, student_id)` makes an attempt in the makeup exam of somebody else impossible. `(exam_question_id, exam_id)` does the same for a question of another exam.
- `exam_intro_answers.intro_question_id` is `Restrict`: this is the refusal that QE §10 waits for.
- 500 students with 50 answers are 25,000 short rows for one exam. No old rows are deleted (16.4).

## 3. Own exams and states

`own-exams.ts` has the one definition of "own exam" with its period, and everything asks it: list, exam page, start, dashboard, and the check for spec 10.

```typescript
/**
 * When this student was in which offering, without what was "added by mistake" (1.3). The same rule as offeringAccess()
 * of academic-structure: the time with an earlier class counts, also when the later class was a mistake.
 */
const periods = (studentId: string) => Prisma.sql`
  SELECT en.id, en.offering_id, en.started_on, COALESCE(en.ended_on, cm.ended_on) AS ended_on
  FROM enrollments en JOIN class_memberships cm ON cm.id = en.membership_id
  WHERE en.student_id = ${studentId}::uuid AND cm.mistake_action_id IS NULL
  UNION ALL
  SELECT en.id, en.offering_id, en.started_on, mv.moved_on
  FROM enrollment_moves mv
  JOIN enrollments en ON en.id = mv.enrollment_id
  JOIN class_memberships fm ON fm.id = mv.from_membership_id
  WHERE en.student_id = ${studentId}::uuid AND fm.mistake_action_id IS NULL`

/** 8.9: false when the only enrollment in this offering was "added by mistake" */
export const inOffering = (studentId: string, offeringId: Prisma.Sql) => Prisma.sql`EXISTS (
  SELECT 1 FROM (${periods(studentId)}) p WHERE p.offering_id = ${offeringId}
)`

/** All exams of the offerings in which the student is or was */
const everywhere = (studentId: string) =>
  Prisma.sql`e.offering_id IN (SELECT p.offering_id FROM (${periods(studentId)}) p)`

/**
 * The own exams among `only`, with the own period (m: the valid makeup exam), the running attempt (r), the attempt in
 * the own period (here), the one that counts (last), and the enrollment of 10.7 (en).
 */
const ownExams = (studentId: string, now: Date, only: Prisma.Sql) => Prisma.sql`
  SELECT e.id, e.offering_id, e.type, e.name, e.duration_minutes,
    m.id AS makeup_id, m.id IS NOT NULL AS is_makeup,
    COALESCE(m.starts_at, e.starts_at) AS starts_at, COALESCE(m.ends_at, e.ends_at) AS ends_at,
    r.id AS running_id, r.ends_at AS running_ends_at, here.id AS here_id,
    last.id AS last_id, last.ends_at AS last_ends_at, last.end_kind AS last_end_kind,
    en.id AS enrollment_id, en.ended_on IS NULL AS enrolled,
    ${isReleased(now)} AS released, ${isVisibleTo(studentId, now)} AS visible
  FROM exams e
  LEFT JOIN LATERAL (
    SELECT x.* FROM exam_makeups x
    WHERE x.exam_id = e.id AND x.student_id = ${studentId}::uuid AND x.withdrawn_at IS NULL
    ORDER BY x.created_at DESC, x.id LIMIT 1
  ) m ON true
  LEFT JOIN LATERAL (
    SELECT a.* FROM exam_attempts a
    WHERE a.exam_id = e.id AND a.student_id = ${studentId}::uuid AND a.end_kind IS NULL AND a.ends_at > ${now}::timestamptz
    ORDER BY a.started_at DESC LIMIT 1
  ) r ON true
  LEFT JOIN exam_attempts here
    ON here.exam_id = e.id AND here.student_id = ${studentId}::uuid AND here.makeup_id IS NOT DISTINCT FROM m.id
  LEFT JOIN LATERAL (
    SELECT a.* FROM exam_attempts a LEFT JOIN exam_makeups w ON w.id = a.makeup_id
    WHERE a.exam_id = e.id AND a.student_id = ${studentId}::uuid AND w.withdrawn_at IS NULL
    ORDER BY a.started_at DESC, a.makeup_id NULLS LAST LIMIT 1
  ) last ON true
  JOIN LATERAL (
    SELECT p.* FROM (${periods(studentId)}) p WHERE p.offering_id = e.offering_id
    ORDER BY p.ended_on DESC NULLS FIRST, p.started_on DESC, p.id LIMIT 1
  ) en ON true
  WHERE ${only} AND e.published_at IS NOT NULL AND e.cancelled_at IS NULL AND (
    m.id IS NOT NULL
    OR EXISTS (SELECT 1 FROM exam_attempts a WHERE a.exam_id = e.id AND a.student_id = ${studentId}::uuid)
    OR EXISTS (
      SELECT 1 FROM (${periods(studentId)}) p
      WHERE p.offering_id = e.offering_id AND p.started_on <= ((e.ends_at - interval '1 millisecond') AT TIME ZONE 'Asia/Hebron')::date
        AND (p.ended_on IS NULL OR p.ended_on >= ((e.ends_at - interval '1 millisecond') AT TIME ZONE 'Asia/Hebron')::date)
    )
  )`

/** The own period has started and not ended */
const isOpen = (now: Date) => Prisma.sql`(o.starts_at <= ${now}::timestamptz AND o.ends_at > ${now}::timestamptz)`

/** 2.1. The operation that starts an attempt asks exactly the same */
const canStart = (now: Date) => Prisma.sql`(
  ${isOpen(now)} AND o.here_id IS NULL AND (o.is_makeup OR (o.enrolled AND NOT o.released))
)`

/** The table of 1.4, in its order */
const state = (now: Date) => Prisma.sql`CASE
  WHEN o.running_id IS NOT NULL THEN 'RUNNING'
  WHEN o.starts_at > ${now}::timestamptz THEN 'NOT_YET'
  WHEN ${canStart(now)} THEN 'OPEN'
  WHEN o.visible THEN 'VISIBLE'
  WHEN o.last_id IS NOT NULL THEN 'ENDED'
  ELSE 'MISSED' END`
```

- **Periods with a class.** The rule is that of `offeringAccess()` in AS: an enrollment "added by mistake" does not count, but the time in an earlier class does. A student with only such an enrollment has no own exams, whatever else exists (1.3).
- `ownExamPage()` gives one group in pages of 20: `items`, `total`, `page` and `pages`, as the lists of lectures (`queries/pages.ts` has the shared part). A page number after the last page gives the last page.
- The states of 1.4 are one `CASE` in SQL, in the order of the table. `ENDED` covers both ended rows, and `ExamBadges` chooses the text by `lastEndKind`: only `SUBMITTED` was sent by the student. `canStart` is separate, because a student can have a running attempt in the exam and an open makeup exam at the same time (9.3). The page then shows both buttons.
- **Groups of 1.1.** "الآن" = running or can start. A submitted exam moves to "السابقة" at once, also before its period ends.
- `openExams(tx, studentId, now, subjectId?)` in `src/lib/db/queries/own-exams.ts` is 10.8, for spec 10. One entry for each exam, also a demo exam, with `examId`, `type`, `name` (null for the midterm and the final), `subjectId` and `endsAt`, the latest end first. `endsAt` is the later one of the own period and of a running attempt, so a first attempt that still runs beside a makeup exam is included. It is the only query in this file that also looks at cancelled exams: one with a running attempt counts until the deadline of the attempt.

## 4. Starting, saving and submitting

### 4.1 The three requests

| Request | Body | What it does |
|---------|------|--------------|
| `POST /api/exams/[id]/attempt` | Answers of Requirement 18 | `startAttempt`: returns the ID of the attempt |
| `POST /api/attempts/[id]/page` | `{}` | `openAttempt`: next page number, all questions in the order of the attempt, saved answers, remaining time |
| `PUT /api/attempts/[id]/answers` | `page`, `tag`, `choices`, `submit` | `saveAnswers`: saves the choices, and with `submit` ends the attempt in the same transaction. With an empty list it only asks for changes |

```typescript
export type Arrived = { id: string; arrivedAt: Date }

/** The common beginning of the three routes of an attempt */
export async function attemptRoute<S>(
  request: Request, params: Promise<{ id: string }>, schema: z.ZodType<S>,
  work: (ctx: ChangeContext, arrived: Arrived, input: S) => Promise<Outcome<unknown>>
): Promise<Response> {
  if (!hasOwnOrigin(request.headers)) return forbidden()
  const input = await readInput(request, schema)
  // After the whole body: nobody can open a request before the deadline and choose the answers later.
  // Before the database: waiting for it costs the student no time
  const arrivedAt = new Date()
  const ctx = await authorizeChange(['STUDENT']) // Without a session: a redirect, which the page understands (6.8)
  if (!ctx) return forbidden()
  if (!mayAsk(ctx.actor.id, arrivedAt.getTime())) return answer(fail('auth.busy')) // Also counts a request with wrong input
  if (!input) return forbidden()
  const id = z.uuid().safeParse((await params).id)
  if (!id.success) return answer(fail('auth.forbidden'))
  try {
    return answer(await work(ctx, { id: id.data, arrivedAt }, input))
  } catch (error) {
    logUnexpectedError('A request of an exam attempt failed:', error)
    return answer(fail('auth.busy'))
  }
}
```

The body is read **before** `arrivedAt`. LA takes its time first, which is right for a list of attendance. Here a student could open a request one second before the deadline and send the body minutes later. Reading without a session is harmless: `readInput` accepts at most 256 KB.

What the page gets back:

```typescript
/** [question, option, page, place]: the page and the place in it say which of two choices is newer (6.6) */
export type Choice = [questionId: string, optionKey: number, page: number, place: number]
export type AttemptState =
  | {
      state: 'RUNNING'
      /** Milliseconds until the deadline. Never a time of the day, because the clock of the device can be wrong (3.3) */
      left: number; endsAt: string; tag: string
      /** Only when `tag` is not what the page has (8.1) */
      questions?: Shown[]
      /** Only for a page that was just opened (6.5) */
      page?: number; answers?: Choice[]
      /** Saved answers that are newer than what the page sent (6.6) */
      newer?: Choice[]
    }
  /** `lost`: how many of the choices in this request are not saved (7.7). `resultFrom`: 7.9, null when it has passed */
  | { state: 'ENDED'; by: 'SUBMITTED' | 'TIME' | 'REPLACED' | 'WITHDRAWN'; at: string; lost: number; resultFrom: string | null }
  | { state: 'CANCELLED' } | { state: 'OTHER_PAGE' }
```

### 4.2 `startAttempt`

1. Only students. `shareExam()`: from here nobody can change the exam, its questions, makeup exams or questions before the exam (2.9). Then the own attempts of this exam are locked, so the start of a makeup exam waits for a save in the first attempt. The time is read after both locks.
2. `ownExam()`. Null gives the text of AS 20.4, the same for a draft, a cancelled exam, the exam of others and an unknown ID (14.3).
3. An attempt in the own period exists: running gives its ID (2.7, 2.8), ended gives "أرسلت إجابات هذا الامتحان من قبل".
4. The start is compared with the arrival of the request, the rest of 2.1 with the time after the lock. The difference matters only for a request that waited over the end of the period: it would get an attempt of 0 seconds, so it is refused.
5. `checkIntroAnswers()`: the IDs must be those of now, else AS 20.10. Missing and too long answers come back with the ID of their question, for the marks of 18.3.
6. `INSERT … ON CONFLICT DO NOTHING`. If the same start was faster on another connection, its attempt is returned.
7. A running earlier attempt gets `REPLACED` (9.3). One audit entry.

`started_at` is the time after the lock, so waiting in a crowd costs no exam time.

### 4.3 `saveAnswers`

1. `shareExam()`, then the attempt with `FOR NO KEY UPDATE`. Not the own attempt, or only "added by mistake": AS 20.4 (8.9).
2. `end_kind` is set, or the request arrived at or after `ends_at`: nothing is saved. The answer says how it ended, and how many of the sent choices are not saved (7.7).
3. Cancelled: refused, the time goes on (8.7).
4. A question that does not belong to the exam, or a page number that was never given: nothing is saved, AS 20.2 (5.6). A removed question is only skipped.
5. Another page is in use: `OTHER_PAGE` (6.7).
6. One statement saves everything:

```sql
INSERT INTO exam_answers (attempt_id, exam_id, exam_question_id, option_key, page, place, saved_at)
    SELECT ${a.id}::uuid, ${a.examId}::uuid, n.*, ${arrivedAt}::timestamptz
    FROM unnest(${questions}::uuid[], ${options}::smallint[], ${pages}::int[], ${places}::int[]) n
    ON CONFLICT (attempt_id, exam_question_id) DO UPDATE
    SET option_key = EXCLUDED.option_key, page = EXCLUDED.page, place = EXCLUDED.place, saved_at = EXCLUDED.saved_at
    WHERE (exam_answers.page, exam_answers.place) < (EXCLUDED.page, EXCLUDED.place)
```

7. If the database kept a newer answer for one of them, the page gets it (`newer`) and shows it (6.6).
8. `submit`: `SUBMITTED`, audit entry. `ends_at` = arrival, or the time of the last saved answer if that is later: a save that arrived a moment after the submission but got the lock first counts, and no saved answer may lie after the end.

A submission that is sent twice finds the ended attempt and gets the same confirmation (7.5). A save that arrived before the submission but was slower is refused as well: an ended attempt never gets an answer (16.6).

### 4.4 Deadlines after a change of admin

Both are in `src/lib/db/queries/exam-attempts.ts`, and run with the exam locked by `lockExam()`.

| Function | What it does |
|----------|--------------|
| `moveDeadlines(tx, examId, now)` | 3.7: calculates the deadline of every **running** attempt again: start + duration, at most the end of its period, never before `now`. An ended one never opens again (3.8) |
| `endWithdrawn(tx, makeupId, now)` | 9.5: ends a running attempt of this makeup exam with `WITHDRAWN`. An ended one keeps how it ended |

`updateExam` and `changeMakeup` of QE call `moveDeadlines` after their update, `withdrawMakeup` calls `endWithdrawn`. They hold the lock of the exam, so no start or save is under way. An attempt keeps the period in which it was started: a makeup exam that admin gives meanwhile does not move the deadline of the running first attempt (9.2).

### 4.5 In the browser

`attempt-client.ts` is one class without React.

| Situation | What it does |
|-----------|--------------|
| A choice | Into the memory, into `localStorage` (IDs and numbers only), and out at once. One request at a time; choices made meanwhile go together with the next one. A request without choices does not hold one back, and a slow one only for a second (5.1): then a second request goes beside it, never a third. Each answer confirms only what its own request contained |
| No answer within 10 s, or no connection | Text of 6.1 with the number, again after 5 s (at once when the try took 10 s), on `online`, and when the page becomes visible |
| Nothing to save | Asks every 45 s for changes (8.1) |
| Remaining time | The server sends milliseconds. The page adds them to `performance.now()`, which a changed clock does not touch, at the middle between sending and receiving. An answer that took more than 3 s only corrects what cannot be true, for example after the phone slept. After a slow opening it asks once more |
| Phone slept | On `visibilitychange` it asks the server again (3.3) |
| Time is 0 | No more choices, everything waiting goes out, also beside a running request, text of 7.6. The server decides. If the page was a moment too early, it stays closed and asks again |
| Submission | Contains everything that is not saved, and does not wait for a running save. Without an answer nobody knows whether it arrived: the page asks at once. Choices made after a submission that did arrive are counted and shown as lost |
| A question that admin removes while its choice is on the way | The server skips it, so it is not called saved. It waits on the device, and goes out if the question returns (8.3) |
| Several tabs | They share the storage, so each change touches only its own questions |
| Redirect to the login | `fetch` with `redirect: 'manual'` sees it. The page stays, keeps the choices and shows the link of 6.8, with the ID of the exam |
| Page opened again | Choices of the device that are newer than the saved ones are sent (6.5), older ones are dropped, also with "المتابعة هنا" |
| Ended | The choices on the device are deleted, after the server has said how many did not arrive. If one of them was not in the last request, the page asks again with all. `EndedHere` does the same when the student opens the exam only later (7.7) |

The current question is remembered by its ID, so a change of the exam never moves the student to another one, except when this question was removed (15.5).

## 5. Concurrency

| Who | Locks, in this order |
|-----|----------------------|
| Start | Own user row (`FOR SHARE`), exam (`FOR SHARE`), own attempts of this exam (`FOR NO KEY UPDATE`), new attempt |
| Opening the page, save, submission | Own user row (`FOR SHARE`), exam (`FOR SHARE`), attempt (`FOR NO KEY UPDATE`) |
| Every change of staff (QE §6) | User row, subject, exam (`FOR NO KEY UPDATE`), then attempts |

"Exam" also means the queue in front of it (QE §6.1): a request that arrives while a change waits goes behind the change.

Students never wait for each other. A change of admin waits for the requests that are under way, and they wait for it.

| At the same moment | Result |
|--------------------|--------|
| Two starts of one student | One attempt, one entry (partial unique index) |
| Start and correction, cancelling, new dates, withdrawal | One after the other. The student gets the exam from before or from after |
| Save and submission | If the save is first, it counts. If not, it is refused |
| Save and deadline | The arrival decides (D3). A save that arrived in time and waited is still saved |
| Save and shorter time | The new end is the moment of the change. A save that arrived before it counts |
| Two pages | The one with the last number saves. The other gets `OTHER_PAGE` |
| Start of a makeup exam and save in the first attempt | One after the other on the row of the first attempt |

**Not closed:** AS marks an enrollment "added by mistake" while the student starts in the same milliseconds. Then W16 is missing in the dialog. The attempt stays, admin can restore the student, so no lock was added for it.

## 6. Secrecy

| Rule | How |
|------|-----|
| No question before the start | Before it, only `examSize()` runs: a number and a sum (13.6) |
| No question after the end | `openAttempt` and `saveAnswers` answer with `ENDED`, how and when the attempt ended, and the moment of 7.9, which the page of the exam shows too. About the answers they say only the number of lost choices, which the device itself sent (7.7, 7.8) |
| No correct answer before the release | `attempts.ts`, `own-exams.ts`, the routes and all client components never reach `answer_keys`. `studentResult()` has the check of QE 12.3 inside, and returns null |
| No sign in time or form | Saving reads no correct answer (13.3). The mark of the content is made from IDs, points and the time of a text correction, and is hashed |
| No original order | Questions have random IDs, options random keys. Questions that were added at the same moment are ordered by ID, not by place. The seed is never sent |
| After the end or a logout | D7. `pagehide` empties the page before the browser can keep it for its back button, and `pageshow` loads it again |

**Changes in the secrecy test of QE §9:**

- `exam-results.ts` joins the list of files that may read `answer_keys`. Of the student side, only `src/app/exams/[id]/page.tsx` may import it.
- The list of responses gets: the three groups of the list, the exam page, the result before the release, start, opening, save, a wrong question, the attempt of somebody else, and a request after the submission.
- **A second change** beside the correct answers: the places of all questions and the order of all options are turned round, and each key stays with its text. With shuffling, every response must stay the same byte for byte (13.4).
- Two leaks were built in on purpose, the result for staff and the questions without shuffling. The test found both.

## 7. Another person with the same two numbers

Phone number and ID number are the whole login. A person who knows both can log in as a classmate during an exam. The site cannot see who holds the phone, and cannot prevent this.

- The login on the second device ends the first session (FA 12.5). The page of the student stops, shows that the session ended, and keeps the choices (6.8).
- When the student logs in again, the other person is out, and the student continues with the saved answers.
- The entries `exam_attempt_started` and `exam_attempt_submitted` have the time and the IP address, as every entry of FA.
- If somebody submitted for the student, admin can give a makeup exam (QE 11.2), and its result counts.

## 8. Points and results

`examResults(tx, examIds, studentIds, now)` is the one operation of 10.5. It returns one row for every pair. `examResultsOf(tx, pairs, now)` returns the same rows for a list of pairs `{ examId, studentId }`, for grades (GR §19): one query for many offerings with different students. Both only make the list of pairs, the SQL behind it is one. An exam that does not exist has no row.

```typescript
export type ExamResult = {
  examId: string; studentId: string
  /** RUNNING: the counting attempt has not ended, so it has no points yet */
  kind: 'RESULT' | 'NO_SUBMISSION' | 'RUNNING'
  attemptId: string | null
  /** Exact decimals as text, without zeros at the end. `points` only with RESULT */
  points: string | null; total: string
  /** May this student see it now (QE 12.3)? Specs 8 and 9 show a student nothing before */
  visible: boolean
}
```

- Counting attempt: started last, without withdrawn makeup exams (9.4). Points: sum over the questions with state `IN` where the key of the answer is the correct key of the version in the exam. PostgreSQL adds the decimals exactly.
- `RUNNING` is not in the text of 10.5: the counting attempt has not ended, so there are no points and it is not "no submission" either. Specs 8 and 9 treat it as "not yet".
- `visible` is QE 12.3. A page for a student shows nothing without it.
- `studentResult()` adds the questions in the order of the attempt, the own and the correct option (11.2), or without an attempt the order of the exam (11.3). It asks `ownExam()` and `visible` itself, so no page can forget one of them.

| For staff | What |
|-----------|------|
| `attemptList(tx, examId, { teacherId, search, classId, state, page }, now)` | 12.1 and 12.2: a page of 20 (`Page`) and `totals` of all states. `search` comes from a cookie, because names must not be in an address |
| `studentAttempts(tx, { studentId, examId? }, { teacherId }, now)` | 12.5 and 12.6: all attempts of one student, the newest first, with `counts`. Without `examId` in every exam, with the name of exam and subject |
| `staffAttempt(tx, attemptId, { teacherId }, now)` | 12.3 to 12.5: one attempt with its `result` |
| `introAnswerList(tx, questionId, { classId, page })` | 18.8: who answered this question |
| `introAnswersOf(tx, attemptId)` | 18.8: the answers in one attempt, with the texts of the questions and boxes |

- `teacherId` is the teacher of the session, or null for admin. The right of a teacher is inside the query: an open assignment, students whose enrollment did not end early, counting attempts only. The two functions for the answers before the exam have no `teacherId`: only pages of admin may call them.
- **A deactivated account** (12.5): `attemptList` returns `deactivated` only to admin, and always `false` to a teacher. It is only shown. Nothing about the attempt changes: its time goes on, and it ends with its saved answers (3.4, 3.5, 8.10).
- **A teacher and a running attempt:** `staffAttempt` gives no question and no answer while it runs.
- `hasAcademicRecords` of AS (21.12) asks `hasAttempts(tx, membershipId)`: an attempt through an enrollment that belongs to this membership, or belonged to it before the subject moved to another class. For W16 (10.7).
- Every correction after the first start sets `exams.corrected_at` (QE 15.1). Grades needs it for its waiting results. `hooks.test.ts` proves it for every operation.

## 9. Exam link

- The address is `/exams/[id]`, for everybody. Students see the exam there. Admin and teachers are sent to `/admin/exams/[id]` or `/teacher/exams/[id]`, where QE checks their rights (17.8).
- Without a session the page redirects before it reads anything about the exam, so a real and an unknown ID get the same response (17.9).

```typescript
// The only address to which a login may return (exam-taking 17.5). The value from outside is checked as an ID,
// and the address is built here again, so no other site and no other page of this site is possible

const id = z.uuid()

/** Null for everything that is not exactly one ID */
export const readExamId = (value: unknown): string | null => id.safeParse(value).data?.toLowerCase() ?? null

export const examPath = (examId: string) => `/exams/${examId}`
```

- `requireAuth(examId)` redirects to `/login?exam=[id]`. The form keeps the ID in a hidden field, so it survives wrong tries. `loginUser` reads it with `readExamId()` and redirects to `examPath()`. **No address ever travels**, only an ID, so there is nothing that could point to another site (17.5).
- The session is checked before anything else, so the address gives no right (17.6).
- Both pages start in one fixed form, and the scan of permissions refuses every other form, so nothing about the exam can be read too early:

```typescript
const examId = readExamId((await params).id)
const { user } = await requireAuth(examId)
// /exams/[id]: every role may open the link, staff leave at once
if (!examId) redirect('/403')
if (user.role !== 'STUDENT') redirect(`/${user.role === 'ADMIN' ? 'admin' : 'teacher'}/exams/${examId}`)
// /exams/[id]/attempt
requireRole(user, ['STUDENT'])
```

- `ExamLink` for staff builds the text of 17.2 and uses the share functions of RP 3.6 to 3.11. If this spec is built first, it brings them.

## 10. Pages and components

| Page | Content |
|------|---------|
| `/student/exams` | "امتحاناتي": three groups, 20 per page |
| `/student/dashboard` | "لديك امتحان جارٍ", the open exams, the next exam and lecture (FA 20.10), and links. `currentExams()` in `own-exams.ts` reads the exams in one query |
| `/exams/[id]` | Data of 1.7, `MakeupRequest` of QE, start with the questions before the exam, end, result |
| `/exams/[id]/attempt` | `ExamScreen`. Redirects to `/exams/[id]` without a running attempt |
| `/admin/exams/[id]`, `/teacher/exams/[id]` | Get "محاولات الطلاب" and, while the exam runs, `ExamLink` |
| `/admin/exams/[id]/students/[studentId]` | All attempts of one student, "محتسبة", answers before the exam. Linked from the requests and the academic record (12.6) |
| `/teacher/exams/[id]/students/[studentId]` | Only the counting attempt |
| `/admin/exams/[id]/intro-answers` | Requirement 18.8 |

- **`ExamScreen`:** the bar with time, save state and "إرسال الإجابات" stays at the top while scrolling. On a window lower than 30 rem it does not stick, so that it never covers the question with very large text (4.3). One question is a `fieldset` with radio buttons: one tap, arrow keys, and the words of the screen reader come from the browser. (Since 2026-12-28:) the bar is a region with the name "الوقت المتبقي". The digits of the clock are hidden from a screen reader, which would read "25:05" as a time of the day; it gets the minutes in words, and the announcements of 15.4 stay as they are.
- **Shared with practice exams** (PE §15), so these three know nothing about saving, time or attempts:

| Component | Use |
|-----------|-----|
| `usePager(questions, answers)` with `QuestionPager` | One question, "السابق", "التالي", "كل الأسئلة". The ID of a question is any text. Without `points` none are shown. `onChoose(id, key)` does the saving, `note` puts something above a question |
| `SubmitDialog` | 7.1, 7.2 and the text of 7.4, in the `ConfirmDialog` of the site. It gets `sending` and `failed`, and calls `onSubmit` |
| `ResultItem` | One question of a result. `points` is optional, `children` stand below it, for example a button |

- The remaining time is a `timer` without announcements. Only the three texts of 15.4 are announced, and stay on the screen for 30 seconds beside the save state. The save state is announced only when the connection is lost or returns (15.3).
- What admin removed, added or changed about the time stays on the screen until the student presses "فهمت".
- `Message` takes the focus when the exam ends or stops, because the question with the focus is gone. This is the only move of the focus by the page.
- `resultsFrom()` in `src/lib/exams/rules.ts` gives the moment of 7.9. It looks only at the exam and the own period, never at the moment of `examReleases()`: that one contains the makeup exams of other students, so its date would show that somebody has one. "أو بعد ذلك" keeps the text true when the release waits for others. The exam screen gets the moment with `ENDED`, so a change of the end during the attempt is already in it.
- `StartExam` shows the button at the start time by a timer of the page and refreshes the data (2.6). The server checks the start anyway.
- `useLeaveGuard` of LA asks before leaving while choices are only on the device (4.9).
- `QuestionText` of QE shows the questions (4.8). Its font for Quran signs is loaded when the questions arrive, so it is there without a connection.
- With `cacheComponents`, Next.js would keep left pages in memory. It is off. If somebody turns it on, `ExamScreen` must be checked again (13.5).

## 11. Permissions

A = allowed, F = forbidden (page `/403`, or the text of AS 20.2), G = the text of AS 20.4, L = login, N = "الصفحة غير موجودة".

| Page or action | Admin | Teacher of the offering | Other teacher | The student | Another student | Visitor, deactivated |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| `/student/exams` | F | F | F | A | own list | L |
| `/exams/[id]` | to `/admin` | to `/teacher` | to `/teacher`, F | A | G | L |
| `/exams/[id]/attempt` | F | F | F | A | G | L |
| `startAttempt`, `openAttempt`, `saveAnswers` | F | F | F | A | G | L |
| "محاولات الطلاب", attempt | A | A, counting attempts | F | F | F | L |
| Answers before the exam | A | F | F | F | F | L |
| Wrong ID | N | F | F | G | G | L |

A teacher sees no phone number, no ID number, no earlier attempt and no answer before the exam. Nobody changes an attempt: there is no such operation.

## 12. Messages

`src/lib/i18n/messages/exam-taking.ts`. The block "NEW TEXTS" is not in the requirements and needs a look by the project owner.

```typescript
export const examTakingMessages = {
  examTaking: {
    listTitle: 'امتحاناتي', none: 'لا توجد امتحانات',
    group: { NOW: 'الآن', NEXT: 'القادمة', PAST: 'السابقة' },
    state: {
      RUNNING: 'جارٍ', NOT_YET: 'لم يبدأ بعد', OPEN: 'متاح الآن', VISIBLE: 'ظهرت النتائج',
      ENDED: 'تم إرسال الإجابات', TIME: 'انتهى الوقت', MISSED: 'لم يُقدَّم الامتحان',
    },
    makeup: 'امتحان تعويضي', demo: 'لا يُحتسب في العلامة',
    runningNow: 'لديك امتحان جارٍ', resume: 'متابعة الامتحان',
    start: 'بدء الامتحان', back: 'رجوع',
    rules: 'لك محاولة واحدة. يستمر الوقت حتى لو أغلقت الصفحة أو انقطع الاتصال.',
    lessTime: 'ينتهي الامتحان في {time}، والوقت المتاح لك {minutes:minute} فقط.',
    confirmStart: 'هل تريد بدء الامتحان الآن؟', onlyNewCounts: 'ستُحتسب محاولتك الجديدة فقط.',
    notStarted: 'لم يبدأ الامتحان بعد. يبدأ بتاريخ {date} في {time}',
    over: 'انتهى هذا الامتحان', alreadySent: 'أرسلت إجابات هذا الامتحان من قبل',
    attemptOver: 'انتهت محاولتك في هذا الامتحان',
    sessionTooShort: 'ستنتهي جلستك قبل نهاية الامتحان. سجّل الخروج ثم ادخل من جديد قبل أن تبدأ.',
    question: 'السؤال {number} من {count}', previous: 'السابق', next: 'التالي',
    letters: { a: 'أ', b: 'ب', c: 'ج', d: 'د' },
    all: 'كل الأسئلة', answered: 'تمت الإجابة', unanswered: 'بلا إجابة',
    saving: 'جارٍ الحفظ…', saved: 'تم الحفظ',
    offline: 'انقطع الاتصال. إجاباتك على هذا الجهاز، وستُحفظ في الموقع عند عودته. عددها: {count}',
    otherPage: 'فُتح الامتحان في صفحة أخرى', continueHere: 'المتابعة هنا',
    submit: 'إرسال الإجابات', confirmSubmit: 'هل تريد إرسال الإجابات؟ لن تستطيع تغييرها بعد الإرسال.',
    missing: 'أسئلة بلا إجابة. عددها: {count}',
    submitted: 'تم إرسال الإجابات', resultFrom: 'تظهر النتيجة بتاريخ {date} في {time}، أو بعد ذلك.',
    resultLater: 'لم تظهر النتيجة بعد. ستجدها في هذه الصفحة عند ظهورها.',
    submitFailed: 'تعذّر الإرسال. تحقق من الاتصال وحاول مرة أخرى',
    timeOver: 'انتهى وقت الامتحان. تُحتسب الإجابات التي حُفظت في الموقع قبل نهايته.',
    lost: 'إجابات لم تصل قبل نهاية الوقت ولن تُحتسب. عددها: {count}',
    corrected: 'صحّحت الإدارة هذا السؤال. راجع إجابتك.',
    removed: 'أزالت الإدارة سؤالًا من الامتحان.', added: 'أضافت الإدارة سؤالًا إلى الامتحان.',
    timeChanged: 'تغيّر وقت الامتحان. ينتهي وقتك في {time}.',
    cancelled: 'أُلغي هذا الامتحان.', withdrawn: 'سحبت الإدارة هذا الامتحان التعويضي.',
    left: { ten: 'الوقت المتبقي: 10 دقائق', five: 'الوقت المتبقي: 5 دقائق', one: 'الوقت المتبقي: دقيقة واحدة' },
    points: 'نقاطك: {points} من {total}', yours: 'إجابتك', correctOne: 'الإجابة الصحيحة',
    right: 'إجابة صحيحة', wrong: 'إجابة خاطئة',
  },
  examIntroAnswers: {
    title: 'قبل الامتحان', required: 'مطلوب', continue: 'متابعة إلى الامتحان',
    missing: 'أجب عن الأسئلة المطلوبة للمتابعة', tooLong: 'النص أطول من الحد المسموح',
  },
  examAttempts: {
    title: 'محاولات الطلاب', none: 'لا يوجد طلاب في هذا الامتحان', counts: 'محتسبة',
    notVisible: 'لم تظهر النتائج للطلاب بعد',
    state: { NOT_YET: 'لم يبدأ', MISSED: 'لم يُقدَّم الامتحان', RUNNING: 'جارٍ', SUBMITTED: 'أرسل الإجابات', TIME: 'انتهى الوقت' },
  },
  examLink: {
    share: 'مشاركة في واتساب', copy: 'نسخ الرابط', name: '{exam} - {subject}', ends: 'ينتهي بتاريخ {date} في {time}',
    copied: 'تم النسخ', copyFailed: 'تعذّر النسخ. حدّد النص وانسخه بنفسك',
  },
  // NEW TEXTS: not in the requirements, for the project owner to review
  examTakingNew: {
    timeLeft: 'الوقت المتبقي', loading: 'جارٍ فتح الامتحان…', startsAt: 'البداية', endsAt: 'النهاية', duration: 'المدة',
    minutes: '{count:minute}', questionCount: 'عدد الأسئلة', totalPoints: 'مجموع النقاط', questionPoints: 'النقاط: {points}',
    firstMissing: 'الانتقال إلى أول سؤال بلا إجابة', openFailed: 'تعذّر فتح الامتحان. تحقق من الاتصال وحاول مرة أخرى', retry: 'إعادة المحاولة',
    toExam: 'العودة إلى صفحة الامتحان', submittedAt: 'وقت الإرسال: {time}',
    startedAt: 'بدأ بتاريخ', endedAt: 'انتهى بتاريخ', answerCount: 'عدد الإجابات المحفوظة', lastSaved: 'آخر حفظ',
    introAnswers: 'إجابات أسئلة ما قبل الامتحان', noAnswer: 'بلا إجابة', withdrawnExam: 'سُحب الامتحان التعويضي', replaced: 'لا تُحتسب: بدأ الطالب امتحانًا تعويضيًا',
  },
} as const
```

## 13. Audit entries

| Action | Details |
|--------|---------|
| `exam_attempt_started` | `attemptId`, `examId`, `offeringId`, `makeupId`, `endedAttemptId` |
| `exam_attempt_submitted` | `attemptId`, `examId`, `offeringId`, `makeupId` |

Person, time and IP address are columns of every entry (FA). The end by the time, a replaced and a withdrawn attempt have no own entry: `ends_at` and `end_kind` keep them, and the change of admin has its entry in QE.

## 14. Testing

| Level | Scenarios |
|-------|-----------|
| Unit | `attempt-rules.ts`, `intro-answers.ts`, `request-limit.ts`, `readExamId`: each limit and one step beside it. Exact texts |
| Integration | Each operation with success, each refusal, its entry, and a rollback when the entry fails. Triggers. Examples of 10.9 |
| Integration, parallel | The table of §5 |
| Integration | Secrecy (§6), matrix of §11 with the IDs of others |
| Speed | 500 students through HTTP: `npm run measure:exam` (task 26), about 6 minutes. Not part of the tests |
| End-to-end, 360 px | `tests/e2e/exam-taking.spec.ts`, and one screen reader by hand |

**Tried once** with the prototype, which is deleted: each of its tests has an equal or stronger one in the project ([coverage.md](coverage.md)). The project owner asked for few tests, so only risky parts were run:

| Experiment | Result |
|------------|--------|
| Start, deadline to the millisecond, longer and shorter time, cancelled and restored, makeup exams, all examples of 10.9, triggers, questions before the exam | 13 tests on PostgreSQL, all pass |
| 20 starts of one student at once | One attempt, one entry |
| 24 students with 40 requests each in random order, new pages, submissions, 4 changes of the duration and a correction | 766 saves confirmed, each still there or replaced by a newer choice; 166 refused after a submission; no deadlock |
| Order of an attempt after a removal, an addition, a return and a new setting | Stays, and the result view has the same |
| Secrecy with changed correct answers and changed original order | 9 kinds of responses unchanged, 2 built-in leaks found |
| Lists and attempts for admin and teachers, request limit | 1 test, passes |
| 500 students, HTTP, production build, one computer with 10 cores | Replaced by the measurement of task 26, below |
| Chromium, 360 × 640, 33 checks | All pass. Run a second time after `ExamScreen` was split into the shared components and a mistake in the check of the timer was corrected |

**Task 26, on the built site** (`npm run measure:exam`, 2026-12-27): 500 students, one computer with 10 cores and PostgreSQL 16.16 on it. Three runs, load of the computer before them 4.0, 2.7 and 2.1. Slowest run in each cell of "95%" and "Slowest".

| Every student with an own address | Median of the three runs | 95% | Slowest | Limit |
|---|---|---|---|---|
| All start at the same moment | 1.28, 1.03, 1.10 s | 2.24 s | 2.35 s | 3 s and 10 s, within one minute (2.11) |
| Each then opens the page and gets the 50 questions, beside the other starts | 2.23, 1.22, 1.25 s | 2.39 s | 2.44 s | - |
| Each saves every 10 seconds for 3 minutes: 9,000 in each run, none failed | 8, 11, 11 ms | 16 ms | 384 ms | 1 s (5.7) |
| A correction of admin in the middle | 46, 66, 49 ms | - | - | All 500 pages got it with their next save (8.1) |
| All submit at the same moment | 415, 383, 451 ms | 650 ms | 664 ms | - |

All 500 behind **one address**, as in a school, with the normal limits: 500 of 500 logged in, started, saved 6 times and submitted in each run, no 429. They arrived within 45 seconds, and 50 of them typed a wrong ID number first. Every step took at most 60 ms for 95% (20 ms in the two quieter runs). Logged-in students are counted by their session, so the address had 1,550 of its 3,000 requests of visitors in the fullest minute: three for each student, and one for each wrong try.

| The school, once more | Result |
|---|---|
| All 500 open the link at the same moment | All worked. Login 2.35 s, start 1.61 s for 95%, slowest save 1.59 s. **500 requests of the one address open at once** |
| 225 of 500 type a wrong ID number first | **56 could not log in:** after 200 wrong logins within 15 minutes the address is locked for 15 minutes (foundation-auth, a rule of the owner). The 444 who were logged in took the exam without a problem |

The first line is why `limit_conn` of the proxy must not be 20 for everything (`docs/deployment.md`). The second one is why students should log in the day before.

- A start costs 16 short statements, together about 4 ms in the database. The time at one moment is the one thread of Node.js: a server with a slower core needs longer, and more cores do not help.
- A request that waits 5 seconds for a connection to the database is refused with `auth.busy`. On this computer with a load of 12 it happened to 68 of 500 starts at the same moment. The page keeps a choice and sends it again by itself. A start must be pressed again. In 2.11 the starts come within one minute, which is far less work.

First of 50 questions at 1.6 Mbps and 150 ms delay, measured from the confirmation: 0.8 s (4.10, limit 5 s).

**Not proved:**

- Real phones, Safari and Firefox, a phone that sleeps for minutes, a changed clock of the device, a screen reader.
- Whether Chromium really kept the page for its back button in the test. It showed no question, but this can also come from `no-store`.
- That an open page survives the installation of a new version. The reason for D6 is the documentation, not a test.
- The hosting: measured without a network and a proxy, with the database on the same computer and only this one school in it. The owner measures again before the first real exam (`docs/deployment.md`).

**Task 18, on the built site** (`tests/e2e/exam-taking.spec.ts`, 360 × 640 and desktop):

- Chromium, and one run of the exam in WebKit and in Firefox. WebKit gets its session from a login in Chromium, because it drops a `Secure` cookie over `http://localhost`. So the login itself is not proved in Safari.
- First of 50 questions at 1.6 Mbps and 150 ms delay: 0.8 s.
- Text of 200% (the font size setting of the browser). It found two faults, both fixed: a confirm dialog lost its question, and the links and the logout button stuck out.
- Back button: Chromium keeps no exam page (`response-cache-control-no-store`, so `pageshow.persisted` is never true). The empty page on `pagehide` has only its unit test.
- A new version under an open exam, tried once by hand (build, open, change a text, build, restart): a choice made during the restart was saved, then choosing, submitting and the link to the exam page worked.

The points above about Safari and Firefox, the back button and a new version are from before this task. Real phones and real Safari are still not proved.

**Seed** (16.7): the attempts of the criterion, made with the real operations and a clock in the past, so that no trigger must be switched off.

## 15. Requirements coverage

| Requirement | Criterion → section |
|---|---|
| 1 | 1.1 → 3, 10; 1.2 to 1.3 → 3, 17; 1.4 to 1.5 → 3; 1.6 to 1.8 → 10 |
| 2 | 2.1 → 3, 4.2; 2.2 to 2.4 → 10; 2.5 → 4.2; 2.6 → 10; 2.7 to 2.9 → 4.2, 5; 2.10 → 10, 18; 2.11 → 14 |
| 3 | 3.1 → 4.2, 4.4; 3.2 → 4.1; 3.3 → 4.5; 3.4 to 3.5 → 1; 3.6 → 4.3; 3.7 to 3.8 → 4.4 |
| 4 | 4.1 → 4.1; 4.2 → 10; 4.3 → 10, 17; 4.4 to 4.5 → 10; 4.6 to 4.7 → 1; 4.8 to 4.9 → 10; 4.10 → 14 |
| 5 | 5.1 → 4.5; 5.2 → 4.3; 5.3 → 4.5; 5.4 to 5.6 → 4.3; 5.7 → 14; 5.8 → 1, 4.5 |
| 6 | 6.1 to 6.4 → 4.5; 6.5 → 4.1, 4.5; 6.6 to 6.7 → 4.3; 6.8 → 4.5, 7; 6.9 → 10; 6.10 → 4.5 |
| 7 | 7.1 to 7.2 → 10; 7.3 → 4.3; 7.4 → 4.5; 7.5 → 4.3; 7.6 to 7.7 → 4.5; 7.8 → 6; 7.9 → 10 |
| 8 | 8.1 → 1, 4.5; 8.2 to 8.4 → 1, 4.1; 8.5 → 6; 8.6 → 4.4, 4.5; 8.7 → 4.3; 8.8 → 3; 8.9 → 3, 4.3; 8.10 → 1, 5 |
| 9 | 9.1 → 2.2, 5; 9.2 → 3, 4.4; 9.3 → 4.2; 9.4 → 8; 9.5 → 4.4; 9.6 → 2.2, 8; 9.7 → 1, 4.2 |
| 10 | 10.1 to 10.6 → 8; 10.7 → 4.2, 8; 10.8 → 3; 10.9 → 8, 14 |
| 11 | 11.1 to 11.4 → 8; 11.5 → 8; 11.6 → 3; 11.7 → 8, 6 |
| 12 | 12.1 to 12.5 → 8; 12.6 → 10; 12.7 → 12; 12.8 → 2.2, 11 |
| 13 | 13.1 to 13.6 → 6; 13.7 → 13, 6 |
| 14 | 14.1 to 14.6 → 11 |
| 15 | 15.1 to 15.7 → 10 |
| 16 | 16.1 to 16.2 → 13; 16.3 → 2.1, 13; 16.4 → 2.2; 16.5 → 1; 16.6 → 5; 16.7 → 14 |
| 17 | 17.1 → 9; 17.2 to 17.9 → 9 |
| 18 | 18.1 to 18.2 → 10; 18.3 to 18.7 → 4.2, 2.2; 18.8 → 8, 11; 18.9 → 6, 8 |

## 16. What later specs get

| Spec | Gets |
|------|------|
| 8 `grades` | `examResults()` and `examResultsOf()`, `exams.corrected_at`. `NO_SUBMISSION` after the release is its 0; `RUNNING` or not `visible` is "not yet" |
| 9 `results-publishing` | `examResults()` with `points` = `total`; `studentResult()` for the answers PDF of one student. It brings the share functions for `ExamLink`, or takes them from here |
| 10 `practice-exams` | `openExams()` (§3). `usePager`, `QuestionPager`, `SubmitDialog`, `ResultItem` (§10). `attempt-client.ts` as a pattern. Practice exams may contain questions of exams, so closing practice while `openExams()` returns an exam is what keeps them apart during the exam |

## 17. Changes of the requirements

P1 to P3 (a record, a list for admin and a message for the student about another login during an exam): **refused by the project owner, 2026-12-27. Never propose it again.**

Approved on 2026-12-27, and already in requirements.md:

| # | Criterion | Problem | Change |
|---|-----------|---------|--------|
| P4 | 17.4 | It named the activation of a new account, which does not exist any more | These words are deleted |
| P5 | 1.2, second case | A student who came after the exam and left later would have owned the exam | The enrollment must also have started on or before the day the exam ended |
| P6 | 4.3 | "Always, also while the student scrolls" and 15.6 "SHALL NOT cover the question" could not both be true on a very low window with very large text | The bar may scroll away when the window is too low for it |

## 18. Changes to earlier specs, risks, build order

**`question-bank-exams`**

| Where | Change |
|-------|--------|
| `updateExam`, `changeMakeup` | `moveDeadlines(c.tx, examId, c.now)` after the update |
| `withdrawMakeup` | `endWithdrawn(c.tx, makeupId, c.now)` |
| `started.ts` | Is gone. `startedStudents` and `answeredIntro` are in `exam-attempts.ts`, and the tests use real attempts |
| `isVisibleTo` | Accepts a column too, not only one ID, so that `examResults` uses the same definition for many students |
| Secrecy test | §6 |
| Exam page of staff | "محاولات الطلاب" and `ExamLink` |

**`foundation-auth`:** `requireAuth(examId)`, `redirectLoggedIn(examId)`, the hidden field of `LoginForm`, `loginUser`, `currentLogin()` for 2.10, the names in `AuditAction`, the scan test accepts the three routes and the form of the two exam pages (§9), only in these two files, dashboard and navigation of the student. **`academic-structure`:** the query of §8 in `hasAcademicRecords`; the academic record links to the attempts. **`lectures-attendance`:** nothing; `readInput`, `answer`, `forbidden` and `useLeaveGuard` are used as they are.

**Risks**

| Risk | Answer |
|------|--------|
| Somebody takes the exam for another person | Not preventable (requirements, introduction). §7 says what happens then |
| The hosting is slower than the test computer | `npm run measure:exam` is part of the check before the first real exam (`docs/deployment.md`) |
| All students submit in the last second | Measured: 2.9 s, and the arrival counts, so nobody loses anything by waiting |
| A new column for "ended" is added later, and one query forgets it | Everything reads `ends_at` (D1). A code review rule, and a scan for `end_kind` outside the files that show how an attempt ended |
| A browser deletes `localStorage` | The open page still has the choices (6.10). After closing they are lost, as the requirements say |
| The exam is changed by hand in the database | Then nobody calls `moveDeadlines`. Never do this during an exam |

**Build order for the tasks**

1. Schema, raw SQL, tests of the triggers; `started.ts` and the hooks in QE; all tests of QE again
2. `own-exams.ts` with the cases of 1.2 to 1.4 and 10.8
3. `startAttempt` with the questions before the exam
4. `openAttempt`, `saveAnswers`, routes, limit; parallel test
5. `exam-results.ts` with the examples of 10.9
6. Secrecy test with both changes
7. Login that returns to the exam
8. Exam page, `StartExam`, `/student/exams`, dashboard
9. `QuestionPager`, `SubmitDialog`, `attempt-client.ts` and `ExamScreen`; browser test
10. Result view
11. Lists and attempts for staff, answers before the exam, `ExamLink`
12. Permission matrix, seed, speed, end-to-end, check of all criteria
