# Design Document

**Status:** approved, 2026-12-27, and changed on the same day after the owner decided that practice exams may contain questions of exams (§16). Requirements: [requirements.md](requirements.md) (68 criteria). Builds on [foundation-auth](../foundation-auth/design.md) (FA), [academic-structure](../academic-structure/design.md) (AS), [lectures-attendance](../lectures-attendance/design.md) (LA), [question-bank-exams](../question-bank-exams/design.md) (QE) and `exam-taking` (ET).

Numbers such as 3.7 are criteria of the requirements. "§3" is a section of this document, "QE §7" one of that design. Code blocks were type-checked and run on PostgreSQL 16 with Prisma 7.10.1. §12 says what was tested and what was not. The prototype ran with a copy of the code of ET, when that was not finished. §15 lists what this spec uses from it.

## 1. Overview and key decisions

A practice exam is one row with 5 to 30 rows of questions. One function decides at every request what the student may do with it. That the time is over or an exam is open is never saved, so no job is needed and no page changes data.

| # | Decision | Reason |
|---|----------|--------|
| D1 | `practiceState()` is the one decision for pages, the route and the operations: not allowed, closed by an open exam, over, open, submitted with or without details | 2.5, 3.6, 4.3 and 7.7 cannot differ between two places |
| D2 | All requests of one student wait for each other, with the advisory lock `practice:<student>`. It is the third parameter of `runChange()` | The limits of 50 and 20, "one unfinished", "submitted once" and "the last answer" are then simple checks. Unique indexes protect them a second time |
| D3 | An open exam is asked first and beats everything, also a submitted practice exam and a second sending. From its start the scores of the subject are hidden too, until it ends | 7.8: "no question, answer or score is shown". One rule without exceptions is easy to test |
| D4 | No code of this spec looks at the questions of an exam. `hidden_at` is read only when questions are picked, and for admin | 4.4, 7.6: a response cannot say what the code does not know |
| D5 | Nothing of the bank or of an exam is locked | Questions of an exam do not matter any more. The time read after the lock decides (§4) |
| D6 | A question is called by its place, 1 to 30. The browser never gets an ID of the bank, also not after the submission | 7.5 forbids it before the submission. Afterwards nothing needs it: a report also sends the place |
| D7 | The score is saved with the submission. The answer to a submission has no score; the result page shows it | The list (4.7) needs no correct answers. Versions never change, so the score stays right |
| D8 | Saving and submitting use a route, everything else Server Actions | Server Actions of one page wait for each other: one lost request would stop all later ones (3.3). ET and LA do the same |
| D9 | Practice exams are never deleted | They are the count of the day and the list of scores. 570,000 questions with answers need 106 MB |

**Files**

```
src/lib/practice/
├── index.ts            # Public API. Student pages and their actions import the exact files
├── rules.ts            # Limits, the 24 hours, the name of an exam. Pure
├── student.ts          # The lock of all changes of a student, and the text of 2.5
├── create.ts           # createPractice. Apart, so the list page never reaches the correct answers
├── operations.ts       # savePractice. Reads the correct answers for the score
├── report-question.ts  # reportQuestion, reportExamQuestion. Reaches no correct answer
└── reports.ts          # setReportsClosed
src/lib/db/queries/
├── practice-questions.ts   # Of QE: pickForPractice
├── practice-exams.ts       # practiceSubjects, practiceState, page and list. Never reads answer_keys
├── practice-results.ts     # Score and result page. Reads answer_keys
├── report-question.ts      # What the report of a student needs. Never answer_keys
└── question-reports.ts     # Admin only. Reads answer_keys
src/app/api/practice-exams/[id]/answers/route.ts
src/app/actions/{practice-exams,question-reports,report-question}.ts
src/app/student/practice/   # page.tsx, [id]/page.tsx, [id]/result/page.tsx
src/app/admin/question-reports/page.tsx
src/components/practice/    # NewPractice, PracticeScreen, PracticeResult, ReportQuestion, ReportEntry
```

No new package. New variable `PRACTICE_EXAMS_PER_DAY` in `env.ts` and `.env.example`: a whole number from 1 to 1000, 50 without a value (1.8).

## 2. Data model

### 2.1 Prisma schema additions

```prisma
// A practice exam is never a grade. The rows are never deleted: they are the count of the day and the list of scores
model PracticeExam {
  id            String    @id @db.Uuid // From the form, so sending it twice creates it once
  studentId     String    @map("student_id") @db.Uuid
  subjectId     String    @map("subject_id") @db.Uuid
  day           DateTime  @db.Date // Calendar day in Asia/Hebron
  dayNumber     Int       @map("day_number") @db.SmallInt // 1, 2, 3 … of this student on this day, over all subjects
  questionCount Int       @map("question_count") @db.SmallInt
  createdAt     DateTime  @map("created_at") @db.Timestamptz(3)
  submittedAt   DateTime? @map("submitted_at") @db.Timestamptz(3)
  score         Int?      @db.SmallInt // How many answers were right. Written with the submission
  replacedAt    DateTime? @map("replaced_at") @db.Timestamptz(3) // Ended for good by a newer one. The end of 3.6 is never written

  student   User               @relation(fields: [studentId], references: [id], onDelete: Restrict)
  subject   Subject            @relation(fields: [subjectId], references: [id], onDelete: Restrict)
  questions PracticeQuestion[]

  @@unique([studentId, day, dayNumber])
  @@index([studentId, submittedAt])
  @@index([subjectId])
  @@map("practice_exams")
}

model PracticeQuestion {
  practiceExamId String @map("practice_exam_id") @db.Uuid
  place          Int    @db.SmallInt // 1, 2, 3 … The only name of the question that the browser gets
  questionId     String @map("question_id") @db.Uuid
  version        Int
  optionKey      Int?   @map("option_key") @db.SmallInt // The answer. Null: none

  practiceExam    PracticeExam    @relation(fields: [practiceExamId], references: [id], onDelete: Restrict)
  questionVersion QuestionVersion @relation(fields: [questionId, version], references: [questionId, number], onDelete: Restrict)

  @@id([practiceExamId, place])
  @@unique([practiceExamId, questionId])
  @@map("practice_questions")
}

model QuestionReport {
  id         String    @id @default(uuid()) @db.Uuid
  studentId  String    @map("student_id") @db.Uuid
  questionId String    @map("question_id") @db.Uuid
  version    Int // The version that the student saw
  examId     String?   @map("exam_id") @db.Uuid // The released exam of the result (5.8). Null: a practice exam
  day        DateTime  @db.Date // Calendar day in Asia/Hebron
  text       String // Only for admin
  createdAt  DateTime  @map("created_at") @db.Timestamptz(3)
  closedAt   DateTime? @map("closed_at") @db.Timestamptz(3)
  closedById String?   @map("closed_by_id") @db.Uuid

  student         User            @relation("ReportStudent", fields: [studentId], references: [id], onDelete: Restrict)
  closedBy        User?           @relation("ReportAdmin", fields: [closedById], references: [id], onDelete: Restrict)
  questionVersion QuestionVersion @relation(fields: [questionId, version], references: [questionId, number], onDelete: Restrict)

  @@unique([studentId, questionId, version, examId]) // In the database with NULLS NOT DISTINCT: practice is one place (5.4)
  @@index([studentId, day])
  @@index([questionId])
  @@map("question_reports")
}
```

Relations on the other side: `User` (`practiceExams`, sent and closed reports), `Subject` (`practiceExams`), `QuestionVersion` (`practiceQuestions`, `reports`).

### 2.2 Raw SQL

A second migration behind the generated one. `prisma migrate diff` finds no difference afterwards.

```sql
-- 1. One unfinished practice exam for each student and subject, also for parallel requests (1.11)
CREATE UNIQUE INDEX practice_exams_one_unfinished ON practice_exams (student_id, subject_id)
  WHERE submitted_at IS NULL AND replaced_at IS NULL;

-- 2. The number on the dashboard and the list of open reports (6.1)
CREATE INDEX question_reports_open ON question_reports (question_id, created_at) WHERE closed_at IS NULL;

-- 3. Values
ALTER TABLE practice_exams
  ADD CONSTRAINT practice_exams_numbers CHECK (question_count BETWEEN 5 AND 30 AND day_number >= 1),
  ADD CONSTRAINT practice_exams_score CHECK ((submitted_at IS NULL) = (score IS NULL) AND score BETWEEN 0 AND question_count),
  ADD CONSTRAINT practice_exams_end CHECK (
    num_nonnulls(submitted_at, replaced_at) <= 1 AND replaced_at >= created_at
    AND submitted_at >= created_at AND submitted_at < created_at + interval '24 hours'
  );
ALTER TABLE practice_questions
  ADD CONSTRAINT practice_questions_values CHECK (place BETWEEN 1 AND 30 AND option_key BETWEEN 1 AND 4);
ALTER TABLE question_reports
  ADD CONSTRAINT question_reports_text CHECK (text <> '' AND char_length(text) <= 500),
  ADD CONSTRAINT question_reports_closed CHECK (num_nonnulls(closed_at, closed_by_id) IN (0, 2) AND closed_at >= created_at);

-- 4. Nothing is deleted. The function exists since academic-structure
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['practice_exams', 'practice_questions', 'question_reports'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_delete BEFORE DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
    EXECUTE format('CREATE TRIGGER refuse_truncate BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
END;
$$;

-- 5. A practice exam that was submitted or replaced never changes, and its content never changes at all
CREATE TRIGGER refuse_new_content BEFORE UPDATE OF id, student_id, subject_id, day, day_number, question_count, created_at ON practice_exams
  FOR EACH ROW EXECUTE FUNCTION refuse_history_change();
CREATE TRIGGER refuse_change_after_end BEFORE UPDATE ON practice_exams
  FOR EACH ROW WHEN (OLD.submitted_at IS NOT NULL OR OLD.replaced_at IS NOT NULL) EXECUTE FUNCTION refuse_history_change();
CREATE TRIGGER refuse_new_content BEFORE UPDATE OF practice_exam_id, place, question_id, version ON practice_questions
  FOR EACH ROW EXECUTE FUNCTION refuse_history_change();
CREATE FUNCTION refuse_late_practice_answer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM practice_exams p WHERE p.id = NEW.practice_exam_id AND p.submitted_at IS NULL AND p.replaced_at IS NULL) THEN
    RAISE EXCEPTION 'This practice exam has ended';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER refuse_late_answer BEFORE UPDATE OF option_key ON practice_questions
  FOR EACH ROW EXECUTE FUNCTION refuse_late_practice_answer();
-- Only closing and opening again change a report (6.5, 6.6)
CREATE TRIGGER refuse_new_content BEFORE UPDATE OF id, student_id, question_id, version, day, text, created_at ON question_reports
  FOR EACH ROW EXECUTE FUNCTION refuse_history_change();
```

### 2.3 Notes

- `day` is the day in Asia/Hebron by the server clock, from `hebronDay()` of AS. The unique `(student_id, day, day_number)` makes two exams with the same number impossible.
- `replaced_at` is the only end that is saved: "for good" of 1.11. A practice exam whose 24 hours are over keeps its row unchanged until the student creates a new one in this subject.
- `practice_questions` has no index on the question: nothing searches it, and questions are never deleted.
- A report belongs to the question and the version, not to a practice exam. So admin never sees from which practice exam it came (4.9). `exam_id` is only for a report from the result of an exam (5.8, 6.9). The migration `question_reports_from_exams` adds it, and the trigger refuses to change it. It has no index of its own: nothing searches it alone, and exams are never deleted.
- The unique index of a report includes `exam_id`, with `NULLS NOT DISTINCT`, so practice is one place and each exam is another (5.4). One report for all places would be a leak: "already reported" in the result of an exam would say that the question was also in practice. Admin sees both reports, in the same entry of the question.
- No constraint can hold that a report from an exam is about a question of this exam, by a student with an attempt in it. `data-rules.ts` checks it.

## 3. Secrecy

### 3.1 The one decision

```typescript
export type PracticeState =
  | { state: 'CLOSED'; exam: OpenExamInfo }
  | { state: 'OPEN' | 'OVER'; row: Row }
  /** `details`: the questions and answers may still be shown (4.3) */
  | { state: 'SUBMITTED'; details: boolean; row: Row }

/**
 * The one decision about a practice exam, for pages and operations (2.5, 3.6, 4.3, 4.6, 7.7). It changes nothing (8.4).
 * Null: of another student, of a subject that is not allowed, or an ID that does not exist. All look the same (7.3).
 * An open exam comes first: from its start, every practice exam of the subject gives only its text, also a submitted one (7.8).
 * It never looks at exam questions or at `hidden_at`, so no answer can depend on them (4.4, 7.6).
 */
export async function practiceState(tx: Tx, studentId: string, id: string, now: Date): Promise<PracticeState | null> {
  const row = await tx.practiceExam.findFirst({ where: { id, studentId }, select: fields })
  if (!row || (await practiceSubjects(tx, studentId, row.subjectId)).length === 0) return null
  const [exam] = await closingExams(tx, studentId, now, row.subjectId)
  if (exam) return { state: 'CLOSED', exam }
  if (row.submittedAt) return { state: 'SUBMITTED', details: !timeIsOver(row.submittedAt, now), row }
  return { state: row.replacedAt || timeIsOver(row.createdAt, now) ? 'OVER' : 'OPEN', row }
}
```

- **The order matters.** An open exam is asked first. While it is open, every practice exam of the subject gives the same text (2.5), whether it is unfinished, over or submitted.
- `practiceSubjects()` is the rule of `offeringAccess()` of AS for whole subjects: every enrollment, also ended, completed or before a change of class, but not a membership "أُضيف بالخطأ" (1.2).
- `closingExams()` is `openExams()` of ET without demo exams. It also has a cancelled exam while the student has a running attempt in it (2.3). `examName()` in `rules.ts` gives the name, or the type for the midterm and the final. It is not in `operations.ts`, because a page that uses it would reach the correct answers.
- Pages need no transaction and no lock: the versions of the questions never change, and the next request decides again (2.8).

### 3.2 What a practice exam keeps

The rows of `practice_questions` point to the version from the creation. So a question that is hidden, edited or put into an exam later changes nothing: text, options, answer and score stay (3.7, 3.8). Only new practice exams leave hidden questions out, in `pickForPractice()` of QE §7.2. After an edit, the result shows the note of 4.2, because the present version of the bank is another one. A correction for one exam only (QE §5) changes no version of the bank, so it gives no note.

### 3.3 What a student can and cannot find out

| Question | Answer |
|----------|--------|
| Is a question of my practice exam in an exam? | Not said, also not by a difference: all responses are equal, byte for byte, before and after the question enters a draft, a demo exam and a published exam |
| Is it hidden? | Not said (4.4). The same test |
| "المتاح الآن [count]" (1.6) | The number of questions in the bank that are not hidden. It says nothing about exams |
| Correct answers before the submission | They are in `answer_keys`, which `practice-exams.ts` never reads. The route reads it only inside a submission that passed all checks |
| Anything from the start of an open exam | Only the text of 2.5. The list still has the names, dates and numbers of questions, and how many are answered, but no score and no question |

**What the owner accepted** (requirements, decision 3): before the exam, a student can meet its questions in practice, with the correct answers after the submission. This follows from it too, and is not a fault:

- Between the end of the exam and the release of its results practice is open again (2.4), so a student can meet its questions with the answers before the release.
- While the exam is open for one student, other students who do not have it can practice the same subject (2.6), and could help.
- What is already on a screen, or was photographed, stays there. From the next request the site gives nothing.

A teacher who wants to be sure writes new questions directly in the exam shortly before it starts (QE 8.5). From this moment they are in the bank too.

### 3.4 Tests that find a mistake by themselves

- **Main test 1: no response says that a question is in an exam or hidden.** It asks for all responses, puts the questions into a draft, a demo exam and a published exam, hides one, and compares after each step.
- **Main test 2: nothing is saved or shown from the start of an open exam.** At the first millisecond, in the middle and at the last millisecond it calls every page and operation. All give the text of 2.5, no response contains a text of a question, the scores are empty, and the rows in the database are the same as before. It also has requests that arrived before the start and got the lock after it.
- The test of QE §9 gets every student page, the route and all actions of this spec: change only the correct answers and difficulties, ask again, compare. The result page is in the test as the case that must differ.
- `answer-secrecy.test.ts` (QE): `practice-results.ts` and `question-reports.ts` join the list of files that read `answer_keys`. The page `/student/practice/[id]` and `practice-exams.ts` must not reach them; the result page and the route may.
- Student responses are searched for the IDs of all questions of the bank.

## 4. Concurrency

| Who | Takes, in this order | Waits for |
|-----|-----|-----------|
| Create, save, submit, report | `practice:<student>`, own user row `FOR SHARE` | Own other requests |
| Close or open reports | Own user row `FOR SHARE`, the reports in the order of their IDs | Another admin with the same reports |
| Pages | Nothing | Nobody |

- **Order:** advisory lock, then user, as in AS. Only a student takes this advisory lock, always first and only the own one, so there is no deadlock. No row of a subject, question or exam is locked, so an import or a change of an exam never stops practice.
- **The time after the locks decides** (7.8). `runChange()` reads the clock when it has both locks. With this time the operation asks for an open exam, and this time is saved as `created_at` or `submitted_at`. So no row has a time inside an open exam, also when the request had arrived before its start.
- When admin publishes or moves an exam in the same moment, the rule counts from the next request (2.8).

| At the same moment | Result |
|--------------------|--------|
| 21 creations with 3 left on this day | Exactly 3 saved, day total 50 |
| The same creation three times | One practice exam |
| An exam starts while a request waits for the lock | Refused with the text of 2.5, nothing saved |
| Two submissions and five single answers | One score, equal to the saved answers. Later answers change nothing |
| The same report three times; two requests close them at once | One report; one audit entry |

## 5. Creating

```typescript
export type NewPractice = { id: string; subjectId: string; count: number; ends: string | null }
export type Created = { id: string } | { ask: 'FEWER'; count: number } | { ask: 'UNFINISHED'; unfinishedId: string }

/**
 * `id` comes from the form, so sending it twice creates one. An `ask` saves nothing: the student confirms FEWER by sending
 * this count, and UNFINISHED by sending the ID of the practice exam that ends in `ends`. `limit`: for one day (1.8).
 */
export const createPractice = (ctx: ChangeContext, limit: number, input: NewPractice): Promise<Outcome<Created>> =>
  byStudent<Created>(ctx, async (c, studentId) => {
    const { id, subjectId, count, ends } = input
    if ((await rows.practiceSubjects(c.tx, studentId, subjectId)).length === 0) return fail('auth.actionForbidden')
    const [exam] = await rows.closingExams(c.tx, studentId, c.now, subjectId)
    if (exam) return closedBy(exam)
    const owner = await rows.practiceOwner(c.tx, id)
    if (owner) return owner === studentId ? { success: true, data: { id } } : fail('auth.actionForbidden')

    const day = toColumn(c.today)
    const before = await rows.lastNumber(c.tx, studentId, day)
    if (before >= limit) return { ...fail('practice.dayLimit'), params: { count: String(limit) } }

    const picked = await pickForPractice(c.tx, subjectId, count)
    if (picked.length < MIN_QUESTIONS) return fail('practice.notEnough')
    if (picked.length < count) return { success: true, data: { ask: 'FEWER', count: picked.length } }

    const old = await rows.findUnfinished(c.tx, studentId, subjectId)
    if (old) {
      if (!timeIsOver(old.createdAt, c.now) && old.id !== ends) return { success: true, data: { ask: 'UNFINISHED', unfinishedId: old.id } }
      await rows.replacePractice(c.tx, old.id, c.now)
    }
    await rows.insertPractice(c.tx, { id, studentId, subjectId, day, dayNumber: before + 1, createdAt: c.now }, picked)
    return { success: true, data: { id } }
  })
```

- **The questions of the site** (1.6, 1.11) are answers of the operation that save nothing. The student confirms the first by sending the number that was shown, and the second by sending the ID of the practice exam that ends. If the number or the exam changed meanwhile, the site asks again.
- `rows` is `src/lib/db/queries/practice-exams.ts`: all reads and writes are in the query files.
- The order of the checks: subject, open exam, sent twice, limit, enough questions, unfinished one.
- `pickForPractice()` orders all questions that are not hidden with `random()`, also those of exams. Each has the same chance (1.5), and the order of the selection is `place` (3.1).
- The number arrives as text. The action changes the digits with `convertArabicDigits()`, accepts only a whole number from 5 to 30, and otherwise answers `practice.countInvalid` (1.4).

## 6. Answering and submitting

`POST /api/practice-exams/[id]/answers` with `{ answers: [[place, optionKey], …], submit }`. Origin, login, role, size and Zod as in LA §7.3. A text that is not a UUID gets the same answer as the ID of another student.

| Answer | The page |
|--------|----------|
| `{ state: 'OPEN' }` | "تم الحفظ" |
| `{ state: 'SUBMITTED' }` | `router.replace` to the result page. The form is then no longer in the history |
| `practice.over`, `practice.openExam` | Removes all questions from the page and its state, and shows only the text |
| `academics.staleData`: submitted on another device | The text of AS 20.10 with a link to the result |
| 403 | The text of AS 20.2 |
| A redirect (`redirect: 'manual'`) | `/login?expired=1` |
| No answer after 10 seconds, or an error | "تعذّر الحفظ. تحقق من الاتصال وحاول مرة أخرى" (3.3) |

**Lost connection.** The page keeps every choice that was made on it. One request runs at a time. What was not confirmed goes with the next answer. The submission sends **all choices made on this page**, not only the unconfirmed ones: a request that was lost and arrives late can then not change the result. When the submission gets no answer, the shared `SubmitDialog` stays open with its own text for a failed submission (ET 7.4); sending again is safe, because the first submission counts (3.5). What was not confirmed is also sent every 5 seconds after a lost save, and when the connection comes back (`online`): the phone often says that it is online while requests are lost. Choices are not stored on the device: 3.3 does not ask for it, and there is no time to lose.

**Two devices.** The last answer to a question wins. A submission sends only the choices of its own page, so it does not overwrite newer answers of the other device to other questions.

**The exam starts while the page is open** (2.7). The next save is refused and removes the questions from the page. Answers that were saved before stay, and the student continues after the exam, if the 24 hours are not over. A submission whose answer was lost and that is sent again after the start also gets the text of 2.5; the result is there after the exam.

An option is saved with its key, as in ET. The key belongs to the version of the practice exam and says nothing about the place or the correct answer (QE D4). The save reads no correct answer, so right and wrong take the same way (7.5).

## 7. Reports

- `reportQuestion` accepts a report only when `practiceState()` shows the details (5.5). Then come the text (cleaned with `cleanText()` of QE, at most 500 characters; one with U+0000 or half a surrogate is refused with `academics.staleData`, as in QE §3.1), "already reported", and the limit of 20.
- `reportExamQuestion` (5.8) asks `ownExam()` of ET, the same as the page: only the state `VISIBLE` with an attempt that counts goes on, so who did not take the exam reports nothing. The question is named by its ID in the exam, which the page already has, never by the ID in the bank, and must be in this exam now (`IN`). Everything else gets `auth.actionForbidden`, so the answers do not differ. The rest is `saveReport()`, the same for both kinds and behind the same lock `practice:<student>`, so the limit of 5.6 counts both.
- A correction of the exam gives its question another version. The report takes the version that the exam has when it is saved. A page that was open during a correction can so report the corrected question; its text for admin says what is meant.
- The student's side is in files of its own, so neither the page of an exam nor the action reaches `question-reports.ts` with the correct answers. `tests/unit/answer-secrecy.test.ts` checks it.
- `setReportsClosed` gets the IDs that admin saw. A report that arrived later is not among them and stays open (6.5). If all of them already have the wanted state, the answer is "saved" without a second entry.
- `reportPage()` loads 20 questions with their reports, the present bank version with its correct answer, and the reported version, also with its correct answer, only when it is another one (6.3). Without the answer, an edit of only the answer would look like no change. Open: the oldest open report first. Closed: the one closed last first.
- "تراجع" stands beside each group of reports that were closed together, and opens exactly these.
- "تعديل السؤال" is a link to the question page of QE §11.1, "إخفاء السؤال" is `setHidden` of QE §8.3. Neither closes a report.

## 8. Pages and actions

| Page | Content |
|------|---------|
| `/student/practice` | One card for each subject, active ones first and the others in a closed `<details>` "مواد سابقة" (1.1), with "اختبار جديد", or the text of 2.5 in its place. An unfinished practice exam stands above the cards with "متابعة الاختبار" and "أُجيب عن 3 من 10"; while an exam is open, with the text of 2.5 in place of the button. After 24 hours it is no longer there. Below, the submitted ones in pages of 20, each a link to its result; while an exam is open without the score |
| `/student/practice/[id]` | The questions. When over or closed by an exam only the text and a link back. Submitted: redirect to the result |
| `/student/practice/[id]/result` | Score, then the questions with the words of 4.1, "الإبلاغ عن خطأ", and the note of 4.2. After 24 hours the score with the text of 4.5. While an exam is open only the text of 2.5. Not submitted: redirect to the questions |
| `/admin/question-reports` | Filters by subject and state in the URL (IDs only), cards of 6.2 to 6.6 |

Links: student dashboard; admin dashboard with `openReportCount()`.

| Component | Purpose |
|-----------|---------|
| `NewPractice` | A dialog with the number, 10 filled in. The questions of 1.6 and 1.11 appear in the same dialog, one after the other. The ID of the new practice exam is made when the dialog opens |
| `PracticeScreen` | The question view of ET without points and time (§15), plus the saving of §6 |
| `PracticeResult` | Since 2026-12-28 the `ResultItem` of ET (`components/exam-taking/ResultView.tsx`), so the result of a practice exam looks like the result of an exam: every option with "إجابتك" and "الإجابة الصحيحة", the note of 4.2 for an edited question, and `ReportQuestion` below each question. Before, it was an own view |
| `FreshOnReturn` | On the list, the questions, the result and the admin page: the back button shows a page from the memory of the browser, so it is loaded again |
| `ReportQuestion` | Opens a text area in place, keeps the text after an error |
| `ReportEntry` | Card for admin: question with "الإجابة الصحيحة" as text, reports, three buttons |

- All as cards at 360 px, without a table; targets of 44 px; question texts only through `QuestionText` of QE. Texts of reports are normal React text with `pre-wrap` and `dir="auto"`.
- "Right", "wrong" and "chosen" are words, not only colors. Options are radio buttons, so the arrow keys work. After "التالي" the focus goes to the question, and the save state is a polite live region, but only for changes to and from the text of 3.3 (ET 15.2, 15.3).
- `no-store` comes from `src/proxy.ts`. Logout and back button as in QE §9.

**Server Actions**, each with `authorizeChange()`, `z.strictObject`, one operation, `refresh()`: `createPracticeAction`, `reportQuestionAction` and `reportExamQuestionAction` (student), `setReportsClosedAction` (admin, at most 1,000 IDs).

## 9. Permissions

A = allowed, F = forbidden (page `/403`, or the text of AS 20.2), L = `/login`.

| Page or action | Student | Other student | Teacher | Admin | Visitor, deactivated |
|---|:-:|:-:|:-:|:-:|:-:|
| `/student/practice` | A, own data | - | F | F | L |
| `/student/practice/[id]`, `…/result` | A, own and subject of 1.2 | F | F | F | L |
| `createPracticeAction` | A, subject of 1.2 | F | F | F | L |
| Answers route, `reportQuestionAction` | A, own | F | F | F | L |
| `reportExamQuestionAction` | A, own exam with a visible result | F | F | F | L |
| `/admin/question-reports`, `setReportsClosedAction` | F | F | F | A | L |

- The student is always the user of the session, and part of every query. A foreign ID, an unknown ID, a text that is no UUID, and a practice exam in a subject that is no longer allowed give the same answer (7.3).
- No page and no query gives a practice exam to teachers or admin (4.9). The check of AS 21.12, the list of GR 7.5 and all grade queries do not know these tables (4.8). A scan test allows the three tables only in the files of §1.

| View | Fields |
|------|--------|
| Question before the submission | place, text, options with key, own choice |
| Question in the result | the same, correct key, "edited", "reported by me" |
| Subject card | ID, name, active, exam name and end |

## 10. Messages

```typescript
export const practiceMessages = {
  practice: {
    title: 'الاختبارات التدريبية',
    noSubjects: 'لا توجد مواد متاحة للتدريب',
    countInvalid: 'أدخل رقمًا بين 5 و30',
    fewer: 'المتاح الآن {count:question} فقط. هل تريد إنشاء اختبار بهذا العدد؟',
    notEnough: 'لا توجد أسئلة كافية في هذه المادة الآن',
    dayLimit: 'وصلت إلى الحد اليومي: {count:practiceExam}. يمكنك إنشاء اختبار جديد غدًا',
    unfinished: 'لديك اختبار لم يكتمل في هذه المادة. سينتهي بلا نتيجة إذا أنشأت اختبارًا جديدًا.',
    openExam: 'لديك امتحان مفتوح في هذه المادة: {exam}. يعود التدريب بتاريخ {date} في {time}',
    over: 'انتهى هذا الاختبار. أنشئ اختبارًا جديدًا',
    score: 'نتيجتك: {correct} من {total}',
    edited: 'عُدّل هذا السؤال بعد إنشاء الاختبار، وقد تكون إجابته هنا غير دقيقة',
    detailsGone: 'لم تعد أسئلة هذا الاختبار متاحة',
    empty: 'لا توجد اختبارات تدريبية بعد',
    state: { UNFINISHED: 'لم يكتمل' },
    action: { new: 'اختبار جديد', create: 'إنشاء الاختبار', continue: 'متابعة الاختبار' },
  },
  questionReports: {
    title: 'البلاغات عن الأسئلة',
    ask: 'ما الخطأ في السؤال؟',
    textRequired: 'اكتب الخطأ الذي وجدته',
    sent: 'تم إرسال البلاغ. شكرًا لك',
    already: 'أبلغت عن هذا السؤال من قبل',
    dayLimit: 'وصلت إلى الحد اليومي للبلاغات. حاول غدًا',
    done: 'أبلغت عن هذا السؤال',
    edited: 'عُدّل السؤال بعد هذا البلاغ',
    empty: 'لا توجد بلاغات',
    state: { OPEN: 'مفتوحة', CLOSED: 'تمت مراجعتها' },
    action: { report: 'الإبلاغ عن خطأ', close: 'تمت المراجعة', edit: 'تعديل السؤال' },
  },
  // NEW TEXTS: not in the requirements, for the project owner to review
  practiceNew: {
    count: 'عدد الأسئلة', history: 'الاختبارات السابقة', answered: 'أُجيب عن {done} من {total}', showResult: 'عرض النتيجة',
    closeTitle: 'هل راجعت هذه البلاغات؟ عددها: {count}', openReports: 'أسئلة عليها بلاغات مفتوحة. عددها: {count}',
    reportedText: 'النص الذي رآه الطالب', closedBy: 'تمت المراجعة بواسطة: {name} بتاريخ {date}', send: 'إرسال البلاغ',
    openCount: 'البلاغات المفتوحة: {count}', subject: 'المادة', state: 'الحالة',
    fromExam: 'أُرسل من صفحة نتيجة امتحان', toExam: 'فتح الامتحان', otherInExam: 'يختلف السؤال في هذا الامتحان عن نسخته الحالية في البنك',
  },
} as const
```

Used again: the texts of ET 4 and 7 (question view, dialog, "إجابتك", "الإجابة الصحيحة", "إجابة صحيحة", "إجابة خاطئة", "بلا إجابة", "إرسال الإجابات"), "جارٍ الحفظ…", "تم الحفظ", "تعذّر الحفظ. تحقق من الاتصال وحاول مرة أخرى", "النص أطول من الحد المسموح", "تعديل السؤال", "إخفاء السؤال", "مخفي", "تراجع", "رجوع". A script found every quoted text of the requirements here.

**New texts for the owner:** everything in `practiceNew`.

## 11. Audit entries

| Action | `details` |
|--------|-----------|
| `question_reported` | `subjectId`, `questionId`, `reportIds` with one ID, and `examId` when it came from an exam |
| `question_reports_closed`, `question_reports_reopened` | `subjectId`, `questionId`, `reportIds` |

Written with `recordChange()` in the same transaction. Never the text of a report or a question. Creating, answering and submitting write no entry (8.3).

## 12. Testing

The project owner asked on 2026-12-27 for few tests. A trial version of the code therefore proved only the risky parts, each once.

**Proved on PostgreSQL 16** (7 tests and one measurement of the trial version). The tests ran once more after the change of the owner.

| Part | Result |
|------|--------|
| Schema and raw SQL behind all migrations of specs 1, 2 and 6 and the unfinished ones of ET | Valid, no difference |
| Secrecy | Main tests 1 and 2 of §3.4; the correct answers change no response before the submission |
| Same moment | The table of §4 |
| Open exam | Closes only its subject and its students; unfinished work and scores come back at its end; a demo exam closes nothing |
| Permissions | One answer for foreign, unknown and "by mistake"; roles |
| Constraints | 7 forbidden writes refused |

**Speed**, with 5,000 questions, 60 unreleased exams with 100 questions each, and 300,000 older practice exams of 60 students, on the shared computer. Measured with the older code, which also compared every question with the exams; the present code does less, and was not measured again:

| Request on the server | Median | Slowest |
|---|---|---|
| Create, 30 questions (allowed: 2 s) | 55 ms | 119 ms |
| Create, 40 students at once | 511 ms | 667 ms |
| Open the page | 39 ms | 108 ms |
| List | 45 ms | 194 ms |
| Save one answer | 35 ms | 104 ms |
| Submit | 36 ms | 74 ms |

**Proved by the tests of the server** (`tests/integration/practice/`, tasks 1 to 8 and 12), with the real `openExams()` of ET: also the makeup exam and the running attempt of 2.2 and 2.3, the limits of 1.4 to 1.7, 24 hours and one millisecond before it, 20 reports, the rollback when the audit entry fails, the table of §9 through the real actions and the route, and one save over HTTP on the built site.

**Pages and browser:** the tests of the pages and components, and one browser test at 360 px with a lost connection, submission, result, report, closing by admin and the back button. The test of every criterion is in [coverage.md](coverage.md).

**Seed** (8.5): a submitted and an unfinished practice exam, an open and a closed report, and a subject whose running midterm closes practice, relative to the real date.

## 13. Requirements coverage

Each entry: criterion → section. A script checked that all 68 criteria appear once and that every section exists.

| Requirement | Criterion → section |
|---|---|
| 1. Creating | 1.1 → 3.1, 8; 1.2 → 3.1; 1.3 → 10; 1.4 → 5, 8; 1.5 to 1.7 → 5; 1.8 → 1, 2.3; 1.9 → 4, 5; 1.10 → 5, 10; 1.11 → 2.2, 5; 1.12 → 12 |
| 2. Open exam | 2.1 → 3.1, 15; 2.2 to 2.4 → 15; 2.5 → 3.1, 6, 8; 2.6 → 3.1, 12; 2.7 → 3.1, 6; 2.8 → 3.1, 4 |
| 3. Answering | 3.1 → 5, 8; 3.2 → 6; 3.3 → 6; 3.4 → 6, 15; 3.5 → 4, 6; 3.6 → 3.1; 3.7 → 3.2; 3.8 → 2.1, 3.2; 3.9 → 8 |
| 4. Result | 4.1 → 8, 9; 4.2 → 3.2, 8; 4.3 → 3.1; 4.4 → 3.2, 3.3; 4.5 → 8, 10; 4.6 → 3.1, 3.4; 4.7 → 8; 4.8 to 4.9 → 9 |
| 5. Reporting | 5.1 → 7, 8; 5.2 to 5.6 → 7, 10; 5.7 → 7, 9 |
| 6. Reviewing | 6.1 → 7, 8; 6.2 to 6.6 → 7; 6.7 → 10; 6.8 → 2.2, 8 |
| 7. Secrecy | 7.1 to 7.4 → 9; 7.5 to 7.6 → 3.3, 3.4, 9; 7.7 → 3.1; 7.8 → 4; 7.9 → 8, 9, 11; 7.10 → 8 |
| 8. Audit | 8.1 to 8.3 → 11; 8.4 → 1, 3.1, 5; 8.5 → 12 |

## 14. Risks

| Risk | Answer |
|------|--------|
| Students learn questions of an exam in practice | Accepted by the owner. §3.3 says how a teacher can avoid it |
| One student sends very many requests: each waits with a connection to the database | Each takes about 50 ms. The shared limit for all routes is planned for the final security phase (`docs/progress.md`) |
| Somebody adds the exams to a query of this spec later, for example to be helpful | Main test 1 of §3.4 finds every difference in a response |
| 500 practising students, one answer each 10 seconds | About 50 saves a second, each below the 35 ms above. Measure again in the final speed test |
| The tables grow | §1, D9. If it ever matters, the questions of practice exams older than 24 hours are no longer shown to anybody and could be deleted after a decision of the owner |

## 15. Changes to other specs and build order

**`question-bank-exams`**

| Where | Change |
|-------|--------|
| §7.2, task 8 | Already changed: `pickForPractice(tx, subjectId, count)` leaves out only hidden questions |
| §9 | Two more files may read `answer_keys` |
| Question page | Reachable from a report; nothing to change |

**`exam-taking`** (ET §3 and §10 already have these)

| What | Why |
|------|-----|
| `openExams(tx, studentId, now, subjectId?)` with `examId`, `type`, `name` (null for the midterm and the final), `subjectId`, `endsAt`, the latest end first | The one check of ET 10.8 (2.1 to 2.4). This spec leaves out `DEMO` |
| `usePager` with `QuestionPager`: one question, "السابق", "التالي", "كل الأسئلة", with points optional and an ID that is any text. The place is used as the ID | 3.1 |
| `SubmitDialog`, and `ResultItem` with points optional and a place below it for a button | 3.4, 4.1 |

If one of them does not fit in the browser, this spec builds a small own view; no other part changes.

**`foundation-auth`:** three names in `AuditAction`; `PRACTICE_EXAMS_PER_DAY`; the scan test accepts the new route; links on two dashboards; seed. **`academic-structure`:** nothing.

**Build order**

1. Schema, raw SQL, constraint tests
2. `practice-exams.ts`, `practice-results.ts`, operations, parallel and secrecy tests
3. Route, actions, permission matrix
4. Student pages, after the question view of ET
5. Reports: operation, admin page, dashboard number
6. Seed, browser test, check of all criteria

Steps 1 to 3 need specs 6 (phases 1 to 9) and the queries of ET.

## 16. Decisions

**The question to the project owner is answered** (2026-12-27): "the bank will have all the questions, the practice exams can have exams questions, if the real exam start, then a student can not do practice exam until the exam end". So no question is left out of practice because of an exam, and the earlier check of the questions, its lock on the bank and the state "over because of a question" are gone.

| # | Point | Decision |
|---|-------|----------|
| 1 | 4.5 gives a text for details after 24 hours, 2.5 another one while an exam is open | While an exam is open always the text of 2.5, for every practice exam of the subject |
| 2 | 7.8 says that no score is shown from the start of an exam, 4.3 and 4.7 always show old scores | The strict way: while an exam is open, the scores of its subject are hidden in the list and on the result page. They come back at its end |
| 3 | 3.5 shows the result when a submission is sent twice. And if an exam started between the two? | The text of 2.5. The first submission is kept, its result is there after the exam |
| 4 | "تراجع" (6.6) for which reports? | For those that were closed together |
