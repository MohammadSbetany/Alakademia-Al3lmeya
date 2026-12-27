# Design Document

**Status:** draft, 2026-12-27, for review. Requirements: [requirements.md](requirements.md) (68 criteria). Builds on [foundation-auth](../foundation-auth/design.md) (FA), [academic-structure](../academic-structure/design.md) (AS), [lectures-attendance](../lectures-attendance/design.md) (LA), [question-bank-exams](../question-bank-exams/design.md) (QE) and `exam-taking` (ET).

Numbers such as 3.7 are criteria of the requirements. "§3" is a section of this document, "QE §7" one of that design. Code blocks come from `prototype/`, where they were type-checked and run on PostgreSQL 16 with Prisma 7.10.1. §12 says what was tested and what was not. The design of `exam-taking` was not finished on this day; the prototype ran with a copy of its unfinished code, and §15 lists what this spec expects from it.

## 1. Overview and key decisions

A practice exam is one row with 5 to 30 rows of questions. One function decides at every request what the student may do with it. Nothing about "ended" or "no longer available" is ever saved, so no job is needed and no page changes data.

| # | Decision | Reason |
|---|----------|--------|
| D1 | `practiceState()` is the one decision for pages, the route and the operations: not allowed, closed by an open exam, over, open, submitted with or without details | 3.6, 3.7, 4.3 to 4.6 and 7.7 cannot differ between two places |
| D2 | All requests of one student wait for each other, with the advisory lock `practice:<student>`. It is the third parameter of `runChange()` | The limits of 50 and 20, "one unfinished", "submitted once" and "the last answer" are then simple checks. Unique indexes protect them a second time |
| D3 | Creating and submitting hold the bank with `shareBank()` | 7.8. Students do not wait for each other, only for a change of this bank |
| D4 | The check answers only yes or no for the whole practice exam | No caller can say, log or count which question is missing |
| D5 | The check also compares the **version that the student saw** with the exams | Gap in QE §7.2: see §3.2 |
| D6 | A question is called by its place, 1 to 30. The browser never gets an ID of the bank, also not after the submission | 7.5, 7.6. Otherwise a student could follow one question through many practice exams |
| D7 | The score is saved with the submission. The answer to a submission has no score; the result page shows it | The list (4.7) needs no correct answers. Versions never change, so the score stays right |
| D8 | Saving and submitting use a route, everything else Server Actions | Server Actions of one page wait for each other: one lost request would stop all later ones (3.3). ET and LA do the same |
| D9 | Practice exams are never deleted | They are the count of the day and the list of scores. 570,000 questions with answers need 106 MB |

**Files**

```
src/lib/practice/
├── index.ts            # Public API
├── rules.ts            # Limits and the 24 hours. Pure
└── operations.ts       # createPractice, savePractice, reportQuestion, setReportsClosed
src/lib/db/queries/
├── practice-questions.ts   # Of QE: pickForPractice, shareBank. allAllowed() replaces stillAllowed() (§3.2)
├── practice-exams.ts       # practiceSubjects, practiceState, page and list. Never reads answer_keys
├── practice-results.ts     # Score and result page. Reads answer_keys
└── question-reports.ts     # Admin only. Reads answer_keys
src/app/api/practice-exams/[id]/answers/route.ts
src/app/actions/{practice-exams,question-reports}.ts
src/app/student/practice/   # page.tsx, [id]/page.tsx, [id]/result/page.tsx
src/app/admin/question-reports/page.tsx
src/components/practice/    # NewPractice, PracticeScreen, PracticeResult, ReportQuestion, ReportEntry
```

No new package. New variable `PRACTICE_EXAMS_PER_DAY` in `env.ts` and `.env.example`: a whole number from 1 to 1000, 50 without a value (1.8).

## 2. Data model

### 2.1 Prisma schema additions

```prisma
// "اختبار تدريبي". Never a grade. The rows are never deleted: they are the count of the day and the list of scores
model PracticeExam {
  id            String    @id @db.Uuid // From the form, so sending it twice creates it once
  studentId     String    @map("student_id") @db.Uuid
  subjectId     String    @map("subject_id") @db.Uuid
  day           DateTime  @db.Date // Calendar day in Asia/Hebron
  dayNumber     Int       @map("day_number") @db.SmallInt // 1, 2, 3 … of this student on this day, over all subjects
  questionCount Int       @map("question_count") @db.SmallInt
  createdAt     DateTime  @map("created_at") @db.Timestamptz(3)
  submittedAt   DateTime? @map("submitted_at") @db.Timestamptz(3)
  correct       Int?      @db.SmallInt // The score, written with the submission
  replacedAt    DateTime? @map("replaced_at") @db.Timestamptz(3) // Ended for good by a newer one. The ends of 3.6 and 3.7 are never written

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
  day        DateTime  @db.Date // Calendar day in Asia/Hebron
  text       String // Only for admin
  createdAt  DateTime  @map("created_at") @db.Timestamptz(3)
  closedAt   DateTime? @map("closed_at") @db.Timestamptz(3)
  closedById String?   @map("closed_by_id") @db.Uuid

  student         User            @relation("ReportStudent", fields: [studentId], references: [id], onDelete: Restrict)
  closedBy        User?           @relation("ReportAdmin", fields: [closedById], references: [id], onDelete: Restrict)
  questionVersion QuestionVersion @relation(fields: [questionId, version], references: [questionId, number], onDelete: Restrict)

  @@unique([studentId, questionId, version])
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
  ADD CONSTRAINT practice_exams_score CHECK ((submitted_at IS NULL) = (correct IS NULL) AND correct BETWEEN 0 AND question_count),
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
    RAISE EXCEPTION 'This practice exam has ended' USING ERRCODE = 'restrict_violation';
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
- `replaced_at` is the only end that is saved: "for good" of 1.11. An exam that is over by time or by 3.7 keeps its row unchanged until the student creates a new one in this subject.
- `practice_questions` has no index on the question: nothing searches it, and questions are never deleted.
- A report belongs to the question and the version, not to a practice exam. So admin never sees from which practice exam it came (4.9).

## 3. Secrecy

### 3.1 The one decision

```typescript
export type PracticeState =
  | { state: 'OPEN' | 'OVER'; row: Row }
  | { state: 'CLOSED'; exam: OpenExamInfo; row: Row }
  /** `details`: whether the questions and answers may be shown now (4.3, 4.4, 2.5) */
  | { state: 'SUBMITTED'; details: 'SHOWN' | 'GONE' | OpenExamInfo; row: Row }

/**
 * The one decision about a practice exam, for pages and operations (3.6, 3.7, 4.3 to 4.6, 7.7). It changes nothing (8.4).
 * Null: of another student, of a subject that is not allowed, or an ID that does not exist. All look the same (7.3).
 * An open exam is asked first: while it is open, nothing says whether the questions are still allowed.
 */
export async function practiceState(tx: Tx, studentId: string, id: string, now: Date): Promise<PracticeState | null> {
  const row = await tx.practiceExam.findFirst({ where: { id, studentId }, select: fields })
  if (!row || (await practiceSubjects(tx, studentId, row.subjectId)).length === 0) return null
  const [exam] = await closingExams(tx, studentId, now, row.subjectId)
  const allowed = () => allAllowed(tx, row.subjectId, studentId, row.questions as Shown[], now, hebronDay(now))
  if (row.submittedAt) {
    if (exam) return { state: 'SUBMITTED', details: exam, row }
    return { state: 'SUBMITTED', details: !timeIsOver(row.submittedAt, now) && await allowed() ? 'SHOWN' : 'GONE', row }
  }
  if (row.replacedAt) return { state: 'OVER', row }
  if (exam) return { state: 'CLOSED', exam, row }
  return { state: !timeIsOver(row.createdAt, now) && await allowed() ? 'OPEN' : 'OVER', row }
}
```

- **The order matters.** An open exam is asked before the questions. While it is open, every practice exam of the subject gives the same text (2.5), whatever its questions are.
- `practiceSubjects()` is the rule of `offeringAccess()` of AS for whole subjects: every enrollment, also ended, completed or before a change of class, but not a membership "أُضيف بالخطأ" (1.2).
- Pages call it in one `REPEATABLE READ` transaction, together with the query of the texts. So the check and the texts are of the same moment, without a lock.
- WHILE in 3.7 and 4.4 is taken literally: a teacher who takes the question out of a draft gives the practice exam back, if its 24 hours are not over. Nobody loses work because of a mistake of a teacher.

### 3.2 Also the text that the student saw

`stillAllowed()` of QE compares only the present bank version. A case that it misses: a practice exam shows the text T. Then the question is edited to another text, and a teacher writes T again as a new exam question. The edited question is allowed, so the old practice exam would show T with its correct answer before the exam. `allAllowed()` replaces it and also compares the stored version. The `allowed` part of QE §7.2 stays as it is.

```typescript
export type Shown = { questionId: string; version: number }
/**
 * May this student still see all of these questions (practice-exams 3.7, 4.4, 7.7)? Only yes or no, so no caller can say which one is missing.
 * It also compares the version that the student saw: after an edit in the bank, only that old text can be the same as a new exam question.
 */
export async function allAllowed(tx: Tx, subjectId: string, studentId: string, shown: Shown[], now: Date, today: Day): Promise<boolean> {
  const [{ count }] = await tx.$queryRaw<{ count: number }[]>`${allowed(subjectId, studentId, now, today)}
    SELECT count(*)::int AS count FROM unnest(${shown.map((q) => q.questionId)}::uuid[], ${shown.map((q) => q.version)}::int[]) n (id, version)
    JOIN allowed a ON a.id = n.id JOIN question_versions v ON v.question_id = n.id AND v.number = n.version
    WHERE NOT EXISTS (SELECT 1 FROM secret s WHERE s.similar_key = v.similar_key)
      AND NOT EXISTS (SELECT 1 FROM secret s WHERE s.bank_key = v.similar_key)`
  return count === shown.length
}
```

This is stricter than the glossary ("whatever its version"), and it closes a practice exam only when a real exam question has this text. An edit alone still closes nothing (3.8).

### 3.3 What a student can and cannot find out

| Question | Answer |
|----------|--------|
| Is a missing question hidden, or in an exam? | Not visible. The test does the same steps in both worlds and compares all responses, byte for byte |
| Which question of a closed practice exam is it? | Not said, no number, no place |
| "المتاح الآن [count]" (1.6) | Only in a small bank, with at most 29 allowed questions. It changes when an exam gets questions, so it shows **how many**, never which. 1.6 asks for this number |
| The list | An unfinished practice exam of 3.7 is missing from the list, like one after 24 hours. While an exam is open it stays in the list, because its absence would answer the question |
| A submitted one whose details are closed | The list does not say it. The result page shows the same text for 4.3 and 4.4 |
| Correct answers before the submission | They are in `answer_keys`, which `practice-exams.ts` never reads. The route reads it only inside a submission that passed all checks |

**What this design cannot prevent.** A student who writes down the questions can compare two days: the questions that never come again are hidden or in the next exam, and the answers are known from the first day. In a bank of 300 questions with 30 in the exam, after 50 practice exams of 30 questions a question that is still allowed is missing with a chance of only 0.3%; after 10 practice exams with 31%. So 100 practice exams in two days show the exam almost exactly. No text of the site can hide this, because it follows from one shared bank (QE 12.6). A lower limit makes it slower but not impossible. Only questions that never were in practice are safe: those written new inside the exam (QE 8.5). See §16, question 1.

Two more ways, both by QE 12.6 and not changed here: a question that is first imported and only days later put into an exam was in practice meanwhile, and the questions of a **cancelled** exam return to practice at once, also when admin restores the exam later. Both belong in the user guide.

### 3.4 Tests that find a mistake by themselves

- The test of QE §9 gets every student page, the route and all actions of this spec: change only the correct answers and difficulties, ask again, compare. The result page is in the test as the case that must differ.
- `answer-secrecy.test.ts` (QE): `practice-results.ts` and `question-reports.ts` join the list of files that read `answer_keys`. The page `/student/practice/[id]` and `practice-exams.ts` must not reach them; the result page and the route may.
- Every student response is searched for the IDs of all questions of the bank.

## 4. Concurrency

| Who | Takes, in this order | Waits for |
|-----|-----|-----------|
| Create, submit | `practice:<student>`, own user row `FOR SHARE`, subject `FOR SHARE` | Own other requests; a change of this bank |
| Save, report | `practice:<student>`, own user row `FOR SHARE` | Own other requests |
| Close or open reports | Own user row `FOR SHARE`, the reports in the order of their IDs | Another admin with the same reports |
| Pages | Nothing | Nobody |

- **Order:** advisory lock, user, subject, as in AS and QE. Only a student takes this advisory lock, always first and only the own one, so there is no deadlock. No exam row is locked: every change of an exam holds the subject row (QE §6.1).
- **The clock is read again** after the wait for the bank. Before that moment no exam can get a question any more, after it the check is made.
- An import of 5,000 questions holds the bank for up to 2.6 s (QE §4.5). A creation in this moment waits. After 5 s the student sees `auth.busy`.

| At the same moment | Result |
|--------------------|--------|
| 21 creations with 3 left on this day | Exactly 3 saved, day total 50 |
| The same creation three times | One practice exam |
| A question enters an exam while a practice exam with it is created or submitted | Either the request was first: the exam exists or the score is saved, and the questions are closed from the next request. Or the change was first: "لا توجد أسئلة كافية…" or the text of 3.6, no score. 24 rounds, all four results happened |
| Two submissions and five single answers | One score, equal to the saved answers. Later answers change nothing |
| The same report three times; two requests close them at once | One report; one audit entry |

## 5. Creating

```typescript
export type Created = { id: string } | { ask: 'FEWER'; count: number } | { ask: 'UNFINISHED'; unfinishedId: string }

/**
 * `id` comes from the form, so sending it twice creates one. An `ask` saves nothing: the student confirms FEWER by sending this count,
 * and UNFINISHED by sending the ID of the practice exam that ends.
 */
export const createPractice = (ctx: ChangeContext, limit: number, input: { id: string; subjectId: string; count: number; ends: string | null }) =>
  byStudent<Created>(ctx, async (c, studentId) => {
    if ((await practiceSubjects(c.tx, studentId, input.subjectId)).length === 0) return fail('auth.actionForbidden')
    const same = await c.tx.practiceExam.findUnique({ where: { id: input.id }, select: { studentId: true } })
    if (same) return same.studentId === studentId ? { success: true, data: { id: input.id } } : fail('auth.actionForbidden')
    await holdBank(c, input.subjectId)
    const [exam] = await closingExams(c.tx, studentId, c.now, input.subjectId)
    if (exam) return closedBy(exam)

    const day = toColumn(c.today)
    const { _max } = await c.tx.practiceExam.aggregate({ where: { studentId, day }, _max: { dayNumber: true } })
    const before = _max.dayNumber ?? 0
    if (before >= limit) return { ...fail('practice.dayLimit'), params: { count: String(limit) } }

    const picked = await pickForPractice(c.tx, input.subjectId, studentId, input.count, c.now, c.today)
    if (picked.length < MIN_QUESTIONS) return fail('practice.notEnough')
    if (picked.length < input.count) return { success: true, data: { ask: 'FEWER', count: picked.length } }

    const old = await c.tx.practiceExam.findFirst({
      where: { studentId, subjectId: input.subjectId, submittedAt: null, replacedAt: null },
      select: { id: true, createdAt: true, questions: { select: { questionId: true, version: true } } },
    })
    if (old) {
      const ended = timeIsOver(old.createdAt, c.now)
        || !(await allAllowed(c.tx, input.subjectId, studentId, old.questions as Shown[], c.now, c.today))
      if (!ended && old.id !== input.ends) return { success: true, data: { ask: 'UNFINISHED', unfinishedId: old.id } }
      await c.tx.practiceExam.update({ where: { id: old.id }, data: { replacedAt: c.now } })
    }
    await c.tx.practiceExam.create({ data: {
      id: input.id, studentId, subjectId: input.subjectId, day, dayNumber: before + 1, questionCount: picked.length, createdAt: c.now,
    } })
    await c.tx.practiceQuestion.createMany({ data: picked.map((q, i) => ({ practiceExamId: input.id, place: i + 1, questionId: q.id, version: q.version })) })
    return { success: true, data: { id: input.id } }
  })
```

- **The questions of the site** (1.6, 1.11) are answers of the operation that save nothing. The student confirms the first by sending the number that was shown, and the second by sending the ID of the practice exam that ends. If the number or the exam changed meanwhile, the site asks again.
- The order of the checks: subject, sent twice, open exam, limit, enough questions, unfinished one. So a refusal by the limit says nothing about the bank.
- `pickForPractice()` orders all allowed questions with `random()`. Each has the same chance (1.5), and the order of the selection is `place` (3.1).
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

**Lost connection.** The page keeps every choice that was made on it. One request runs at a time. What was not confirmed goes with the next answer. The submission sends **all choices made on this page**, not only the unconfirmed ones: a request that was lost and arrives late can then not change the result. When the submission gets no answer, the dialog stays open with the text of 3.3; sending again is safe, because the first submission counts (3.5). Choices are not stored on the device: 3.3 does not ask for it, and there is no time to lose.

**Two devices.** The last answer to a question wins. A submission sends only the choices of its own page, so it does not overwrite newer answers of the other device to other questions.

**An exam gets one of the questions while the page is open.** The student still sees the texts, but no answer. The next save removes them. The site cannot take back what is already on a screen.

An option is saved with its key, as in ET. The key belongs to the version of the practice exam and says nothing about the place or the correct answer (QE D4). The save reads no correct answer, so right and wrong take the same way (7.5).

## 7. Reports

- `reportQuestion` accepts a report only when `practiceState()` shows the details (5.5). Then come the text (cleaned with `cleanText()` of QE, at most 500 characters), "already reported", and the limit of 20.
- `setReportsClosed` gets the IDs that admin saw. A report that arrived later is not among them and stays open (6.5). If all of them already have the wanted state, the answer is "saved" without a second entry.
- `reportPage()` loads 20 questions with their reports, the present bank version with its correct answer, and the reported version only when it differs (6.3). Open: the oldest open report first. Closed: the one closed last first.
- "تراجع" stands beside each group of reports that were closed together, and opens exactly these.
- "تعديل السؤال" is a link to the question page of QE §11.1, "إخفاء السؤال" is `setHidden` of QE §8.3. Neither closes a report.

## 8. Pages and actions

| Page | Content |
|------|---------|
| `/student/practice` | One card for each subject, active ones first, with "اختبار جديد", or the text of 2.5 in its place. An unfinished practice exam stands above the cards with "متابعة الاختبار" and "أُجيب عن 3 من 10". Below, the submitted ones in pages of 20, each a link to its result |
| `/student/practice/[id]` | The questions. When over or closed only the text and a link back. Submitted: redirect to the result |
| `/student/practice/[id]/result` | Score, then the questions with the words of 4.1, "الإبلاغ عن خطأ", and the note of 4.2. Or the score with the text of 4.5 or 2.5. Not submitted: redirect to the questions |
| `/admin/question-reports` | Filters by subject and state in the URL (IDs only), cards of 6.2 to 6.6 |

Links: student dashboard; admin dashboard with `openReportCount()`.

| Component | Purpose |
|-----------|---------|
| `NewPractice` | A dialog with the number, 10 filled in. The questions of 1.6 and 1.11 appear in the same dialog, one after the other. The ID of the new practice exam is made when the dialog opens |
| `PracticeScreen` | The question view of ET without points and time (§15), plus the saving of §6 |
| `PracticeResult` | The result view of ET without points, with `ReportQuestion` below each question |
| `ReportQuestion` | Opens a text area in place, keeps the text after an error |
| `ReportEntry` | Card for admin: question with "الإجابة الصحيحة" as text, reports, three buttons |

- All as cards at 360 px, without a table; targets of 44 px; question texts only through `QuestionText` of QE. Texts of reports are normal React text with `pre-wrap` and `dir="auto"`.
- "Right", "wrong" and "chosen" are words, not only colors. Options are radio buttons, so the arrow keys work. After "التالي" the focus goes to the question, and the save state is a polite live region, but only for changes to and from the text of 3.3 (ET 15.2, 15.3).
- `no-store` comes from `src/proxy.ts`. Logout and back button as in QE §9.

**Server Actions**, each with `authorizeChange()`, `z.strictObject`, one operation, `refresh()`: `createPracticeAction`, `reportQuestionAction` (student), `setReportsClosedAction` (admin, at most 500 IDs).

## 9. Permissions

A = allowed, F = forbidden (page `/403`, or the text of AS 20.2), L = `/login`.

| Page or action | Student | Other student | Teacher | Admin | Visitor, deactivated |
|---|:-:|:-:|:-:|:-:|:-:|
| `/student/practice` | A, own data | - | F | F | L |
| `/student/practice/[id]`, `…/result` | A, own and subject of 1.2 | F | F | F | L |
| `createPracticeAction` | A, subject of 1.2 | F | F | F | L |
| Answers route, `reportQuestionAction` | A, own | F | F | F | L |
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
    fewer: 'المتاح الآن {count} من الأسئلة فقط. هل تريد إنشاء اختبار بها؟',
    notEnough: 'لا توجد أسئلة كافية في هذه المادة الآن',
    dayLimit: 'وصلت إلى الحد اليومي: {count} اختبارًا تدريبيًا. يمكنك إنشاء اختبار جديد غدًا',
    unfinished: 'لديك اختبار لم يكتمل في هذه المادة. سينتهي بلا نتيجة إذا أنشأت اختبارًا جديدًا',
    openExam: 'لديك امتحان مفتوح في هذه المادة: {exam}. يعود التدريب بعد {date}، {time}',
    over: 'انتهى هذا الاختبار. أنشئ اختبارًا جديدًا',
    score: 'نتيجتك: {correct} من {total}',
    edited: 'عُدّل هذا السؤال بعد إنشاء الاختبار، وقد تكون إجابته هنا غير دقيقة',
    detailsGone: 'لم تعد أسئلة هذا الاختبار متاحة',
    empty: 'لا توجد اختبارات تدريبية بعد',
    state: { UNFINISHED: 'لم يكتمل' },
    action: { new: 'اختبار جديد', create: 'إنشاء الاختبار', continue: 'متابعة الاختبار' },
  },
  questionReports: {
    title: 'الإبلاغات عن الأسئلة',
    ask: 'ما الخطأ في السؤال؟',
    textRequired: 'اكتب الخطأ الذي وجدته',
    sent: 'تم إرسال الإبلاغ. شكرًا لك',
    already: 'أبلغت عن هذا السؤال من قبل',
    dayLimit: 'وصلت إلى الحد اليومي للإبلاغات. حاول غدًا',
    done: 'أبلغت عن هذا السؤال',
    edited: 'عُدّل السؤال بعد هذا الإبلاغ',
    empty: 'لا توجد إبلاغات',
    state: { OPEN: 'مفتوحة', CLOSED: 'تمت مراجعتها' },
    action: { report: 'الإبلاغ عن خطأ', close: 'تمت المراجعة' },
  },
  // NEW TEXTS: not in the requirements, for the project owner to review
  practiceNew: {
    count: 'عدد الأسئلة', history: 'الاختبارات السابقة', answered: 'أُجيب عن {done} من {total}', showResult: 'عرض النتيجة',
    closeTitle: 'هل راجعت هذه الإبلاغات؟ عددها: {count}', openReports: 'أسئلة عليها إبلاغات مفتوحة. عددها: {count}',
    reportedText: 'النص الذي رآه الطالب', closedBy: 'راجعها {name} بتاريخ {date}', send: 'إرسال الإبلاغ',
  },
} as const
```

Used again: the texts of ET 4 and 7 (question view, dialog, "إجابتك", "الإجابة الصحيحة", "إجابة صحيحة", "إجابة خاطئة", "بلا إجابة", "إرسال الإجابات"), "جارٍ الحفظ…", "تم الحفظ", "تعذّر الحفظ. تحقق من الاتصال وحاول مرة أخرى", "النص أطول من الحد المسموح", "تعديل السؤال", "إخفاء السؤال", "مخفي", "تراجع", "رجوع". A script found every quoted text of the requirements here.

**New texts for the owner:** everything in `practiceNew`.

## 11. Audit entries

| Action | `details` |
|--------|-----------|
| `question_reported` | `subjectId`, `questionId`, `reportIds` with one ID |
| `question_reports_closed`, `question_reports_reopened` | `subjectId`, `questionId`, `reportIds` |

Written with `recordChange()` in the same transaction. Never the text of a report or a question. Creating, answering and submitting write no entry (8.3).

## 12. Testing

The project owner asked on 2026-12-27 for few tests. The prototype therefore proves only the risky parts, each once.

**Proved on PostgreSQL 16** (`prototype/tests/practice/`, 10 tests and one measurement)

| Part | Result |
|------|--------|
| Schema and raw SQL behind all migrations of specs 1, 2 and 6 and the unfinished ones of ET | Valid, no difference |
| Secrecy | The table of §3.3: a hidden question and an exam question give equal responses; the old text of §3.2; near-copies; 15 practice exams without any of the 10 secret questions; the correct answers change no response before the submission |
| Same moment | The table of §4 |
| Open exam | Closes only its subject and its students; unfinished work comes back after it; a demo exam closes nothing |
| Permissions | One answer for foreign, unknown and "by mistake"; roles |
| Constraints | 7 forbidden writes refused |

**Speed**, with 5,000 questions, 60 unreleased exams with 100 questions each, and 300,000 older practice exams of 60 students, on the shared computer:

| Request on the server | Median | Slowest |
|---|---|---|
| Create, 30 questions (allowed: 2 s) | 55 ms | 119 ms |
| Create, 40 students at once | 511 ms | 667 ms |
| Open the page | 39 ms | 108 ms |
| List | 45 ms | 194 ms |
| Save one answer | 35 ms | 104 ms |
| Submit | 36 ms | 74 ms |

A real subject has 2 to 6 unreleased exams, not 60.

**Not proved:** the route over HTTP, the Server Actions, every page and component, the lost connection in a browser, the back button, the makeup exam and the running attempt of 2.2 and 2.3 (they are inside `openExams()` of ET), a list with many reports, and the limit of 20 reports (the same code pattern as the limit of 50).

**The builder adds:** the matrix of §9 through the real actions and the route; 1.4 to 1.7 at their limits; 24 hours and one millisecond beside it; the 20 reports; a rollback when the audit entry fails; one browser test at 360 px with a lost connection, submission, result, report and closing by admin.

**Seed** (8.5): a submitted and an unfinished practice exam, an open and a closed report, and a subject whose running midterm closes practice, relative to the real date.

## 13. Requirements coverage

Each entry: criterion → section. A script checked that all 68 criteria appear once and that every section exists.

| Requirement | Criterion → section |
|---|---|
| 1. Creating | 1.1 → 3.1, 8; 1.2 → 3.1; 1.3 → 10; 1.4 → 5, 8; 1.5 to 1.7 → 5; 1.8 → 1, 2.3; 1.9 → 4, 5; 1.10 → 5, 10; 1.11 → 2.2, 5; 1.12 → 12 |
| 2. Open exam | 2.1 → 3.1, 15; 2.2 to 2.4 → 15; 2.5 → 3.1, 6, 8; 2.6 → 3.1, 12; 2.7 → 3.1, 12; 2.8 → 3.1, 4 |
| 3. Answering | 3.1 → 5, 8; 3.2 → 6; 3.3 → 6; 3.4 → 6, 15; 3.5 → 4, 6; 3.6 → 3.1; 3.7 → 3.1, 3.3; 3.8 → 2.1, 3.2; 3.9 → 3.3, 8 |
| 4. Result | 4.1 to 4.2 → 8, 9; 4.3 to 4.6 → 3.1, 3.3; 4.7 → 8; 4.8 to 4.9 → 9 |
| 5. Reporting | 5.1 → 7, 8; 5.2 to 5.6 → 7, 10; 5.7 → 7, 9 |
| 6. Reviewing | 6.1 → 7, 8; 6.2 to 6.6 → 7; 6.7 → 10; 6.8 → 2.2, 8 |
| 7. Secrecy | 7.1 to 7.4 → 9; 7.5 to 7.6 → 3.3, 3.4, 9; 7.7 → 3.1; 7.8 → 4; 7.9 → 8, 9, 11; 7.10 → 8 |
| 8. Audit | 8.1 to 8.3 → 11; 8.4 → 1, 3.1, 5; 8.5 → 12 |

## 14. Risks

| Risk | Answer |
|------|--------|
| Comparing two days shows the next exam | §3.3 and §16. Not solvable in this spec |
| One student sends very many requests: each waits with a connection to the database | Each takes about 50 ms. The shared limit for all routes is planned for the final security phase (`docs/progress.md`) |
| Somebody uses `stillAllowed()` again | It no longer exists |
| 500 practising students, one answer each 10 seconds | About 50 checks a second. With a normal number of unreleased exams much less than the 35 ms above. Measure again in the final speed test |
| The tables grow | §1, D9. If it ever matters, the questions of practice exams older than 24 hours are no longer shown to anybody and could be deleted after a decision of the owner |

## 15. Changes to other specs and build order

**`question-bank-exams`**

| Where | Change |
|-------|--------|
| §7.2, task 8 | `allAllowed()` in place of `stillAllowed()` (§3.2). Its secrecy test calls it instead |
| §9 | Two more files may read `answer_keys` |
| Question page | Reachable from a report; nothing to change |

**`exam-taking`**, expected and not yet approved there:

| What | Why |
|------|-----|
| `openExams(tx, studentId, now, subjectId?)` with `examId`, `type`, **`name`**, `subjectId`, `endsAt`, the latest end first. `name` is missing in its present code | The one check of ET 10.8 (2.1 to 2.4). This spec leaves out `DEMO` |
| The question view (one question, "السابق", "التالي", "كل الأسئلة") as a component without its own saving, with points and time optional, and a question ID that is any text. The place is used as the ID | 3.1 |
| The dialog of ET 7.1 and 7.2, and one question of the result view, with points optional and a place below it for a button | 3.4, 4.1 |

If ET builds its screen too closely around the timer, this spec builds a small own view; no other part changes.

**`foundation-auth`:** three names in `AuditAction`; `PRACTICE_EXAMS_PER_DAY`; the scan test accepts the new route; links on two dashboards; seed. **`academic-structure`:** nothing.

**For the tasks:** the prototype writes with Prisma inside `operations.ts`; `structure.md` wants these queries in `src/lib/db/queries/`. The texts go into `ar.ts`. `Change` with `role` and `clock` comes from QE.

**Build order**

1. Schema, raw SQL, constraint tests, `allAllowed()`
2. `practice-exams.ts`, `practice-results.ts`, operations, parallel and secrecy tests
3. Route, actions, permission matrix
4. Student pages, after the question view of ET
5. Reports: operation, admin page, dashboard number
6. Seed, browser test, check of all criteria

Steps 1 to 3 need specs 6 (phases 1 to 9) and the queries of ET.

## 16. Open points

**Decided here, the safest way**

| # | Point | Decision |
|---|-------|----------|
| 1 | Glossary: allowed "whatever its version". But an old text can be the text of a new exam question | Stricter: also the version that the student saw (§3.2) |
| 2 | 3.9 wants unfinished practice exams in the list, 3.7 treats some as ended, 4.7 hides ended ones | Not in the list. While an exam is open it stays in the list, so that the list says nothing about its questions |
| 3 | 4.5 gives one text for closed details, 2.5 another one while an exam is open | While an exam is open always the text of 2.5, for every practice exam of the subject |
| 4 | "WHILE" in 3.7 and 4.4: can it come back? | Yes, within the 24 hours |
| 5 | "تراجع" (6.6) for which reports? | For those that were closed together |

**For the project owner**

| # | Question | Recommended answer |
|---|----------|--------------------|
| 1 | A student who writes down the questions of many practice exams can see after some days which questions no longer come. They are probably in the next exam. The site cannot hide this while both use one bank. What do we do? | Keep the rules and the limit of 50. Teachers write a part of each midterm and final as new questions directly in the exam, and the user guide says so. A lower limit would only make it slower |
