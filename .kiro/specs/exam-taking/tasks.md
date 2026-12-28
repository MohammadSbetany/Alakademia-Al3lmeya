# Implementation Plan

## Overview

This plan builds `exam-taking` (spec 7) from [requirements.md](requirements.md) and [design.md](design.md) in small ordered tasks. "§6" is a section of the design. "QE 8" is task 8 of `question-bank-exams/tasks.md`. "AS", "LA" and "BL" are the task lists of `academic-structure`, `lectures-attendance` and `books-library`, "RP" is `results-publishing`.

| Phase | Tasks | Model | Needs from other specs | Needs these phases |
|---|---|---|---|---|
| 1. Database, texts, pure rules, hooks | 1-3 | Opus | 1: QE 1. 2: QE 2, 3. 3: QE 5, 18, 19, 20, 22, 24 | - |
| 2. Own exams | 4 | Opus | QE 7 | 1 (tasks 1, 2) |
| 3. Attempts on the server | 5-8 | Opus | QE 5, 8; LA 10, 15 (or QE 17) | 1, 2 |
| 4. Results | 9-10 | Opus | QE 7, 8; AS 44 or QE 5 (teacher access) | 1, 2, task 5 |
| 5. Secrecy | 11 | Opus | QE 9 | 3, 4 |
| 6. Login that returns to the exam | 12 | Opus | nothing | - |
| 7. Exam page and lists | 13-14 | Sonnet | QE 41 | 2, 3, 6 |
| 8. Exam screen | 15-18 | 15-17 Opus, 18 Sonnet | QE 6; LA 12 | 3; tasks 17, 18 also task 13 |
| 9. Result view | 19 | Opus | QE 6 | 4, 7 |
| 10. Staff pages | 20-23 | Sonnet | QE 35, 40; AS 26 | 4; task 23 also task 13 |
| 11. Review, seed, speed, browser | 24-27 | 24 Opus (new agent), 26 Opus, 25 and 27 Sonnet | QE 45, 46-47; AS 52 | 1 to 10 |
| 12. Final | 28-31 | Sonnet, then 👤, then Opus | QE 48 or BL 44 (`PHONE_HOST`) | all |

**What can run at the same time**

- Phase 6 with anything. It can start now.
- Task 3 with phase 2 and phase 3. It only waits for the exam operations of spec 6.
- Phase 4 with tasks 6 to 8, after task 5.
- Phases 7 and 10 with each other, and with tasks 15 and 16 of phase 8 (task 17 needs the page of task 13). All add to `ar.ts` and `tests/unit/answer-secrecy.test.ts`: keep these changes small.
- Phase 9 with phase 10.
- Phases 1 to 4 run beside spec 6 only as far as the table allows. Spec 10 waits for task 4 (`openExams`), and for tasks 15 and 19 (shared parts).

**How each task runs**

1. One task, then the next. A subagent does one phase. Rules: `docs/agent-rules.md`.
2. **Few tests** (owner, 2026-12-27): run only the tests of what the task adds, and the type check. A task is done when these pass. The whole unit, integration and browser suite runs **once**, in task 30.
3. One local commit per finished task, named "Spec 7, task N: …". Nothing is pushed.
4. If the design or a requirement is wrong, correct it first and say so. Never weaken a test. Adding tables, rows or audit actions to an exact list in an old test is not weakening.
5. Queries are in `src/lib/db/queries/`. All Arabic texts are in `src/lib/i18n/messages/ar.ts`.
6. Student-side code imports the exact file, never `@/lib/exams` or `@/lib/question-bank` (C2). `import type` is fine.

**The prototype** was deleted with task 31; Git keeps it. "Prototype:" in a task below names the files that the task started from. "Missing:" says what they did not have. "Leave out:" says what must not be copied. `attempts.ts` reads and writes with Prisma in `lib/exams`: move this to `src/lib/db/queries/exam-attempts.ts`. Its message file goes into `ar.ts`.

**Refused by the owner (§17, P1 to P3):** no record, list or message about another login during an exam. No `login_at`, no `loginAt`, no `exam_attempt_continued`, no table "الدخول أثناء الامتحان", no `otherLogin` text. Never propose it again. The prototype on `master` no longer has them: do not bring them back from an older commit.

**Corrections to the design that the tasks include** (correct design.md in the task named):

| # | Problem | Change | Task |
|---|---|---|---|
| C1 | `/exams/[id]` shows `MakeupRequest` of spec 6. Its action reaches `lib/exams/makeups.ts`, which imports `operations.ts`, which imports `question-bank/operations.ts`: that file reads the correct answers. The secrecy test of QE §9 would find this path from a student page | `requestMakeup` gets its own `lib/exams/request-makeup.ts` and `app/actions/makeup-request.ts`, and `log()` its own file. Best done in QE 23 already; else in task 13 | 13 |
| C2 | The index files of `lib/exams` and `lib/question-bank` export (or will export) operations. One import of an index from student code reaches the correct answers | Student-side files import exact files. The secrecy test checks it | 11 |
| C3 | §18 says the scan of permissions accepts the three routes. It also refuses both new pages: they read the ID before `requireAuth(examId)`, and `/exams/[id]` has no `requireRole`. And it cannot see into `attemptRoute()` | Extend the scan for exactly these forms, with refusing cases | 7, 12 |
| C4 | 7.7: the exam page deletes the choices on the device and shows their number only in the state "تم إرسال الإجابات". A demo exam is released at its end, so its state is at once "ظهرت النتائج": nothing is shown or deleted. The same with a waiting makeup exam. And `open()` of the client drops kept choices without a count when the attempt has ended | Ask for lost choices whenever the last attempt has ended, whatever the state; `open()` asks first too | 16, 17 |
| C5 | When the first opening of the exam gets `auth.busy` (limit of 5.8, or an error), the client stays for ever at "جارٍ فتح الامتحان…": it retries with `save()`, which does nothing without a page number | Show "إعادة المحاولة", as for a lost connection | 16 |

**Marks:** 👤 **YOU** is a step for the project owner.

## Tasks

### Phase 1: Database, texts, pure rules, hooks

**Model:** Opus. **Needs:** QE 1, 2, 3, 5; task 3 also QE 18, 19, 20, 22, 24.

- [x] 1. Add the three tables, constraints and triggers
  - The schema of §2.1 with the relations on the other side, and the raw SQL of §2.2 as a second migration. Name both folders after the newest migration on `master`. Never touch `alakademia_dev`.
  - Design: §2.1, §2.2, §2.3. Prototype: `prisma/fragment.prisma`, `prisma/migrations/`. Missing: the exact lists of the schema test. Leave out: `login_at`
  - Files: `prisma/schema.prisma`, two folders in `prisma/migrations/`, `tests/integration/schema.test.ts`, `tests/integration/exam-taking/constraints.test.ts`
  - Tests: the catalog; no DELETE or TRUNCATE; an ended attempt cannot get a later end; no answer after the end or for a question of another exam; a second attempt in the exam refused
  - _Requirements: 3.8, 9.1, 16.3, 16.4_

- [x] 2. Add the texts, audit actions and pure rules
  - §12 into `ar.ts`; the two actions of §13; `attempt-rules.ts`, `intro-answers.ts`, `request-limit.ts`.
  - Design: §1, §12, §13. Prototype: `src/lib/i18n/messages/exam-taking.ts`, the three files. Missing: unit tests. Leave out: `exam_attempt_continued`, `otherLogin` and the other texts of P1 to P3
  - Files: `src/lib/i18n/messages/ar.ts`, `src/lib/audit/index.ts`, `src/lib/exams/attempt-rules.ts`, `intro-answers.ts`, `request-limit.ts`, `tests/unit/exam-taking/rules.test.ts`, `tests/unit/i18n/messages.test.ts`
  - Tests: every quoted text of the requirements exists; a removed and returned question keeps its place, a new one is last; same seed same order; 1,000 and 1,001 characters; request 120 and 121, then the next minute
  - _Requirements: 4.6, 4.7, 5.8, 18.6, 18.9_

- [x] 3. Connect the operations of spec 6
  - The two real queries in `exam-attempts.ts` in place of `started.ts` (`setStarted` and `setAnswered` go, their tests use real attempts); `moveDeadlines` after `updateExam` and `changeMakeup`; `endWithdrawn` in `withdrawMakeup`; `hasAcademicRecords` in `lib/academics/later-specs.ts` (it gets a membership, so join through `enrollments`).
  - Design: §4.4, §8, §18. Prototype: `src/lib/exams/started.ts`. `moveDeadlines` and `endWithdrawn` are in `exam-attempts.ts` since task 6. Missing: the tests of spec 6 were not run again after these calls
  - Files: `src/lib/exams/started.ts` (deleted), `access.ts`, `intro.ts`, `operations.ts`, `makeups.ts`, `src/lib/academics/later-specs.ts`, `src/lib/db/queries/exam-attempts.ts`, `tests/integration/exam-taking/hooks.test.ts`, the tests of spec 6 that used `setStarted`, `tests/unit/exams/writes.test.ts`
  - Tests: longer, shorter, past the end; an ended attempt never runs again; withdrawal ends only a running one; W16; every correction after the start sets `corrected_at` (GR §19); then **all** exam tests of spec 6 once (design §18, step 1)
  - _Requirements: 3.7, 3.8, 8.6, 9.5, 10.7_

### Phase 2: Own exams

**Model:** Opus. **Needs:** QE 7.

- [x] 4. Add the one definition of "own exam", the states and the open exams
  - `ownExam`, `ownExamPage`, `examSize`, `openExams` (with `name`, for spec 10); `isVisibleTo` accepts a column.
  - Design: §3. Prototype: `src/lib/db/queries/own-exams.ts`, `tests/taking/lifecycle.test.ts` (first block). Missing: pages of 20; a running attempt beside a makeup exam
  - Files: `src/lib/db/queries/own-exams.ts`, `exam-release.ts`, `tests/integration/exam-taking/own-exams.test.ts`
  - Tests: the three cases of 1.2 and each day at its edge; "added by mistake"; the six states in their order; the three groups; `openExams` before and after the release, after submitting, with a demo and a makeup exam
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 8.8, 10.8, 11.6_

### Phase 3: Attempts on the server

**Model:** Opus. **Needs:** QE 5, 8. `hasOwnOrigin` and `src/lib/http/save-route.ts` from LA 10 (or QE 17).

- [x] 5. Start an attempt, with the questions before the exam
  - `startAttempt`.
  - Design: §4.2, §5, §4.1. Prototype: `startAttempt` in `src/lib/exams/attempts.ts`, `tests/taking/lifecycle.test.ts`. Missing: queries in the query file. Leave out: `loginAt` in the input
  - Files: `src/lib/exams/attempts.ts`, `src/lib/db/queries/exam-attempts.ts`, `tests/integration/exam-taking/start.test.ts`
  - Tests: each refusal and text of 2.5; deadline at both kinds of end (10.9 no. 9); twice; a makeup start ends the running first attempt; intro answers missing or changed; rollback when the audit entry fails
  - _Requirements: 2.1, 2.5, 2.7, 2.8, 2.9, 3.1, 9.1, 9.2, 9.3, 9.7, 16.1, 16.2, 18.3, 18.5, 18.6, 18.7_

- [x] 6. Open the page, save and submit
  - `openAttempt`, `saveAnswers`. They never read the correct answers.
  - Design: §4.1, §4.3. Prototype: the rest of `attempts.ts`, `lifecycle.test.ts`. Missing: queries in the query file. Leave out: `loginAt` and the `if` in `openAttempt` that wrote the entry of P1
  - Files: `src/lib/exams/attempts.ts`, `src/lib/db/queries/exam-attempts.ts`, `tests/integration/exam-taking/save.test.ts`
  - Tests: the millisecond before and at the deadline; older and newer choice in both orders; foreign question saves nothing, removed one is skipped; other page; submit twice and save after it; cancelled and restored; mistake; correction, removal, return and addition change the content mark, a new correct answer does not
  - _Requirements: 3.2, 3.4, 3.5, 3.6, 4.1, 4.5, 5.2, 5.4, 5.5, 5.6, 6.5, 6.6, 6.7, 7.3, 7.5, 7.8, 8.1, 8.2, 8.3, 8.4, 8.5, 8.7, 8.9, 8.10, 16.1, 16.3_

- [x] 7. Add the three routes and the limit, and extend the permission scan
  - §4.1. The body is read before `arrivedAt` (D3). The scan accepts exactly the route form with `attemptRoute()`, and the helper itself has its own test (C3).
  - Design: §4.1, §1, §11. Prototype: `src/app/api/**`, `src/lib/exams/attempt-route.ts`. Missing: the scan; no test over HTTP. Leave out: `loginAt`, `currentLogin()` in the route
  - Files: `src/app/api/exams/[id]/attempt/route.ts`, `src/app/api/attempts/[id]/page/route.ts`, `.../answers/route.ts`, `src/lib/exams/attempt-route.ts`, `tests/unit/auth/authorization-coverage.test.ts`, `tests/integration/exam-taking/routes.test.ts`, `built-routes.test.ts` (needs `npm run build`)
  - Tests: foreign origin; bad or too large body; admin, teacher, visitor, deactivated; another student's attempt, unknown and non-UUID ID answer the same; a body that arrives after the deadline is late; request 121; on the built site `no-store`
  - _Requirements: 3.2, 5.8, 13.3, 13.5, 14.1, 14.2, 14.3, 14.5, 14.6, 16.5_

- [x] 8. Test requests at the same time
  - The table of §5, also with the real operations of admin.
  - Design: §5. Prototype: `tests/taking/risky.test.ts` (first block). Missing: restore, withdrawal, a changed end beside saves
  - Files: `tests/integration/exam-taking/parallel.test.ts`
  - Tests: 20 starts give one attempt and one entry; saves, two pages, submit and deadline in random order, then no confirmed choice is lost and none arrives after the end; start beside correction, cancelling and new dates; no deadlock
  - _Requirements: 2.7, 2.9, 9.1, 16.6_

### Phase 4: Results

**Model:** Opus. **Needs:** QE 7, 8. `taughtOffering` from AS 44 or QE 5.

- [x] 9. Calculate the result of a student
  - `examResults`, `examResultsOf` (GR §19), `studentResult`.
  - Design: §8, §16. Prototype: `src/lib/db/queries/exam-results.ts` (first part), `tests/taking/lifecycle.test.ts`, `risky.test.ts` (makeup). Missing: nothing known
  - Files: `src/lib/db/queries/exam-results.ts`, `tests/integration/exam-taking/results.test.ts`
  - Tests: the nine examples of 10.9, exact text; changed points; `visible` false before the release and with a makeup exam that has not ended, then `studentResult` is null
  - _Requirements: 9.4, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.9, 11.1, 11.3, 11.4, 11.5_

- [x] 10. Add the queries of admin and teachers
  - `attemptList`, `staffAttempt`, `introAnswerList`, and **new**: all attempts of one student (12.5; the design has no query for the page by student).
  - Design: §8, §11. Prototype: the rest of `exam-results.ts`, `tests/taking/staff.test.ts`. Missing: the attempts of one student
  - Files: `src/lib/db/queries/exam-results.ts`, `tests/integration/exam-taking/staff.test.ts`
  - Tests: five states and totals; search with `%`; teacher: ended assignment, ended enrollment, not-counting attempt, running attempt without questions, no phone or ID number in the answer; admin sees removed questions
  - _Requirements: 9.6, 12.1, 12.2, 12.3, 12.4, 12.5, 12.8, 14.4, 18.8_

### Phase 5: Secrecy

**Model:** Opus. **Needs:** QE 9.

- [x] 11. Extend the secrecy test
  - The changes of §6: `exam-results.ts` may read `answer_keys`, and of the student side only `/exams/[id]/page.tsx` imports it, directly. The second change: turn round the order of questions and options. Add every response of this spec. Add rules: no student-side file imports the two index files (C2); `end_kind` only in the files that show how an attempt ended (§18). Later tasks add their pages here.
  - Design: §6, §18. Prototype: `tests/taking/risky.test.ts` (secrecy), `tests/exams/secrecy.test.ts`. Missing: pages that do not exist yet
  - Files: `tests/unit/answer-secrecy.test.ts`, `tests/integration/exams/secrecy.test.ts`, `tests/integration/exam-taking/secrecy.test.ts`
  - Tests: as above, with two leaks built in on purpose (result for staff, questions without shuffling); before the start only number and points; no question text in the audit log or in the log of a forced error
  - _Requirements: 7.8, 13.1, 13.2, 13.3, 13.4, 13.6, 13.7_

### Phase 6: Login that returns to the exam

**Model:** Opus. **Needs:** nothing. It can start now.

- [x] 12. Return to the exam after the login
  - `exam-link.ts`, `requireAuth(examId)`, `redirectLoggedIn(examId)`, the hidden field, `loginUser`, `currentLogin()` with only the end of the session (for 2.10). Extend the scan for the two pages (C3).
  - Design: §9, §18. Prototype: `src/lib/auth/`, `src/app/actions/auth.ts`, `src/app/login/page.tsx`, `LoginForm.tsx`. Missing: the scan; tests. `actions/auth.ts` is also changed by spec 6: merge `master` first
  - Files: `src/lib/auth/exam-link.ts`, `permissions.ts`, `session.ts`, `index.ts`, `src/lib/db/queries/sessions.ts`, `src/app/actions/auth.ts`, `src/app/login/page.tsx`, `src/components/auth/LoginForm.tsx`, `tests/unit/auth/exam-link.test.ts`, `authorization-coverage.test.ts`, `tests/integration/exam-taking/login-return.test.ts`
  - Tests: a URL of another site, a path, two values, a non-UUID give the dashboard; kept after a wrong try and an expired session
  - _Requirements: 17.1, 17.4, 17.5, 17.6_

### Phase 7: Exam page and lists

**Model:** Sonnet. **Needs:** QE 41. **All pages of phases 7 to 10:** 360 px without sideways scrolling, targets of 44 px, question texts through `QuestionText`, checked in a real browser.

- [x] 13. Build the exam page and the start
  - `/exams/[id]` with data, state, `MakeupRequest`, the questions before the exam and the confirmation. Admin and teachers go to their own page. C1 if QE 23 did not do it.
  - From task 17: show `EndedHere` there when `lastId` is set and nothing runs, with `by={lastEndKind ?? 'TIME'}`, `at={lastEndsAt}` and `onlyLost={state !== 'ENDED'}` (C4). A row in `PAGES` of `tests/e2e/pages.ts`: `Ids.exam` has a running attempt.
  - Design: §10, §9. Prototype: `src/app/exams/[id]/page.tsx`, `StartExam.tsx`, `Dialog.tsx`. Missing: `MakeupRequest`, "لا يُحتسب"/makeup labels check, `QuestionText`, component tests
  - Files: `src/app/exams/[id]/page.tsx`, `src/components/exam-taking/StartExam.tsx`, `Dialog.tsx`, (C1: `lib/exams/request-makeup.ts`, `log.ts`, `app/actions/makeup-request.ts`, `MakeupRequest.tsx`), `tests/unit/components/start-exam.test.tsx`, `tests/integration/exam-taking/exam-page.test.ts`, `tests/unit/answer-secrecy.test.ts`
  - Tests: both texts of time and session; button appears at the start time; required answer marked, entries kept; no create before the confirmation; the page response holds no exam question; not own, unknown, draft answer the same
  - _Requirements: 1.5, 1.7, 2.2, 2.3, 2.4, 2.6, 2.10, 17.3, 17.7, 17.8, 17.9, 18.1, 18.2, 18.3, 18.4_

- [x] 14. Build "امتحاناتي" and the running exam on the dashboard
  - The list with three groups, and on both pages "لديك امتحان جارٍ" with the remaining time and "متابعة الامتحان". Link from dashboard and navigation.
  - Design: §10, §3. Prototype: only `src/app/student/dashboard/page.tsx`. Missing: the whole list page; the remaining time of 1.6 on the dashboard
  - Files: `src/app/student/exams/page.tsx`, `src/app/student/dashboard/page.tsx`, `src/components/exam-taking/RunningExam.tsx`, `src/components/layout/Navigation.tsx`, `tests/integration/exam-taking/list-pages.test.ts`, `tests/unit/layout/navigation.test.tsx`
  - Tests: three groups and order, page 2, "لا توجد امتحانات"; running exam at the top of both
  - _Requirements: 1.1, 1.6, 1.8, 6.9, 14.5_

### Phase 8: Exam screen

**Model:** Opus for 15 to 17, Sonnet for 18. **Needs:** QE 6, LA 12 (`useLeaveGuard`).

- [x] 15. Build the shared question pager and submit dialog
  - `usePager`, `QuestionPager`, `SubmitDialog`. They know nothing about saving, time or attempts; spec 10 uses them.
  - Design: §10. Prototype: `QuestionPager.tsx`, `SubmitDialog.tsx`. Missing: `QuestionText`; never tried without points; component tests
  - Files: `src/components/exam-taking/QuestionPager.tsx`, `SubmitDialog.tsx`, `tests/unit/components/question-pager.test.tsx`
  - Tests: with and without points; opens the first unanswered; "كل الأسئلة"; focus moves to the opened question and not on another change; removed current question; missing number and link
  - _Requirements: 4.2, 4.4, 4.5, 4.8, 7.1, 7.2, 15.2, 15.5, 15.7_

- [x] 16. Build `attempt-client.ts`
  - The class of §4.5, with C4 (`open()`) and C5.
  - Design: §4.5. Prototype: `attempt-client.ts`. Missing: C4, C5, any unit test
  - Files: `src/components/exam-taking/attempt-client.ts`, `tests/unit/exam-taking/attempt-client.test.ts` (fake `fetch`, timers and storage)
  - Tests: saves within 1 s, one request at a time; 10 s without answer; retry and `online`; storage holds only IDs and numbers and may throw; `auth.busy` on open and on save; redirect to login keeps choices; time 0; ended with kept choices asks for the lost number first; deadline not moved by a slow answer
  - _Requirements: 3.3, 5.1, 5.3, 6.1, 6.2, 6.3, 6.4, 6.10, 7.4, 7.6, 7.7_

- [x] 17. Build the exam screen
  - `ExamScreen`, the page `/exams/[id]/attempt`, `EndedHere` for the exam page (task 13 builds that page and places it there), also when the state is not "تم إرسال الإجابات" (C4; there it shows only the number of lost answers).
  - Design: §10, §6, §4.5. Prototype: `ExamScreen.tsx`, `EndedHere.tsx`, `attempt/page.tsx`, the use of `use-leave-guard.ts`. Missing: `QuestionText`; C4; component tests
  - Files: `src/components/exam-taking/ExamScreen.tsx`, `EndedHere.tsx`, `src/app/exams/[id]/attempt/page.tsx`, `src/app/exams/[id]/page.tsx`, `tests/unit/components/exam-screen.test.tsx`, `tests/unit/answer-secrecy.test.ts`
  - Tests: each phase and its text; corrected, removed, added, new time; spoken only at 10, 5, 1 minutes and on lost or returned connection; `pagehide` empties the page; lost number on a released demo exam
  - _Requirements: 4.3, 4.9, 6.7, 6.8, 7.3, 7.4, 7.6, 7.7, 8.2, 8.3, 8.4, 8.6, 8.7, 9.5, 13.5, 15.3, 15.4, 15.6_

- [x] 18. Test the exam screen in the browser
  - From `live/browser.mjs`, only the risky parts, at 360 × 640.
  - Design: §14. Prototype: `live/browser.mjs`, `live/seed.ts`, `measurements.txt`. Missing (§14 "Not proved"): Safari and Firefox; the back button (also read `pageshow.persisted`, so we know if the page was really kept); an open page after a new version (build, open an exam, build a changed version, restart, then choose and submit)
  - Files: `tests/e2e/exam-taking.spec.ts`, `tests/e2e/db.ts`
  - Tests: offline, close the tab, continue; two tabs; submit without connection; end without connection; 200% text; first of 50 questions within 5 s at 1.6 Mbps; one run of the exam in WebKit and Firefox (say so if they are not installed)
  - _Requirements: 4.3, 4.10, 5.1, 6.3, 6.5, 6.7, 15.1, 15.2, 15.6_

### Phase 9: Result view

**Model:** Opus. **Needs:** QE 6.

- [x] 19. Show the results to the student
  - `ResultView` and the shared `ResultItem` (points optional, `children` below; spec 10 uses it).
  - Design: §10, §8. Prototype: `ResultView.tsx`. Missing: never seen in a browser, also not without points; `QuestionText`
  - Files: `src/components/exam-taking/ResultView.tsx`, `src/app/exams/[id]/page.tsx`, `tests/unit/components/result-view.test.tsx`, `tests/integration/exam-taking/exam-page.test.ts`
  - Tests: right, wrong, empty, no attempt, without points; "نقاطك: 3.5 من 5.5"; words and not only color; nothing with an open makeup exam; no difficulty, no other attempt or student
  - _Requirements: 4.6, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 15.7_

### Phase 10: Staff pages

**Model:** Sonnet. **Needs:** QE 35, 40; AS 26. None of these pages is in the prototype. Queries of task 10.

- [x] 20. Add "محاولات الطلاب" to the exam pages
  - Design: §10, §11. Prototype: none
  - Files: `src/components/exams/AttemptList.tsx`, `src/app/admin/exams/[id]/page.tsx`, `src/app/teacher/exams/[id]/page.tsx`, `tests/integration/exam-taking/staff-pages.test.ts`
  - Tests: totals, search, both filters, page 2, empty text; a teacher after the assignment ended
  - _Requirements: 12.1, 12.2, 12.4, 12.7, 14.4_

- [x] 21. Build the attempt pages of one student, and the links to them
  - Admin: all attempts, "محتسبة", answers before the exam. Teacher: only the counting one. Links from the list, the makeup requests and the academic record.
  - Design: §10, §11. Prototype: none
  - Files: `src/app/admin/exams/[id]/students/[studentId]/page.tsx`, `src/app/teacher/exams/[id]/students/[studentId]/page.tsx`, `src/components/exams/AttemptView.tsx`, `src/app/admin/makeup-requests/page.tsx`, the academic record page of AS 26, `tests/integration/exam-taking/staff-pages.test.ts`
  - Tests: before the release the note; running without questions; removed questions only for admin; other teacher, student, unknown ID; no button that changes anything
  - _Requirements: 9.6, 12.3, 12.4, 12.5, 12.6, 12.8, 14.4_

- [x] 22. Build the list of the answers before the exam
  - Design: §10, §8. Prototype: none. The query gives box numbers: show their texts
  - Files: `src/app/admin/exams/[id]/intro-answers/page.tsx`, `src/components/exams/IntroAnswers.tsx`, `src/app/admin/exams/[id]/page.tsx`, `tests/integration/exam-taking/staff-pages.test.ts`
  - Tests: by question, class filter, page 2; plain text with HTML in it; teacher and student refused
  - _Requirements: 18.8, 18.9_

- [x] 23. Build the exam link
  - "مشاركة في واتساب" and "نسخ الرابط" while the exam runs. The message is short, so only the `wa.me` link of RP 3.6 is needed, with RP 3.9 to 3.11. If spec 9 built share functions, use them.
  - Design: §9. Prototype: none
  - Files: `src/components/exams/ExamLink.tsx`, both exam pages of staff, `tests/unit/components/exam-link.test.tsx`
  - Tests: the three lines exactly; copy and its failure; not before the start, after the end, on a draft or cancelled exam; the address has only the ID
  - _Requirements: 17.1, 17.2_

### Phase 11: Review, seed, speed, browser

- [x] 24. Security review (**a new agent** that wrote none of this; Opus)
  - Use `permission-review`, on a local server, with real requests. Try: (1) to see a question before the start; (2) a correct answer, points or "right or wrong" before the release, also by comparing responses, through the makeup request, the preview and practice; (3) another student's attempt, result or intro answers; a teacher of another offering; (4) to start, save or submit after the deadline, also with a slow body, an old page or a changed clock; (5) to change anything after the submission; (6) two devices and two tabs at once; (7) an open redirect after the login; (8) the limits and very large input; (9) question texts or chosen options in logs, caches and the back button. Every problem gets a failing test, then a fix.
  - Design: §6, §7, §11. Prototype: none
  - Files: fixes, `tests/integration/exam-taking/permission-matrix.test.ts`, `secrecy.test.ts`
  - Tests: the table of §11 for every page and route; one test for each problem found
  - _Requirements: 13.1, 13.2, 13.5, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 17.5_

- [x] 25. Extend the development seed
  - With the real operations and a clock in the past, no trigger switched off.
  - Design: §14. Prototype: `live/seed.ts` as a pattern only
  - Files: `scripts/dev-seed/attempts.ts`, `scripts/dev-seed/exams.ts`, `tests/integration/seed-dev-data.test.ts`
  - Tests: the six cases of 16.7; twice does not duplicate; refuses production
  - _Requirements: 16.7_

- [x] 26. Measure the speed with 500 students (Opus)
  - Keep the script outside the prototype: it runs again on the hosting before the first real exam (§14). Production build, own database.
  - Design: §14, §18. Prototype: `live/speed.mjs`, `seed.ts`, `run.sh`. Missing (§14 "Not proved"): a correction of admin while the 500 requests run; more than two rounds of saves; a network (note in the report that the hosting is not measured)
  - Files: `scripts/measure-exam.ts`, `scripts/measure-exam-site.ts` (the server and the requests), `scripts/measure-exam-data.ts` (refuses every database whose name does not start with `alakademia_test_`), `design.md` (§14 numbers), `docs/deployment.md` ("The speed of an exam"), `tests/unit/seed/measure-exam.test.ts`
  - Measured on one computer. The owner runs it again on the hosting
  - Tests: starts 95% under 3 s and all under 10 s; saves every 10 s for 3 minutes, 95% under 1 s, none failed; a correction in between reaches the pages
  - _Requirements: 2.11, 5.7_

- [x] 27. Test the whole way in the browser
  - Link without session, login, start, submit, release, result; staff pages; accessibility and permissions.
  - Design: §14, §11. Prototype: `live/browser.mjs` (first and last parts)
  - Files: `tests/e2e/exam-taking.spec.ts`, `permissions.spec.ts`, `accessibility.spec.ts`, `tests/e2e/db.ts`
  - Tests: the same response for a real and an unknown ID; another teacher and another student; keyboard only from the list to the result; 360 px on every new page
  - _Requirements: 1.4, 13.5, 15.1, 15.2, 17.4, 17.9_

### Phase 12: Final

- [ ] 28. Collect the new texts, then 👤 **YOU** read them
  - An agent (Sonnet) lists every Arabic text of this spec that is not quoted in the requirements (`examTakingNew` and any added while building) with the place where it shows. The owner reads and corrects them.
  - Design: §12. Prototype: the block "NEW TEXTS" of `exam-taking.ts`
  - Files: `src/lib/i18n/messages/ar.ts`, its tests
  - Tests: the message test
  - _Requirements: 15.3_

- [ ] 29. 👤 **YOU** test on two real phones
  - **One session for all phone tests:** `docs/phone-test.md`, steps 28 and 45–56. It covers this task.
  - **Before (Sonnet):** run the site for phones (`PHONE_HOST`), add made-up demo exams of 30 minutes and of 3 minutes, and two student accounts, one for each phone. Give the owner the steps below. Do all of them on the **iPhone (Safari)** and on the **Android phone (Chrome)**.
  - **Lost connection**
    1. Start the long exam. Answer question 1. Wait for "تم الحفظ".
    2. Turn on airplane mode. Answer questions 2 and 3. You see "انقطع الاتصال" with the number 2.
    3. Close the browser completely.
    4. Turn off airplane mode. Open the site and tap "متابعة الامتحان". Questions 1 to 3 are answered and you see "تم الحفظ".
  - **Locked phone**
    1. In the same exam, note the remaining time. Lock the phone for 5 minutes.
    2. Unlock. The time is about 5 minutes less. Answer a question: "تم الحفظ".
  - **Back button**
    1. Turn on airplane mode, answer a question, then go back (button or swipe). If the phone asks, stay.
    2. Turn off airplane mode. Open the exam again. The answer is there.
    3. Submit. Go back. You see no question.
  - **Time running out** (the 3-minute exam)
    1. Start it and answer question 1.
    2. After 2 minutes turn on airplane mode and answer question 2.
    3. Wait. You see "انتهى وقت الامتحان".
    4. Turn off airplane mode. You see that 1 answer did not arrive.
  - **Also**
    1. During an exam set the phone clock 1 hour ahead. The remaining time does not change. Set it back.
    2. Turn on VoiceOver or TalkBack. Listen to one question, choose an option, submit.
    3. Send an exam link to yourself in WhatsApp, tap it without a login, log in. The exam page opens.
  - Design: §14 ("Not proved": real phones, sleep, changed clock, screen reader). Prototype: none
  - Files: fixes only
  - Tests: one test for each problem found
  - _Requirements: 3.3, 4.9, 6.2, 6.3, 7.6, 7.7, 13.5, 15.3, 17.4_

- [x] 30. Check all 149 criteria, with the one full run (Opus)
  - For each criterion: where it is built and which test or step proves it. Then `npm run check` and `npm run test:e2e`, once. Say plainly what is not proved, also the speed on the real hosting.
  - Design: §15 coverage in design.md, §14, §17
  - Files: `.kiro/specs/exam-taking/tasks.md`, `design.md`, fixes
  - Tests: the full run
  - _Requirements: all of 1 to 18_

- [x] 31. Delete the prototype
  - Only after task 30, when `scripts/measure-exam.ts` works without it.
  - Design: §18
  - Files: `.kiro/specs/exam-taking/prototype/` (deleted), `design.md` (no links to it); `docs/progress.md` by the project manager
  - Tests: nothing imports it; the type check
  - _Requirements: none_

## Later work (2026-12-28)

Work after the plan above, by branches that the project manager reviewed and merged. Each line names the criteria or the design section that describe it. No numbers, so a later task keeps its own. `lane/mut-access` and `lane/mut-grades` added only tests.

- [x] `lane/fix-exams`: the student reads when the result comes at the earliest; an attempt that the time ended does not say "تم إرسال الإجابات"; admin sees "حساب غير نشط" beside a student. _Requirements: 1.4, 7.3, 7.6, 7.9, 12.5_
- [x] `lane/time-edges`: an exam that ends at 00:00 ended on the day before, so nobody gets a 0 for it on the new day. _Requirements: the note at 1.2; design §3_
- [x] `lane/small-ux`: the exam screen shows the result date that comes with the end of the attempt (`resultFrom` in the answer of the end). _Requirements: 7.9; design §4.1, §10_
- [x] `lane/failures`: a clock of the server that was set back no longer stops a submission. _Design: §2.3_
- [x] `lane/a11y`: the clock can be heard in words, and the question before submitting says how many answers are missing. _Requirements: 7.2, 15.3, 15.4; design §10_
- [x] `lane/desktop-look`: on a computer the options of a question stand in two columns. _`foundation-auth` design, "Shared UI Parts"_
- [x] `lane/slow-net`: a whole exam on a slow phone with lost requests (`tests/e2e/slow-connection.spec.ts`); no change of the rules. _Requirements: 5 and 6_
- [x] `lane/arabic-words`: the words that the owner chose, `docs/arabic-wording-questions.md`, questions 1, 4, 12, 14, 22. _Requirements: 4.4, 8.3_
