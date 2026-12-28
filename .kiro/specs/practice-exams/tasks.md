# Implementation Plan

## Overview

This plan builds `practice-exams` (spec 10) from [requirements.md](requirements.md) and [design.md](design.md) in small ordered tasks. "§6" is a section of the design. "QE 8" is task 8 of `question-bank-exams/tasks.md`. "ET step 2" is step 2 of the build order of `exam-taking/design.md` §18 (spec 7 has no task list yet). "AS", "LA" and "BL" are `academic-structure`, `lectures-attendance` and `books-library`.

| Phase | Tasks | Model | Needs from other specs | Needs these phases |
|---|---|---|---|---|
| 1. Database and shared base | 1-2 | Opus | QE 1, 2 | - |
| 2. Server | 3-6 | Opus | QE 3, 5, 7, 8 (`pickForPractice`), 9 (`answer-secrecy.test.ts`); ET step 2 (`openExams`) | 1 |
| 3. Route, actions, permissions | 7-8 | Opus | `hasOwnOrigin`, `save-route.ts`, scan test (LA, BL or QE 17) | 2 |
| 4. Student pages | 9-11 | Sonnet | QE 6 (`QuestionText`); ET steps 9, 10 (question view, dialog, result view) | 3 |
| 5. Reports | 12-13 | task 12 Opus, task 13 Sonnet | QE 11, 29, 30 (hide, question page, admin links) | 2, 3; task 13 also 4 |
| 6. Review, seed, browser | 14-16 | task 14 Opus (new agent), 15-16 Sonnet | QE 45, the seed of spec 7, AS 52 | 1 to 5 |
| 7. Final check | 17-19 | 👤, then Opus | nothing more | all |

**How each task runs**

1. One task, then the next. A subagent does one phase. Rules: `docs/agent-rules.md`.
2. **Few tests** (owner, 2026-12-27): run only the tests of what the task adds, and the type check. A task is done when these pass. The whole unit, integration and browser suite runs **once**, in task 18.
3. One local commit per finished task, named "Spec 10, task N: …". Nothing is pushed.
4. If the design or a requirement is wrong, correct it first and say so. Never weaken a test. Adding tables, rows or audit actions to an exact list in an old test is not weakening.
5. Queries are in `src/lib/db/queries/`. All Arabic texts are in `src/lib/i18n/messages/ar.ts`. A text that is not in the requirements goes into `practiceNew`.

**The prototype** was deleted with task 19; Git keeps it. "Missing:" in a task below says what it did not have.

**The rule of the owner (2026-12-27):** practice exams may contain questions of exams. Only hidden questions stay out of new ones. While an exam of the student is open, practice in its subject gives nothing. No code of this spec looks at the questions of an exam.

**Corrections to the design that the tasks include** (correct design.md in the task named):

| # | Change | Task |
|---|---|---|
| C1 | `examName()` moves from `operations.ts` to `rules.ts`. `operations.ts` imports `practice-results.ts`, so a page that uses the name would reach the correct answers | 3 |
| C2 | `createPractice` gets its own file `create.ts`, and `actions/practice-exams.ts` imports only it. Otherwise the list page reaches the correct answers through its action (§3.4, QE §9) | 4, 7 |
| C3 | A report text with U+0000 or half a surrogate is refused with `academics.staleData`, as in QE §3.1 | 12 |
| C4 | The reported version of 6.3 also shows its correct answer. Else an edit of only the answer looks like no change | 12 |
| C5 | The text "تعديل السؤال" (6.4) is in no message file: add it | 2 |

**Marks:** 👤 **YOU** is a step for the project owner.

## Tasks

### Phase 1: Database and shared base

**Model:** Opus. **Needs:** QE 1, 2.

- [x] 1. Add the three tables, constraints and triggers
  - The schema of §2.1 with the relations on `User`, `Subject` and `QuestionVersion`, and the raw SQL of §2.2 as a second migration. Name both folders after the newest migration on `master`. Never touch `alakademia_dev`.
  - Design: §2. Prototype: `prisma/fragment-practice.prisma`, `prisma/migrations/`. Missing: the exact lists of the schema test
  - Files: `prisma/schema.prisma`, two folders in `prisma/migrations/`, `tests/integration/schema.test.ts`, `tests/integration/practice/constraints.test.ts`
  - Tests: the catalog; no DELETE or TRUNCATE; no change after submitted or replaced; a second unfinished one and a second report refused
  - _Requirements: 1.11, 5.4, 6.8_

- [x] 2. Add the texts, audit actions, limits and the setting
  - §10 into `ar.ts`, also "تعديل السؤال" (C5). The three actions of §11. `rules.ts`. `PRACTICE_EXAMS_PER_DAY` (1 to 1000, default 50).
  - Design: §1, §10, §11. Prototype: `src/lib/i18n/messages/practice.ts`, `src/lib/practice/rules.ts`. Missing: C5, the setting
  - Files: `src/lib/i18n/messages/ar.ts`, `src/lib/audit/index.ts`, `src/lib/practice/rules.ts`, `src/lib/config/env.ts`, `.env.example`, `tests/unit/practice/rules.test.ts`, `tests/unit/i18n/messages.test.ts`, `tests/unit/config/env.test.ts`
  - Tests: every quoted text of the requirements exists; 24 hours and one millisecond before; the setting at 0, 1, 1000, 1001 and empty
  - _Requirements: 1.8, 3.6, 4.3_

### Phase 2: Server

**Model:** Opus. **Needs:** QE 3, 5, 7, 8, 9 and ET step 2. `openExams()` gives `name` (null for the midterm and the final, whose name is their type).

- [x] 3. Add the one decision about a practice exam
  - `practiceSubjects`, `closingExams` (without demo exams), `practiceState`; `examName` in `rules.ts` (C1). An open exam comes before every other state.
  - Design: §3.1, §15. Prototype: `src/lib/db/queries/practice-exams.ts` (first part), `own-exams.ts` of spec 7. Missing: tests of 2.2 and 2.3, which the design did not prove
  - Files: `src/lib/db/queries/practice-exams.ts`, `src/lib/practice/rules.ts`, `tests/integration/practice/state.test.ts`
  - Tests: subjects of 1.2 (ended, moved, stopped, by mistake); each state; an open exam beats over and submitted; exactly 24 hours and one millisecond before, for 3.6 and 4.3; a demo closes nothing; a later makeup exam and a running attempt close; after the release without a makeup it does not; an undecided request does not
  - _Requirements: 1.1, 1.2, 2.1, 2.2, 2.3, 2.4, 2.6, 2.8, 3.6, 4.3, 7.3, 7.7, 8.4_

- [x] 4. Create a practice exam
  - `createPractice` with the lock `practice:<student>` and the two questions that save nothing. Nothing of the bank is locked.
  - Design: §4, §5, §2.3. Prototype: `createPractice` in `src/lib/practice/operations.ts`, `tests/practice/practice.test.ts`, `help.ts`, `speed.test.ts`. Missing: `create.ts` (C2); writes in the query file; 1.6 and 1.7 at their limits
  - Files: `src/lib/practice/create.ts`, `index.ts`, `src/lib/db/queries/practice-exams.ts`, `tests/integration/practice/create.test.ts`, `speed.test.ts`
  - Tests: 4 and 5 questions that are not hidden, one less than wanted; questions of a draft and a published exam are in, hidden ones are out; unfinished: ask, confirm, already over; sent twice; 21 requests with 3 left give exactly 3; the next Hebron day; 5,000 questions within 2 seconds
  - _Requirements: 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 1.11, 1.12, 2.5, 7.7, 7.8, 8.3_

- [x] 5. Save answers, submit, and read the pages
  - `savePractice`, `countCorrect`, `practicePage`, `practiceList`, `practiceResult`.
  - Design: §3.1, §3.2, §6, §8, §9. Prototype: `savePractice` in `operations.ts`, `practice-exams.ts`, `practice-results.ts`. Missing: writes in query files; the pages' queries have few tests
  - Files: `src/lib/practice/operations.ts`, `src/lib/db/queries/practice-exams.ts`, `practice-results.ts`, `tests/integration/practice/answer.test.ts`
  - Tests: score with missing answers; a question that was edited or hidden after the creation keeps text, answer and score, and only the edited one has the note; second submission keeps the first; save after it; submit against single saves at the same time; details at 24 hours; list order, 20 per page, over ones missing
  - _Requirements: 2.7, 3.2, 3.4, 3.5, 3.7, 3.8, 3.9, 4.1, 4.2, 4.3, 4.4, 4.5, 4.7, 4.9, 7.5_

- [x] 6. Prove the two main secrecy tests
  - (1) No response says that a practice question is in an exam or hidden. (2) From the start of an open exam nothing is saved or shown in its subject. Each later page, action and route of this spec joins both tests.
  - Also in the secrecy tests of QE: `practice-results.ts` and `question-reports.ts` may read `answer_keys`; the list page, the page `[id]` and `practice-exams.ts` never reach them.
  - Design: §3.3, §3.4, §4. Prototype: `tests/practice/practice.test.ts` has both. Missing: the lists of the QE test
  - Files: `tests/unit/answer-secrecy.test.ts`, `tests/integration/exams/secrecy.test.ts`, `tests/integration/practice/secrecy.test.ts`
  - Tests: (1) all responses equal before and after the questions enter a draft, a demo exam and a published exam, and after one is hidden. (2) At the first and last millisecond of the exam: create, save, submit, report and all pages give only the text of 2.5, no question, answer or score; the rows do not change; a request that waited for the lock over the start is refused; at the end everything is back. No response before the submission changes with the correct answers; no bank ID in any response
  - _Requirements: 2.5, 2.7, 4.4, 4.6, 7.5, 7.6, 7.7, 7.8_

### Phase 3: Route, actions, permissions

**Model:** Opus. **Needs:** `hasOwnOrigin`, `answer`/`forbidden`/`readInput` and the scan test that accepts such a route. Use them if they exist, else build them here as LA tasks 10 and 15 describe.

- [x] 7. Add the answers route and the create action
  - §6 route; `createPracticeAction` (text to number with `convertArabicDigits`).
  - Design: §5, §6, §8. Prototype: `src/app/api/practice-exams/[id]/answers/route.ts`. Missing: the action; no test over HTTP
  - Files: `src/app/api/practice-exams/[id]/answers/route.ts`, `src/app/actions/practice-exams.ts`, `tests/unit/auth/authorization-coverage.test.ts`, `tests/integration/practice/route.test.ts`
  - Tests: foreign origin; bad body, the same place twice; 4, 31, "٥", "5.5" and empty; foreign, unknown and non-UUID ID answer the same; on the built site one save, `no-store`
  - _Requirements: 1.4, 3.2, 7.1, 7.2, 7.4, 7.9_

- [x] 8. Test the permission table and keep practice out of grades
  - Every action and the route of §9 as student, other student, teacher, admin, visitor and deactivated account. Scan: the three tables are used only in the files of §1.
  - Design: §9. Prototype: `tests/practice/practice.test.ts` (permissions). Missing: real actions and route
  - Files: `tests/integration/practice/permission-matrix.test.ts`, `tests/unit/practice/boundaries.test.ts`
  - Tests: the table of §9; no teacher or admin query gives a practice exam; grade, academic record and AS 21.12 code do not import these files
  - _Requirements: 4.8, 4.9, 7.1, 7.2, 7.3, 7.4, 8.3_

### Phase 4: Student pages

**Model:** Sonnet. **Needs:** QE 6, ET steps 9 and 10. **All pages:** cards at 360 px, targets of 44 px, question texts only through `QuestionText`, no access to the correct answers except the result page, checked in a real browser. The queries are of task 5.

Spec 7 gives these parts ready to share (ET design §10): `usePager` with `QuestionPager` (points optional, the ID is any text, `onChoose` saves), `SubmitDialog`, and `ResultItem` (points optional, `children` below it). They were only type-checked without points, so look at them in the browser. If one does not fit, build a small own view in `components/practice/` and say so (§15).

- [x] 9. Build "الاختبارات التدريبية" and the new practice dialog
  - Design: §8. Prototype: none
  - Files: `src/app/student/practice/page.tsx`, `src/components/practice/NewPractice.tsx`, `src/app/student/dashboard/page.tsx`, `tests/unit/components/new-practice.test.tsx`, `tests/integration/practice/pages.test.ts`
  - Tests: 10 filled in; both questions appear one after the other in the dialog; "رجوع" creates nothing; open exam text in place of the button; no score while an exam is open; empty texts; a teacher gets the message of AS 20.4
  - _Requirements: 1.1, 1.3, 1.4, 1.6, 1.11, 2.5, 3.9, 4.7, 7.2, 7.10_

- [x] 10. Build the answering page
  - Design: §6, §8. Prototype: none; `attempt-client.ts` of spec 7 is the pattern
  - Files: `src/app/student/practice/[id]/page.tsx`, `src/components/practice/PracticeScreen.tsx`, `QuestionPager` and `SubmitDialog` of spec 7, `tests/unit/components/practice-screen.test.tsx`
  - Tests: save states; lost request kept and sent with the next; submission sends all choices of this page; dialog with the number without answer; `over` and `openExam` remove the questions; 403 and redirect; arrow keys; foreign ID shows AS 20.4
  - _Requirements: 2.7, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 7.3, 7.9, 7.10_

- [x] 11. Build the result page
  - Design: §3.2, §8. Prototype: none; `ResultItem` of spec 7 shows one question
  - Files: `src/app/student/practice/[id]/result/page.tsx`, `src/components/practice/PracticeResult.tsx`, `ResultItem` of spec 7, `tests/unit/components/practice-result.test.tsx`, `tests/integration/practice/pages.test.ts`
  - Tests: score; "right", "wrong", "no answer" as words; the note of an edit; after 24 hours the score with the text of 4.5; during an open exam only the text of 2.5; unfinished goes to the questions
  - _Requirements: 2.5, 4.1, 4.2, 4.3, 4.5, 7.3, 7.6, 7.10_

### Phase 5: Reports

- [x] 12. Report a question and close reports (Opus)
  - `reportQuestion`, `setReportsClosed`, `openReportCount`, `reportPage`, their actions.
  - Design: §7, §11, §2.1. Prototype: the end of `operations.ts`, `src/lib/db/queries/question-reports.ts`. Missing: C3, C4; writes in the query file; the limit of 20; rollback
  - Files: `src/lib/practice/reports.ts`, `src/lib/db/queries/question-reports.ts`, `src/app/actions/question-reports.ts`, `design.md`, `tests/integration/practice/reports.test.ts`
  - Tests: empty, 501, U+0000; three equal reports give one; the 20th and 21st; refused after 24 hours and while an exam is open; close keeps a later report; twice gives one entry; reopen; entry without text; failed entry saves nothing; 25 reported questions give pages of 20, oldest first (not proved by the design)
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 6.1, 6.2, 6.3, 6.5, 6.6, 6.8, 7.1, 8.1, 8.2, 8.4_

- [x] 13. Build the report button and the admin page (Sonnet)
  - `ReportQuestion` on the result page; "البلاغات عن الأسئلة" with filters and the dashboard number. "تعديل السؤال" links to the question page of QE, "إخفاء السؤال" uses `setHidden`.
  - Design: §7, §8. Prototype: none
  - Files: `src/components/practice/ReportQuestion.tsx`, `PracticeResult.tsx`, `ReportEntry.tsx`, `src/app/admin/question-reports/page.tsx`, `src/app/admin/dashboard/page.tsx`, `tests/unit/components/report-question.test.tsx`, `tests/integration/practice/pages-reports.test.ts`
  - Tests: text kept after an error; "أبلغت عن هذا السؤال"; entry fields, "مخفي", reported version; "تراجع" per group; empty text; report text is plain; only admin
  - _Requirements: 5.1, 5.3, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 7.2, 7.10_

### Phase 6: Review, seed, browser test

- [x] 14. Security review by another agent (Opus, wrote none of this code)
  - Use `permission-review`, on a local server. Try: (1) to find out whether a practice question is in an exam or hidden, by comparing responses, the list, the errors, the numbers of 1.6 and the notes of 4.2; to see or save anything in the subject from the start of an open exam, also with an old page, a second sending, a waiting request, a makeup exam and a running attempt; (2) to see a correct answer before the submission; (3) to read, answer or report another student's practice exam; (4) to create more than 50 a day, by parallel requests, around midnight and with reused IDs; (5) to submit twice, from two devices, or to change an answer after it. Also: logs, audit entries, caches, back button after logout.
  - Design: §3, §4, §9, §14
  - Files: fixes, with a failing test first, in `tests/integration/practice/`
  - Tests: one for each problem found. No serious or medium problem stays open. What the owner accepted in §3.3 is not a fault
  - _Requirements: 1.9, 2.5, 3.5, 4.6, 7.1, 7.3, 7.5, 7.6, 7.8, 7.9_

- [x] 15. Extend the development seed (Sonnet)
  - Design: §12. Prototype: `tests/practice/help.ts` (ideas only)
  - Files: `scripts/dev-seed/practice.ts`, `tests/integration/seed-dev-data.test.ts`
  - Tests: submitted and unfinished practice exam, open and closed report, one subject closed by a running midterm (dates relative to today); made with the operations; twice does not duplicate
  - _Requirements: 8.5_

- [x] 16. One browser test at 360 px (Sonnet)
  - Design: §12
  - Files: `tests/e2e/practice.spec.ts`
  - Tests: create, answer, lose the connection, submit, see the result, report; admin closes the report; back button after submission and after logout; no horizontal scrolling
  - _Requirements: 3.3, 3.4, 4.1, 5.3, 6.5, 7.9, 7.10_

### Phase 7: Final check

- [ ] 17. 👤 **YOU**: Read the new Arabic texts
  - Do these steps:
    1. Open the file `src/lib/i18n/messages/ar.ts`.
    2. Search for `practiceNew`.
    3. Read each Arabic text there. Also read "تعديل السؤال".
    4. Tell Claude which words to change.
  - Files: none
  - _Requirements: 7.10_

- [x] 18. Check every requirement (Opus, new agent)
  - **The one full run of this spec:** `npm run check`, all browser tests, `npm audit`. Then show for each of the 68 criteria the test or file that proves it. Say what is not proved. Put the advice of §3.3 (write new questions directly in the exam shortly before it starts) into the notes for the user guide.
  - Design: §13
  - Files: `.kiro/specs/practice-exams/tasks.md`, plus fixes
  - Tests: everything
  - _Requirements: all_

- [x] 19. Delete the prototype and update the documents
  - Last task. First check that nothing uses the folder and that each of its tests has an equal test in the project. Put C1 to C5 into design.md, if not done.
  - Design: §15
  - Files: `.kiro/specs/practice-exams/prototype/` (deleted), `design.md`, `docs/progress.md` (by the project manager)
  - Tests: type check; no file names the folder, except this plan
  - _Requirements: none, cleaning up_

### Phase 8: Reports from real exams

- [x] 20. The report in the result of a released exam (Opus)
  - Design: §2, §7, §9
  - Files: migration `question_reports_from_exams`, `src/lib/practice/report-question.ts`, `src/lib/db/queries/report-question.ts`, `src/app/actions/report-question.ts`, `ResultView`, `ReportQuestion`, `ReportEntry`
  - Tests: nothing before the release, one answer for every wrong ID, nothing without an attempt, one report for each place and no place that tells about another, the limit of the day, no change of a result
  - _Requirements: 5.8, 6.9_

## Later work (2026-12-28)

Work after the plan above, by branches that the project manager reviewed and merged. Each line names the criteria or the design section that describe it. No numbers, so a later task keeps its own. `lane/mut-access` and `lane/mut-grades` added only tests.

- [x] `lane/look`: the result of a practice exam is the shared `ResultItem` of the exams. _Design: §8_
- [x] `lane/slow-net`: a lost choice is sent again after 5 seconds, not only with the next one. _Requirements: 3.3; design §6_
- [x] `lane/big-data`: the practice page shows the subjects of earlier years closed under "مواد سابقة". _Requirements: 1.1; design §8_
- [x] `lane/small-ux`, `lane/arabic-proof`, `lane/arabic-proof-2`: dates with a time have one form, and the way back has one wording. _Requirements: 2.5_
- [x] `lane/desktop-look`: the practice exam stands in the middle like the real one. _`foundation-auth` design, "Shared UI Parts"_
- [x] `lane/arabic-words`: the words that the owner chose, `docs/arabic-wording-questions.md`, questions 7, 9. _Requirements: 5.3, 5.6, 6.1, 6.3, 6.7_

## Requirements Coverage

Each entry shows a criterion and the tasks that build or test it. Task 18 checks all again and is not counted. The table was written by a script.

| Requirement | Criterion → tasks |
|---|---|
| 1. Creating a Practice Exam | 1.1 → 3, 9; 1.2 → 3; 1.3 → 9; 1.4 → 7, 9; 1.5 → 4; 1.6 → 4, 9; 1.7 → 4; 1.8 → 2, 4; 1.9 → 4, 14; 1.10 → 4; 1.11 → 1, 4, 9; 1.12 → 4 |
| 2. Closed During an Open Exam | 2.1 → 3; 2.2 → 3; 2.3 → 3; 2.4 → 3; 2.5 → 4, 6, 9, 11, 14; 2.6 → 3; 2.7 → 5, 6, 10; 2.8 → 3 |
| 3. Answering and Submitting | 3.1 → 10; 3.2 → 5, 7, 10; 3.3 → 10, 16; 3.4 → 5, 10, 16; 3.5 → 5, 10, 14; 3.6 → 2, 3, 10; 3.7 → 5; 3.8 → 5; 3.9 → 5, 9 |
| 4. Result and Earlier Practice Exams | 4.1 → 5, 11, 16; 4.2 → 5, 11; 4.3 → 2, 3, 5, 11; 4.4 → 5, 6; 4.5 → 5, 11; 4.6 → 6, 14; 4.7 → 5, 9; 4.8 → 8; 4.9 → 5, 8 |
| 5. Reporting a Wrong Question | 5.1 → 12, 13; 5.2 → 12; 5.3 → 12, 13, 16; 5.4 → 1, 12; 5.5 → 12; 5.6 → 12; 5.7 → 12; 5.8 → 20 |
| 6. Reviewing Reports | 6.1 → 12, 13; 6.2 → 12, 13; 6.3 → 12, 13; 6.4 → 13; 6.5 → 12, 13, 16; 6.6 → 12, 13; 6.7 → 13; 6.8 → 1, 12, 13; 6.9 → 20 |
| 7. Permissions and Secrecy | 7.1 → 7, 8, 12, 14; 7.2 → 7, 8, 9, 13; 7.3 → 3, 8, 10, 11, 14; 7.4 → 7, 8; 7.5 → 5, 6, 14; 7.6 → 6, 11, 14; 7.7 → 3, 4, 6; 7.8 → 4, 6, 14; 7.9 → 7, 10, 14, 16; 7.10 → 9, 10, 11, 13, 16, 17 |
| 8. Audit and Safe Changes | 8.1 → 12; 8.2 → 12; 8.3 → 4, 8; 8.4 → 3, 12; 8.5 → 15 |

**Total:** 70 of 70 criteria are covered by at least one task.
