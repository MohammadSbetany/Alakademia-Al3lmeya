# Implementation Plan

## Overview

This plan builds `question-bank-exams` (spec 6) from [requirements.md](requirements.md) and [design.md](design.md) in small ordered tasks. Each task ends with a working project that can be committed. "§6" is a section of the design, "AS 21" is task 21 of `academic-structure/tasks.md`, "LA" is `lectures-attendance`, "BL" is `books-library`.

**Already built on `master`:** AS 1 to 14, so `createClass` and `addClassSubject` exist. AS 15 and 16 are built on the branch `lane/seeds`, not merged (2026-12-27).

**What can start now:** phases 1 to 10 need no unfinished task of another spec. Phases 11 to 14 need AS 15 and 16 on `master`.

| Phase | Tasks | Model | Needs from other specs | Needs these phases |
|---|---|---|---|---|
| 1. Database and shared base | 1-5 | Opus | nothing | - |
| 2. Question text and font | 6 | Sonnet | nothing | - |
| 3. Release, student view, secrecy | 7-9 | Opus | nothing | 1 |
| 4. Midterm and final with each offering | 10 | Opus | nothing | 1 |
| 5. Question bank on the server | 11-12 | Opus | nothing | 1, 3 |
| 6. Word files | 13-15 | Opus | nothing (task 15 needs files from the owner) | 1 |
| 7. Import on the server | 16-17 | Opus | nothing (shared parts of BL and LA) | 5, 6 |
| 8. Exam operations | 18-21 | Opus | nothing | 1, 3, 4, 5 |
| 9. Makeup exams and questions before the exam | 22-24 | Opus | nothing | 8 |
| 10. Page queries and parallel tests | 25-27 | Opus | nothing | 5, 7, 8, 9 |
| 11. Bank pages | 28-31 | Sonnet | AS 15, 16 | 2, 10 |
| 12. Import pages | 32-33 | Sonnet | AS 15, 16 | 7, 11, task 15 |
| 13. Exam pages | 34-39 | Sonnet | AS 15, 16 | 10, 11 |
| 14. Makeup and intro pages | 40-42 | Sonnet | AS 15 | 13 |
| 15. Offering pages and navigation | 43 | Sonnet | AS 19, 48 | 13 |
| 16. Security test | 44 | Opus, new | nothing more | 1 to 15 |
| 17. Seed and browser tests | 45-47 | Sonnet | AS 52 | 16 |
| 18. Final check | 48-51 | Sonnet, 👤, Opus | BL 44 (or build here) | all |

**How each task runs**

1. Do one task, run its tests, show the real output, tick it off here. A subagent does one phase, one task after the other. Rules: `docs/agent-rules.md`.
2. A task is done only when `npm run check` passes. From phase 17 on, the end-to-end tests must pass too.
3. One local commit per finished task, named "Spec 6, task N: …". Nothing is pushed.
4. If the design or a requirement is wrong, correct it first and say so. Never weaken a test. Adding new tables, columns, rows or audit entries to an exact list in an old test is not weakening.
5. All Arabic texts are in `src/lib/i18n/messages/ar.ts`. A text that is not in the requirements goes into `examsNew` and is listed for the owner.
6. Never put real questions of the academy into Git, tests, seeds, logs, screenshots or a documentation search.

**The prototype** was deleted with task 51; Git keeps it. "Prototype:" in a task below names the files that the task started from, and "Missing:" what they did not have.

**Changes to the design that the tasks include** (correct design.md in the task that is named):

| # | Change | Task |
|---|---|---|
| F1 | `lockBank` and `mayUseBank` live in `lib/question-bank`, not in `lib/exams`, so `lib/question-bank` never imports `lib/exams` (§1) | 5 |
| F2 | `createOfficialExams` lives in `lib/academics`, so `lib/academics` never imports `lib/exams` (§1 against §8.4) | 10 |
| F3 | A restore that gives a draft empties `released_at`, like P1. Otherwise a released exam that was cancelled and restored shows the answers as soon as it is published again | 19 |
| F4 | `refreshQuestion` takes `confirmed`, so admin can confirm W35. A teacher after the first start gets the text of 1.3 | 21 |
| F5 | An exam takes an existing bank version only when the option keys are the same too (10.6) | 21 |
| F6 | An edit before the first start is refused with "changed" when the bank version is newer than the page showed (4.8) | 21 |
| F7 | When every selected question entered the bank meanwhile, the import answers "0 imported, n skipped", not `staleData` (6.9) | 16 |
| F8 | Logout also deletes the cookie of the bank search (12.8) | 12 |

**Tests:** integration tests run on a real PostgreSQL database whose name starts with `alakademia_test`, with their own `clock`. "Standard tests" of an operation: success; each error; each warning without a confirmation (nothing saved), with the right one and with an old one; exact audit entries; nothing saved when the audit entry fails; wrong roles and unknown IDs refused through the action; the same request twice.

**Skills:** `supabase-postgres-best-practices` for tasks 1, 7, 8, 12 and 25; `permission-review` for queries, actions and the route; `ui-ux-pro-max` before and `arabic-rtl-review` after each page or component.

**Marks:** 👤 **YOU** is a step for the project owner.

## Tasks

### Phase 1: Database and shared base

**Model:** Opus. **Needs from other specs:** nothing.

- [x] 1. Add the tables, constraints, triggers and the backfill
  - The schema of §2.1 with the new relation fields on `User`, `Subject` and `Offering`, and the raw SQL of §2.2 as a second migration, with step 7 (midterm and final for existing offerings, with audit entries). Name both folders after the newest migration on `master`, not with the dates of the prototype. Never touch `alakademia_dev`.
  - Design: §2. Prototype: `prisma/fragment.prisma`, `prisma/migrations/`, `tests/exams/database.test.ts`. Missing: the exact lists of the old schema test; the scan for writes to the new tables
  - Files: `prisma/schema.prisma`, two new folders in `prisma/migrations/`, `tests/integration/schema.test.ts`, `tests/integration/exams/constraints.test.ts`, `tests/integration/exams/backfill.test.ts`, `tests/unit/exams/writes.test.ts`
  - Tests: the exact catalog; every check of §2.2; one midterm and one final per offering; names unique among exams that are not cancelled; DELETE and TRUNCATE refused on 8 tables, UPDATE on 3; the content of an intro row cannot change; backfill on a database with offerings from before; `prisma migrate diff` finds no difference; a write to the 10 tables outside `src/lib/db/queries/` makes the scan fail
  - _Requirements: 2.1, 3.1, 4.7, 7.1, 7.6, 7.7, 8.11, 10.11, 11.1_

- [x] 2. Add the texts, warning codes and audit actions
  - The groups of §13 into `ar.ts` (`warning.W27` to `W36` and `adminOnly` join the group `warning`). W27 to W36 into `WarningParams` and `warningText()`. The actions of 15.1 and `exam_intro_changed` into `AuditAction`. Also add to `examsNew` the texts that §13 does not have: form labels (name, percentage, start, end, duration, difficulty, options أ to د), "بدأ طلاب هذا الامتحان", the buttons up, down, remove, give, change, accept, reject, the note about shuffling in the preview, the columns of the import list, and the titles and questions of the confirmations.
  - Design: §13, §14, §8.7. Prototype: `src/lib/i18n/messages/exams.ts`, `src/lib/academics/warnings.ts`. Missing: the texts above
  - Files: `src/lib/i18n/messages/ar.ts`, `src/lib/i18n/warnings.ts`, `src/lib/academics/warnings.ts`, `src/lib/audit/index.ts`, `tests/unit/i18n/messages.test.ts`, `tests/unit/i18n/warnings.test.ts`
  - Tests: every quoted Arabic text of the requirements exists exactly; each warning has no `{…}` left; only W27 and W32 have a date
  - _Requirements: 1.2, 2.8, 7.4, 15.1, 16.9_

- [x] 3. Add the text rules of a question
  - `text.ts` and `content.ts` of §3 and §5: cleaning, keys for duplicates and search, checks of 3.3, option keys.
  - Design: §3.1, §3.2, §5. Prototype: `src/lib/question-bank/text.ts`, `content.ts`. Missing: unit tests
  - Files: `src/lib/question-bank/text.ts`, `content.ts`, `index.ts`, `tests/unit/question-bank/text.test.ts`, `content.test.ts`
  - Tests: texts come back character by character (shadda and fatha in both orders, Quran marks, tabs, lines, `<script>`); U+0000 and half a surrogate refused; each error of 3.3 and one step beside each limit; tashkeel makes options different; exact and similar keys; search text ignores what 2.5 lists; `keepKeys` for moved, new and swapped texts
  - _Requirements: 2.5, 3.3, 3.4, 3.5, 3.7, 3.8, 10.6_

- [x] 4. Add the exam rules and Hebron moments
  - `rules.ts` of §8 and `hebronMoment()` of §19 beside `hebronNow()`.
  - Design: §8.4, §11.5, §19. Prototype: `src/lib/exams/rules.ts`, `src/lib/academics/calendar.ts`, `tests/exams/clock.test.ts`. Missing: unit tests of the rules
  - Files: `src/lib/exams/rules.ts`, `src/lib/exams/index.ts`, `src/lib/academics/calendar.ts`, `tests/unit/exams/rules.test.ts`, `tests/unit/academics/calendar.test.ts`
  - Tests: every state of 9.9 and missing part; each row of 9.3 in order, limits 1 and 600; percentage and points (0, 100, 2 and 3 decimals); merging of settings; days outside a semester; W32 edge; every day of 5 years and every minute around both clock changes
  - _Requirements: 7.2, 8.7, 9.1, 9.3, 9.6, 9.9_

- [x] 5. Extend the change base, add the access functions and the locks
  - `Change` gets `clock` and `role`; the warnings of `Outcome` get `adminOnly`; `runAction` accepts `SaveOutcome` (the third answer of §8.1). `taughtOffering()` and `offeringAccess()`: use them if AS 44 built them, else build only these two here (AS 44 keeps them). `lockBank`, `mayUseBank` in `lib/question-bank/locks.ts` (F1); `lockExam`, `shareExam`, `openExam`, `stopFor`, `contentWarnings` in `lib/exams/access.ts`; `started.ts`. `lockExam` calls `writeDownRelease` (§7.1): start `exam-release.ts` here with this function and `conditions()`; task 7 completes and tests the file.
  - Design: §6, §8.2, §10, §19. Prototype: `src/lib/exams/access.ts`, `started.ts`, `src/lib/academics/change.ts`; for the two access functions `academic-structure/prototype/src/lib/academics/access.ts`. Missing: `runAction` for `SaveOutcome`; queries in `queries/`
  - Files: `src/lib/academics/change.ts`, `server-context.ts`, `access.ts`, `index.ts`, `src/lib/question-bank/locks.ts`, `src/lib/exams/access.ts`, `started.ts`, `src/lib/db/queries/exam-changes.ts`, `exam-release.ts`, `academic-state.ts`, `tests/integration/exams/access.test.ts`, `tests/unit/exams/boundaries.test.ts`
  - Tests: old AS tests pass; open, ended and no assignment; a past semester; enrollment current, finished, left, by mistake, never; a teacher and a wrong ID get the same answer; a cancelled exam; the clock is read after a wait; `lib/question-bank` and `lib/academics` never import `lib/exams`
  - _Requirements: 1.3, 10.3, 10.12, 14.2, 14.4, 14.5_

### Phase 2: Question text and font

**Model:** Sonnet. **Needs from other specs:** nothing.

- [x] 6. Show the text of a question
  - `QuestionText`: the only place that shows a text of a question or option. Add Scheherazade New 4.500 (one `.woff2` and its `OFL.txt`, from the official SIL release) for texts with Quran signs.
  - Design: §3.4, §11.5. Prototype: none
  - Files: `src/components/question-bank/QuestionText.tsx`, `public/fonts/ScheherazadeNew-Regular.woff2`, `public/fonts/OFL-Scheherazade.txt`, `src/app/globals.css`, `tests/unit/components/question-text.test.tsx`
  - Tests: `pre-wrap`, `dir="auto"`, `<b>` is plain text; the second font only with such a sign, then for the whole question; look in a real browser at 360 px for ۝, ﷻ, ﷺ and ﴿ ﴾
  - _Requirements: 3.5, 3.6_

### Phase 3: Release, student view, secrecy

**Model:** Opus. **Needs from other specs:** nothing. These come before any page.

- [x] 7. Add the one definition of "released"
  - All of §7.1: `isReleased`, `isVisibleTo`, `writeDownRelease`, `stateOf`, `examReleases`, `resultsVisible`.
  - Design: §7.1, §18 P1. Prototype: `src/lib/db/queries/exam-release.ts`, `tests/exams/release.test.ts`. Missing: P1 (the test of "back to a draft" must follow the new 12.1); tests that build rows without the operations of phase 8
  - Files: `src/lib/db/queries/exam-release.ts`, `tests/integration/exams/world.ts`, `tests/integration/exams/release.test.ts`
  - Tests: 24 hours to the millisecond; demo at its end; makeup exams and requests; stays released; only the makeup student waits; cancelled and restored; 60 random stories against a simulation; `stateOf` equals `examState`; 2,000 exams
  - _Requirements: 9.9, 12.1, 12.2, 12.3, 12.4_

- [x] 8. Add the queries for students and for practice
  - `studentQuestions()` and `pickForPractice()` of §7.2 (only without hidden questions).
  - Design: §7.2, §9. Prototype: `src/lib/db/queries/exam-view.ts`, `practice-questions.ts` has an older, stricter filter: do not use it. Missing: tests with rows
  - Files: `src/lib/db/queries/exam-view.ts`, `practice-questions.ts`, `tests/integration/exams/practice.test.ts`
  - Tests: no difficulty, correct answer, version, position or bank ID in a student question; practice: no hidden question, no question of another subject, questions of a draft and a published exam are possible, fewer than wanted
  - _Requirements: 12.5, 12.6_

- [x] 9. Add the secrecy test
  - The two tests of §9. Behaviour: ask for a response of a student, change only the answer keys, ask again, compare. Files: only listed files read `answerKey`, `answer_keys` or the items of an import preview, and no import from a student query or page reaches them. **Every later task that adds a student response or a file that reads answers adds it here.**
  - Design: §9. Prototype: `tests/exams/secrecy.test.ts`. Missing: `ImportPreview` items (they hold the correct answers); the lists are for files that do not exist yet
  - Files: `tests/integration/exams/secrecy.test.ts`, `tests/unit/answer-secrecy.test.ts`
  - Tests: preview and release check do not change; five mistakes built on purpose are all found
  - _Requirements: 12.5_

### Phase 4: Midterm and final with each offering

**Model:** Opus. **Needs from other specs:** nothing.

- [x] 10. Create the two exams with each new offering
  - `createOfficialExams(c, offeringId)` in `lib/academics` (F2). `createClass` and `addClassSubject` call it for each new offering, in the same transaction. Existing offerings got theirs in task 1.
  - Design: §8.4, §19. Prototype: `createOfficialExams` in `src/lib/exams/operations.ts`. Missing: the new place and the two calls
  - Files: `src/lib/academics/official-exams.ts`, `structure.ts`, `index.ts`, `src/lib/db/queries/exam-changes.ts`, `tests/integration/exams/official-exams.test.ts`, `tests/integration/academics/classes.test.ts`, `class-subjects.test.ts`, `tests/unit/exams/writes.test.ts`
  - Tests: both operations create two drafts with 40% and two entries; a shared offering gets no second pair; a failed entry saves no class and no offering; `insertOfferings` and `offering.create` are nowhere else (scan); old AS tests with exact entries list the new ones
  - _Requirements: 7.1, 15.1, 15.2_

### Phase 5: Question bank on the server

**Model:** Opus. Standard tests. **Needs from other specs:** nothing.

- [x] 11. Add, edit and hide questions
  - `createQuestion`, `editQuestion`, `setHidden`, `writeVersion`, and their actions.
  - Design: §5, §8.3, §11.4, §14. Prototype: `src/lib/question-bank/operations.ts`, the first tests of `tests/exams/questions.test.ts`. Missing: queries in `queries/`; the actions with Zod
  - Files: `src/lib/question-bank/operations.ts`, `index.ts`, `src/lib/db/queries/question-versions.ts`, `src/app/actions/question-bank.ts`, `tests/integration/question-bank/operations.test.ts`, `tests/unit/answer-secrecy.test.ts`
  - Tests: standard; duplicate (also hidden) and similar with `addAnyway`; 30 rounds of equal questions in parallel; two editors; no change, no version; versions and keys never change; teacher hides only own questions; no text in any audit entry; a refused action is in the secrecy test
  - _Requirements: 3.1, 3.3, 3.7, 3.8, 4.1, 4.3, 4.5, 4.7, 4.8, 12.7, 14.1, 14.2, 14.7, 15.1, 15.2, 15.3, 15.5_

- [x] 12. Add the bank queries and the search cookie
  - `bankPage`, `randomQuestions`, the counts per subject, one question with its versions and exams, the banks of a teacher. The search words are in a cookie, not in the URL (§3.3); logout deletes it (F8).
  - Design: §3.3, §9, §12. Prototype: `src/lib/db/queries/question-bank.ts`, `tests/exams/speed.test.ts`; model `src/lib/accounts/search-cookie.ts`. Missing: counts, versions, teacher list, cookie
  - Files: `src/lib/db/queries/question-bank.ts`, `src/lib/question-bank/search-cookie.ts`, `src/app/actions/question-bank.ts`, `src/app/actions/auth.ts`, `tests/integration/question-bank/queries.test.ts`, `speed.test.ts`, `tests/integration/logout.test.ts`
  - Tests: each filter and the search; 20 per page, newest first; teacher rights inside the query; uses with details only as 2.7 says, before and after the release; versions only for admin; 5,000 of 100,000 questions answered within 2 seconds; the cookie is gone after logout
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.9, 4.2, 4.4, 4.6, 8.2, 8.3, 8.4, 12.8, 14.3, 14.5_

### Phase 6: Word files

**Model:** Opus. **Needs from other specs:** nothing.

- [x] 13. Read a .docx file safely
  - Add `yauzl`, `saxes` and `@types/yauzl` (check the versions on npm first, run `npm audit`). Build `readDocx()`.
  - Design: §4.1, §4.2, §1 (D7). Prototype: `src/lib/question-import/read-docx.ts`, `tests/docx/attack.test.ts`, `make-docx.ts`. Missing: nothing known
  - Files: `package.json`, `package-lock.json`, `src/lib/question-import/read-docx.ts`, `tests/unit/question-import/make-docx.ts`, `attack.test.ts`
  - Tests: wrong types whatever the name; password, damaged, 1,500 changed files never throw; ZIP bombs, false sizes, DOCTYPE, too many entries, twin parts; nothing is loaded from a link
  - _Requirements: 6.2, 6.3_

- [x] 14. Make questions from the lines
  - `parseQuestions()`.
  - Design: §4.1. Prototype: `src/lib/question-import/parse-questions.ts`, `tests/docx/parse.test.ts`, `speed.test.ts`. Missing: a check that every row of 5.2 and 5.11 has its test
  - Files: `src/lib/question-import/parse-questions.ts`, `index.ts`, `tests/unit/question-import/parse.test.ts`, `speed.test.ts`
  - Tests: each row of 5.1 to 5.13; a line of 200,000 tatweels; 5,000 questions read and parsed well within 30 seconds
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11, 5.12, 5.13_

- [x] 15. Test Word files as teachers write them
  - Changed on 2026-12-27: the academy has no real files. The owner chose the plain format of 5.1; for rare variants of Word a clear error is enough. Tested instead: the six made-up samples in `samples/` of the main folder (ignored by Git, read by their full path) and made-up variants of Word, Google Docs and WPS. Each fault has a small test.
  - Still never tested: a file saved by Word, Google Docs or WPS itself. The first real import by admin is the test: compare its preview with the file.
  - Verses and hadiths in tests have full tashkeel and are never fill-in questions.
  - Added after the review (2026-12-27): the note `extraLine` of 5.12, for a title above a numbered question and for a line behind an option.
  - Design: §19 (risks), §15
  - Files: `src/lib/question-import/read-docx.ts`, `parse-questions.ts`, `tests/unit/question-import/word-habits.test.ts`
  - Tests: files 1 to 6 give 10, 7, 7, 6, 6 and 8 questions, only file 6 has errors, in 6 questions. `git status` shows nothing from `samples/`
  - _Requirements: 5.1, 5.6, 5.11, 5.13_

### Phase 7: Import on the server

**Model:** Opus. Standard tests. **Needs from other specs:** nothing; it shares parts with BL and LA.

- [x] 16. Preview, import and hide an import
  - `prepareImport`, `importQuestions` (with F7), `hideImport`, `deleteOldPreviews`, their actions and the queries for the preview pages and the import list.
  - Design: §4.3, §4.4, §8.3. Prototype: `src/lib/question-import/operations.ts`, `tests/exams/speed.test.ts`. Missing: queries in `queries/`; actions; the queries for pages; F7
  - Files: `src/lib/question-import/operations.ts`, `index.ts`, `src/lib/db/queries/question-imports.ts`, `src/app/actions/question-import.ts`, `tests/integration/question-import/operations.test.ts`, `speed.test.ts`, `tests/unit/answer-secrecy.test.ts`
  - Tests: standard; errors "in the bank" (also earlier version, hidden) and "in file"; similar not selected; totals and filters; confirmed twice imports once; all or nothing; skipped count; same file again; only the uploading admin opens a preview; a teacher gets nothing; 23 hours; 5,000 questions preview and save within 30 seconds each
  - _Requirements: 5.11, 5.12, 6.4, 6.5, 6.6, 6.7, 6.9, 6.10, 6.11, 6.12, 6.13, 14.1, 15.1_

- [x] 17. Add the upload route
  - `POST /api/subjects/[id]/question-imports` and `experimental.proxyClientMaxBodySize: '11mb'`. Shared parts, **use each if it exists, else build it here**: `hasOwnOrigin` (BL 11, LA 10); `answer` and `forbidden` in `save-route.ts` (LA 10); the scan test that accepts a route starting with `authorizeChange` and a 403 (BL 11, LA 15); the hourly timer (BL 10), which also calls `deleteOldPreviews`. If BL changed its note "Next.js keeps 10 MB", it is 11 MB now.
  - Design: §11.4, §19. Prototype: the route, `src/lib/security/origin.ts`, `src/lib/http/save-route.ts`, `tests/exams/route.test.ts`
  - Files: `src/app/api/subjects/[id]/question-imports/route.ts`, `next.config.ts`, `src/lib/security/origin.ts`, `index.ts`, `src/lib/http/save-route.ts`, `src/instrumentation-node.ts`, `src/instrumentation.ts`, `tests/unit/auth/authorization-coverage.test.ts`, `tests/integration/question-import/route.test.ts`
  - Tests: not admin, visitor, other and no origin, wrong type and ID; endless body stops; on the built site with `proxy.ts`: 10 MB accepted, 10 MB and 1 byte and 30 MB "too large"; the file name is cleaned; the file is stored nowhere; a failing timer only logs
  - _Requirements: 6.1, 6.2, 6.12, 14.1, 14.6_

### Phase 8: Exam operations

**Model:** Opus. Standard tests. **Needs from other specs:** nothing.

- [x] 18. Create exams, save settings, publish and return to draft
  - `createExam`, `updateExam`, `publishExam`, `unpublishExam` (with P1) and their actions. Dates arrive as day and time and become moments with `hebronMoment`.
  - Design: §8.4, §18. Prototype: `src/lib/exams/operations.ts`, `tests/exams/questions.test.ts`. Missing: P1; actions; queries in `queries/`
  - Files: `src/lib/exams/operations.ts`, `input.ts` (dates and shares from the forms), `index.ts`, `src/lib/db/queries/exam-changes.ts`, `src/app/actions/exams.ts`, `tests/integration/exams/settings.test.ts`, `action-checks.ts`
  - Tests: standard; names (also the two type names); percentage; teacher creates only demo and never sets official dates; 9.3; published stays complete; end passed; W27, W29, W30, W28 and W35 for shuffling; start in the future after a start; two people change different and the same settings; released, returned, published: not released
  - _Requirements: 1.1, 1.3, 7.2, 7.3, 7.5, 7.6, 8.12, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 10.7, 12.1, 14.1, 15.1, 15.2, 15.3, 15.5_

- [x] 19. Cancel and restore
  - `cancelExam`, `restoreExam` with F3.
  - Design: §7.1, §8.4. Prototype: the end of `operations.ts`. Missing: F3 and its case in the release test
  - Files: `src/lib/exams/operations.ts`, `src/app/actions/exams.ts`, `design.md`, `tests/integration/exams/cancel.test.ts`, `release.test.ts`
  - Tests: standard; teacher only a demo before the first start; W31; no change on a cancelled exam; restored as draft, or published after a start; name taken meanwhile; released, cancelled, restored as draft, published: not released
  - _Requirements: 10.8, 10.9, 10.10, 12.1, 15.1_

- [x] 20. Add, order, remove and give points to questions
  - `addQuestions`, `copyQuestions`, `removeQuestion`, `moveQuestion`, `setPoints`.
  - Design: §8.5, §6.3. Prototype: the middle of `operations.ts`. Missing: actions; queries in `queries/`
  - Files: `src/lib/exams/questions.ts`, `src/lib/db/queries/exam-questions.ts`, `src/app/actions/exam-questions.ts`, `tests/integration/exams/questions.test.ts`
  - Tests: standard; twice the same question and 201, also in parallel; hidden refused; copy with points, of an exam the user may not open refused; dropped and removed rows, "تراجع"; last question of a published exam; W28 and W35; `exam_corrected` after a start; the bank is unchanged; two people add, remove, move and change points
  - _Requirements: 1.3, 8.2, 8.6, 8.7, 8.8, 8.11, 8.12, 10.1, 10.5, 14.1, 15.1, 15.2_

- [x] 21. New question in an exam, correction and refresh
  - `addNewQuestion`, `correctQuestion`, `refreshQuestion` with F4, F5, F6.
  - Design: §5, §8.5. Prototype: `addNewQuestion`, `correctQuestion`, `refreshQuestion`. Missing: F4, F5, F6; actions
  - Files: `src/lib/exams/corrections.ts`, `src/lib/question-bank/operations.ts`, `src/app/actions/exam-questions.ts`, `design.md`, `tests/integration/exams/corrections.test.ts`, `tests/integration/exams/secrecy.test.ts`
  - Tests: standard; bank and exam or nothing; each row of the table of §5; other exams never change; option keys stay after moves, and after edits away and back; F4 and F6; a teacher after the start; W28, W35; the refused action is in the secrecy test
  - _Requirements: 1.3, 4.3, 8.5, 8.9, 8.10, 10.1, 10.3, 10.4, 10.6, 14.2, 15.1, 15.3_

### Phase 9: Makeup exams and questions before the exam

**Model:** Opus. Standard tests. **Needs from other specs:** nothing (tests insert enrollments as rows).

- [x] 22. Give, change and withdraw makeup exams
  - `giveMakeups`, `changeMakeup`, `withdrawMakeup` and actions (at most 100 students).
  - Design: §8.6, §8.7. Prototype: `src/lib/exams/makeups.ts`. Missing: actions; queries in `queries/`
  - Files: `src/lib/exams/makeups.ts`, `index.ts`, `src/lib/db/queries/makeups.ts`, `src/app/actions/makeups.ts`, `tests/integration/exams/makeups.test.ts`
  - Tests: standard; draft refused; never and by mistake; one still running; several students with refused ones listed; W9, W29, W30, W32 (both semesters, no next year), W33, W34, W36; a waiting or rejected request becomes accepted; exam dates do not move makeup exams; reason and note are in no entry
  - _Requirements: 1.1, 11.1, 11.2, 11.3, 11.4, 11.5, 11.10, 11.12, 11.13, 12.3, 14.1, 15.1, 15.2_

- [x] 23. Request and reject
  - `requestMakeup` (the only operation of a student), `rejectRequest`, and the query of the own request, which filters by the session user and hides drafts and cancelled exams.
  - `requestMakeup` and its action get their own files, which import no file that reads the correct answers (not `operations.ts`, not the index of `lib/exams` or `lib/question-bank`): the exam page of a student uses them (`exam-taking` tasks, C1 and C2).
  - Design: §8.6, §11.3. Prototype: the end of `makeups.ts`. Missing: actions; the student query
  - Files: `src/lib/exams/request-makeup.ts`, `makeups.ts`, `src/lib/db/queries/makeups.ts`, `src/app/actions/makeup-request.ts`, `makeups.ts`, `tests/integration/exams/requests.test.ts`, `secrecy.test.ts`, `tests/unit/answer-secrecy.test.ts`
  - Tests: standard; the edge of 24 hours and of a demo end; empty and 501 characters; twice, also in parallel; another student's exam, draft, cancelled and unknown ID give the same answer; states "waiting", "accepted" with dates, "rejected" with note, withdrawn; the request is in the secrecy test
  - _Requirements: 9.7, 10.9, 11.6, 11.7, 11.8, 11.10, 11.11, 12.5, 14.1, 14.6, 14.7, 15.1_

- [x] 24. Save the questions before the exam
  - `saveIntro`, and a pure function that says whether an answer is complete (16.3), for spec 7.
  - Design: §10. Prototype: `src/lib/exams/intro.ts`, `started.ts`. Missing: the answer check; action
  - Files: `src/lib/exams/intro.ts`, `intro-rules.ts`, `index.ts`, `src/lib/db/queries/exam-intro.ts`, `src/app/actions/exam-intro.ts`, `tests/unit/exams/intro.test.ts`, `tests/integration/exams/intro.test.ts`
  - Tests: standard; types and limits (10 questions, 10 boxes, 2,000 and 500); required rules of 16.3; an old page; answered rows stay (stub), others go; no warning after a start; not counted and not needed for publishing; entry with IDs only; teacher refused
  - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.6, 16.7, 16.9_

### Phase 10: Page queries and parallel tests

**Model:** Opus. **Needs from other specs:** nothing.

- [x] 25. Add the queries of the exam lists
  - In `exam-pages.ts`: the lists of admin and teacher with filters, the current semester of 13.1 (today, else the next, else the last), "تحتاج إلى متابعة" and its number, the exams of one offering, missing parts.
  - Design: §11.1, §11.2, §12. Prototype: `stateOf` in `exam-release.ts`; else none
  - Files: `src/lib/db/queries/exam-pages.ts`, `src/lib/exams/filter.ts` (the address and the current semester), `tests/integration/exams/lists.test.ts`
  - Tests: each filter and state; 7 days to the edge; 20 per page; teacher: only open assignments, also past semesters; nothing of others
  - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 14.3, 14.5_

- [x] 26. Add the queries of one exam and of the requests
  - The exam page (questions, total, "في امتحان آخر", newer bank version, release line, makeup exams, intro questions), other exams to copy from, students for a makeup exam, the requests of admin and their number.
  - Design: §11.1, §11.2, §12. Prototype: none
  - Files: `src/lib/db/queries/exam-pages.ts` (also the makeup exams and requests: student code uses `makeups.ts`), `tests/integration/exams/exam-page.test.ts`, `tests/unit/answer-secrecy.test.ts`
  - Tests: admin and teacher get only the fields of §12; teacher sees of makeup exams name, class and dates only; class from the saved enrollment; removed questions only for admin; requests undecided first and oldest first, cancelled exams out, "started" mark
  - _Requirements: 2.7, 4.6, 7.7, 8.8, 8.9, 11.9, 11.11, 12.4, 14.3, 14.7_

- [x] 27. Test changes at the same time
  - All rows of §6.2.
  - Design: §6. Prototype: `tests/exams/parallel.test.ts`. Missing: the project world
  - Files: `tests/integration/exams/parallel.test.ts`
  - Tests: 40 rounds of first start against a change; a start does not wait for a start; 500 starts with a correction; 1,200 mixed changes, no deadlock, no published exam without a question; no change on a page load
  - _Requirements: 8.11, 8.12, 10.2, 15.4, 15.5_

### Phase 11: Bank pages

**Model:** Sonnet. **Design:** §11. **Needs:** AS 15 and AS 16 on `master`. All pages: cards at 360 px, text beside every color, `no-store`, checked in a real browser at 360 px and desktop width.

- [x] 28. Extend the warning dialog and the form hook
  - `useChange` takes the third answer of `SaveOutcome`, keeps all values and shows `questionBank.connectionLost` without an answer. With `adminOnly`, `WarningDialog` shows the warnings, "هذا الإجراء للإدارة فقط" and only "رجوع".
  - Design: §11.5, §19. Prototype: none
  - Files: `src/components/academics/use-change.ts`, `WarningDialog.tsx`, `tests/unit/components/warning-dialog.test.tsx`
  - Tests: old cases pass; lost connection; duplicate, similar and changed answers; no confirm button for a teacher
  - _Requirements: 1.1, 1.3, 3.9_

- [x] 29. Build the bank list and the bank of admin
  - Add the link on the admin dashboard.
  - Files: `src/app/admin/question-bank/page.tsx`, `src/app/admin/question-bank/[subjectId]/page.tsx`, `src/app/admin/dashboard/page.tsx`, `src/components/question-bank/QuestionCard.tsx`, `BankFilters.tsx`, `tests/integration/question-bank/pages.test.ts`
  - Tests: counts per difficulty; stopped subjects; cards with all parts of 2.4, "مخفي", "سبق استخدامه"; search not in the URL; wrong URL values ignored; both empty texts; wrong subject is "الصفحة غير موجودة"
  - _Requirements: 2.1, 2.2, 2.4, 2.6, 2.7, 2.8, 13.7, 13.8_

- [x] 30. Build the question form and the question page
  - `QuestionForm` for the bank, an exam and a correction. "إضافة سؤال" opens it in the bank.
  - Files: `src/components/question-bank/QuestionForm.tsx`, `src/app/admin/question-bank/[subjectId]/page.tsx`, `src/app/admin/question-bank/[subjectId]/questions/[id]/page.tsx`, `tests/unit/components/question-form.test.tsx`, `tests/integration/question-bank/pages.test.ts`
  - Tests: medium chosen and no correct answer; errors keep the values; twin and saved version shown above the values; "إضافة السؤال"; lost connection; after an edit the list of exams with links; versions with person, time and "نسخة لامتحان واحد، ولم يتغير بها السؤال في البنك"; hide and show with confirmation
  - _Requirements: 3.2, 3.3, 3.7, 3.8, 3.9, 4.2, 4.4, 4.5, 4.8_

- [x] 31. Build the bank pages of the teacher
  - The link on the dashboard now; the link on the offering page when AS 48 is built (else task 43 adds it).
  - Files: `src/app/teacher/question-bank/page.tsx`, `src/app/teacher/question-bank/[subjectId]/page.tsx`, `src/app/teacher/question-bank/[subjectId]/questions/[id]/page.tsx`, `src/app/teacher/dashboard/page.tsx`, `tests/integration/question-bank/pages-teacher.test.ts`
  - Tests: only banks of open assignments; no import and no versions in the response; hide only own; foreign and unknown subject give the same answer
  - _Requirements: 2.3, 4.1, 4.5, 14.3, 14.7_

### Phase 12: Import pages

**Model:** Sonnet. **Design:** §4.3, §11. **Needs:** AS 15, AS 16; task 15 done before task 33 is finished.

- [x] 32. Build the upload page
  - Format example of 5.1, one file, size checked before sending, the subject name on each step.
  - Files: `src/app/admin/question-bank/[subjectId]/import/page.tsx`, `src/app/admin/question-bank/[subjectId]/page.tsx`, `tests/unit/components/import-upload.test.tsx`, `tests/integration/question-import/pages.test.ts`
  - Tests: each error text of 6.2; "جارٍ قراءة الملف…"; no answer shows the connection text; a double tap sends once; teacher refused
  - _Requirements: 5.1, 6.1, 6.2_

- [x] 33. Build the preview and the list of imports
  - Files: `src/app/admin/question-bank/[subjectId]/import/[previewId]/page.tsx`, `src/app/admin/question-bank/[subjectId]/imports/page.tsx`, `src/components/question-bank/ImportPreview.tsx`, `tests/unit/components/import-preview.test.tsx`, `tests/integration/question-import/pages.test.ts`
  - Tests: 20 per page in file order with number, errors, notes and "other text"; totals and filters; selection stays between pages; no box on errors; texts of 6.8, 6.9, 6.10; no button when all are in the bank; leaving saves nothing; list with hide and confirmation
  - _Requirements: 5.10, 5.12, 6.1, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.12, 6.13_

### Phase 13: Exam pages

**Model:** Sonnet. **Design:** §11. **Needs:** AS 15, AS 16.

- [x] 34. Build the exam lists and the dashboard links
  - Files: `src/app/admin/exams/page.tsx`, `src/app/teacher/exams/page.tsx`, `src/app/admin/dashboard/page.tsx`, `src/app/teacher/dashboard/page.tsx`, `src/components/exams/ExamCard.tsx`, `tests/integration/exams/pages-lists.test.ts`
  - Tests: all fields of 13.4; type and state as text; filters; follow-up and its number; empty text; 20 per page
  - _Requirements: 7.4, 9.9, 13.1, 13.2, 13.3, 13.4, 13.6, 13.8_

- [x] 35. Build the exam page: settings, publish, cancel
  - Also the forms "إضافة امتحان" and "إضافة امتحان تجريبي" as a component that task 43 puts on the offering page.
  - Files: `src/app/admin/exams/[id]/page.tsx`, `src/app/teacher/exams/[id]/page.tsx`, `src/components/exams/ExamSettings.tsx`, `tests/unit/components/exam-settings.test.tsx`, `tests/integration/exams/pages-exam.test.ts`
  - Tests: date and time as two fields, shown in Hebron time; teacher sees official dates as text; publish dialog with all of 9.5, number of intro questions and "سيبدأ الامتحان فورًا"; return to draft, cancel, restore; release line; cancelled is read-only; errors and lost connection keep the values; wrong ID
  - _Requirements: 3.9, 7.2, 7.3, 9.1, 9.2, 9.4, 9.5, 9.6, 9.8, 10.7, 10.8, 10.10, 12.4, 13.7, 16.8_

- [x] 36. Add the questions section of the exam page
  - Order with up and down, points for one and all, remove and "تراجع", "تحديث السؤال".
  - Files: `src/components/exams/ExamQuestions.tsx`, both exam pages, `tests/unit/components/exam-questions.test.tsx`, `tests/integration/exams/pages-exam.test.ts`
  - Tests: correct answer as words; count and total; "مخفي في البنك", "سبق استخدامه", "تغيّر هذا السؤال في البنك"; no content buttons for a teacher after a start
  - _Requirements: 2.7, 4.6, 8.7, 8.8, 8.9, 13.8_

- [x] 37. Build the page that adds questions
  - From the bank (`QuestionPicker`), at random, from another exam, or a new one.
  - Files: `src/app/admin/exams/[id]/questions/add/page.tsx`, `src/app/teacher/exams/[id]/questions/add/page.tsx`, `src/components/exams/QuestionPicker.tsx`, `tests/unit/components/question-picker.test.tsx`, `tests/integration/exams/pages-add.test.ts`
  - Tests: selection stays through search, filters and pages; "موجود في الامتحان"; no hidden ones; random shows them first, both texts of 8.4, the box for other exams; copy offers only exams the user may open; new question with twin; W28 dialog
  - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6_

- [x] 38. Add the correction of a question
  - Files: `src/components/exams/ExamQuestions.tsx`, `src/components/question-bank/QuestionForm.tsx`, both exam pages, `tests/unit/components/exam-questions.test.tsx`
  - Tests: before a start "edit" saves into the bank; after it "تصحيح السؤال" with the box chosen only when the bank still has this version; old and new option side by side in the dialog; W28, W35; a teacher from an old page gets the text of 1.3
  - _Requirements: 1.3, 8.10, 10.1, 10.4, 10.5_

- [x] 39. Build the preview
  - A student-style view from `studentQuestions()`; spec 7 will reuse it. Intro questions first. Says when an order will be shuffled.
  - Files: `src/app/admin/exams/[id]/preview/page.tsx`, `src/app/teacher/exams/[id]/preview/page.tsx`, `tests/integration/exams/pages-preview.test.ts`, `tests/integration/exams/secrecy.test.ts`, `tests/unit/answer-secrecy.test.ts`
  - Tests: the full response does not change when the answers change; the component imports no file that reads answers; no attempt is created; teacher of another offering refused
  - _Requirements: 9.10, 12.5, 16.8_

### Phase 14: Makeup and intro pages

**Model:** Sonnet. **Design:** §10, §11. **Needs:** AS 15.

- [x] 40. Add makeup exams to the exam page and build the requests page
  - Files: `src/components/exams/MakeupForm.tsx`, `src/app/admin/exams/[id]/page.tsx`, `src/app/teacher/exams/[id]/page.tsx`, `src/app/admin/makeup-requests/page.tsx`, `src/app/admin/dashboard/page.tsx`, `tests/unit/components/makeup-form.test.tsx`, `tests/integration/exams/pages-makeups.test.ts`
  - Tests: several students; refused ones named; warnings per student, one can be taken out; change and withdraw; accept with dates, reject with note; number on the dashboard; "لا توجد طلبات"; teacher sees names, classes and dates only
  - _Requirements: 11.2, 11.3, 11.9, 11.10, 11.11, 11.12_

- [x] 41. Build the request component for spec 7
  - No student page in this spec, so it is tested alone.
  - Files: `src/components/exams/MakeupRequest.tsx`, `tests/unit/components/makeup-request.test.tsx`
  - Tests: button, reason, "تم إرسال الطلب", each refusal, three states and "سُحب الامتحان التعويضي"; a lost connection keeps the reason
  - _Requirements: 11.6, 11.7, 11.8_

- [x] 42. Build the form of the questions before the exam
  - Files: `src/components/exams/IntroForm.tsx`, `src/app/admin/exams/[id]/page.tsx`, `src/app/teacher/exams/[id]/page.tsx`, `tests/unit/components/intro-form.test.tsx`, `tests/integration/exams/pages-intro.test.ts`
  - Tests: both types, "مطلوب", order, remove; errors beside the question; "نسخ من امتحان آخر" only fills the form; teacher sees text only
  - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5_

### Phase 15: Offering pages and navigation

**Model:** Sonnet. **Design:** §11.1, §11.2, §11.5. **Needs:** AS 19, AS 48.

- [x] 43. Add exams to the offering pages and the teacher navigation
  - The exam list with the add buttons; the link to the bank for the teacher; "الامتحانات" in the bottom bar of the teacher (keep the links of LA 34 if built).
  - Files: `src/app/admin/offerings/[id]/page.tsx`, `src/app/teacher/offerings/[id]/page.tsx`, `src/components/layout/Navigation.tsx`, `tests/integration/exams/pages-offering.test.ts`, `tests/unit/layout/navigation.test.tsx`
  - Tests: exams of this offering only, 20 per page, empty text; admin adds both kinds, teacher only a demo; no horizontal scrolling
  - _Requirements: 2.3, 7.2, 7.3, 13.5, 13.6_

### Phase 16: Security test

**Model:** Opus, a new subagent that wrote none of this code.

- [x] 44. Try to break phases 1 to 15
  - Use `permission-review`. Call each action and the route as teacher, other teacher, student, visitor and deactivated account, with other and unknown IDs, extra fields, wrong confirmations and in parallel. Read every query for data that leaves the server. Try to see answers or questions early (pages, addresses, errors, practice filter, return and cancel tricks), to upload harmful files, and to find question texts, reasons or notes in logs and audit entries. A problem gets a failing test, then a fix.
  - Design: §9, §12
  - Files: fixes, `tests/integration/exams/permission-matrix.test.ts`, `secrecy.test.ts`, `tests/unit/exams/boundaries.test.ts`, `tests/unit/answer-secrecy.test.ts`
  - Tests: every page, action and route of this spec against the table of §12; a new one without a row fails; after logout and "back" no bank or exam page; no serious or medium problem open
  - _Requirements: 12.5, 12.7, 12.8, 14.1, 14.2, 14.3, 14.4, 14.6, 14.7_

### Phase 17: Seed and browser tests

**Model:** Sonnet. **Design:** §15. 360×640 and 1280×720, own test database, dates relative to the real date. **Needs:** AS 52.

- [x] 45. Extend the development seed
  - 60 made-up questions in two banks, one hidden, one import, an exam in each state, one with intro questions, one makeup exam, one undecided request (on its own exam that ended less than 24 hours ago). Use the operations, with an earlier `clock` for past exams.
  - Files: `scripts/dev-seed/questions.ts`, `scripts/dev-seed/exams.ts`, `tests/integration/seed-dev-data.test.ts`
  - Tests: all of 15.6; twice does not duplicate; refuses production
  - _Requirements: 15.6_

- [x] 46. Test the bank and import in the browser
  - Files: `tests/e2e/question-bank.spec.ts`
  - Tests: admin imports a generated file, changes the selection, imports; adds, edits, hides; lost connection keeps the form
  - _Requirements: 3.9, 5.1, 6.6, 6.7_

- [x] 47. Test exams and permissions in the browser
  - No student page yet, so the request comes from the seed. Starts of students wait for spec 7.
  - Files: `tests/e2e/exams.spec.ts`, `tests/e2e/permissions.spec.ts`, `tests/e2e/accessibility.spec.ts`
  - Tests: teacher picks and writes a question, admin sets dates, teacher publishes; accept a request and give a makeup exam; correct a question; every page for every role; logout and back button; no horizontal scrolling, 44px targets, keyboard
  - _Requirements: 9.5, 10.4, 11.10, 12.8, 13.8, 14.3_

### Phase 18: Final check

- [x] 48. Prepare the phone tests
  - **Use the way of BL 44 if it exists, else build it here:** `allowedDevOrigins` from the variable `PHONE_HOST`, only when set. Make a small made-up Word file for the test in `samples/`. **Model:** Sonnet.
  - Files: `next.config.ts`, `.env.example` (`PHONE_HOST`, empty, if it is not there), `scripts/make-test-questions.ts`, `package.json`
  - Tests: without `PHONE_HOST` the setting is absent; the file imports without errors
  - _Requirements: 5.1_

- [ ] 49. 👤 **YOU**: Test on your phones, and read the new Arabic texts
  - **One session for all phone tests:** `docs/phone-test.md`, steps 16–25, 29, 35 and 57. It covers this task.
  - Use an Android phone and an iPhone. The Mac and the phones must be on the same Wi-Fi.
  - Before you start, tell Claude: "prepare the database and the test file".
    1. Open Terminal on the Mac. Run:

       ```bash
       cd "/Users/mohammadsbetany/GitHub Projects/Alakademia-Al3lmeya"
       npm run seed:dev
       export PHONE_HOST=$(ipconfig getifaddr en0)
       echo "Open on the phone: http://$PHONE_HOST:3000/login"
       npm run dev -- -H 0.0.0.0
       ```

    2. On the phone, open the address from the screen. Log in as the test admin. The numbers are printed by `seed:dev`.
    3. Open "بنك الأسئلة". Open a subject. Read some questions. Look at the Quran verses and ﷺ. Are all letters and marks right?
    4. Add one question with tashkeel. Save it. Is it exactly as you wrote it?
    5. On the Mac, open `http://localhost:3000/login` and log in as the test admin. Choose "استيراد من Word". Pick the test file in the folder `samples`. Then pick one of your real files. Check the list of questions. Do not import a real file. Then log in again on the phone.
    6. Open "الامتحانات". Open a draft exam. Set the start, end and duration. Are the date and time boxes easy to use?
    7. Choose questions from the bank. Choose some at random. Move one up. Change the points.
    8. Press "معاينة". Then press "نشر الامتحان". Read the box before you confirm.
    9. Open "طلبات الامتحانات التعويضية". Accept the request.
    10. Log out. Log in as the test teacher. Open "الامتحانات" and the question bank. Can the teacher change the dates of a midterm? (The teacher must not.)
    11. Log out. Press the back button. You must not see the questions.
    12. Read the Arabic texts in `src/lib/i18n/messages/ar.ts`, group `examsNew`. Tell Claude which words to change.
    13. On the Mac, press Control + C to stop the server.
  - Files: none
  - _Requirements: 3.6, 9.1, 12.8, 13.8_

- [x] 50. Check every requirement
  - **Model:** Opus, a new subagent. Run `npm run check` and all end-to-end tests. Go through all 147 criteria and show the test that proves each. Check the pages of §11 and the files of §1. Write which parts wait for spec 7 (16.3 and 16.7 with real answers, starts, 10.6 with real answers) and for spec 8 (warnings of grades in 10.5). Report anything missing.
  - Files: `.kiro/specs/question-bank-exams/tasks.md`, plus fixes
  - Tests: all unit, integration and end-to-end tests, the production build, `npm audit`
  - _Requirements: all_

- [x] 51. Delete the prototype and update the documents
  - Last task. First check that nothing outside the folder uses it and that each of its tests has an equal test in the project. Add to design.md what spec 7 must do (§17) and the changes F1 to F8.
  - Files: `.kiro/specs/question-bank-exams/prototype/` (deleted), `design.md`, `docs/progress.md` (by the project manager)
  - Tests: `npm run check` passes without the folder; no file mentions it, except this plan
  - _Requirements: none, cleaning up_

## Later work (2026-12-28)

Work after the plan above, by branches that the project manager reviewed and merged. Each line names the criteria or the design section that describe it. No numbers, so a later task keeps its own. `lane/mut-access` and `lane/mut-grades` added only tests.

- [x] `lane/desktop-ideas`, idea 8: the exams are a table from 64rem. _Requirements: 13.9_
- [x] `lane/fix-exams`: a draft of an exam on paper leaves "تحتاج إلى متابعة" when every student has a released grade. _Requirements: 13.2_
- [x] `lane/time-edges`: an end at 00:00 belongs to the day before; results that come out while a change of the exam runs are not taken back without W30 (`commitBefore()`). _Requirements: 9.4; design §6.2_
- [x] `lane/arabic-search`: the search of questions follows the one rule `foldText()`, migration `20261228100000_arabic_search`. _Design: §3.3_
- [x] `lane/big-data`: the decided makeup requests come latest first, and the lists of exams, requests and imports read only their page. _Requirements: 11.9_
- [x] `lane/look`, `lane/small-ux`, `lane/arabic-proof`, `lane/arabic-proof-2`: the page of a draft exam shows its questions before its students, the exams of a question show their classes, dates with a time have one form, the confirm buttons name their action. _Requirements: the texts of 13; `foundation-auth` design, "Shared UI Parts"_
- [x] `lane/slow-net`: the import of a Word file ends by itself on a dead connection. _Design: §11.4_
- [x] `lane/arabic-words`: the words that the owner chose, `docs/arabic-wording-questions.md`, questions 4, 5, 8, 13, 20. _Requirements: W28; 12.4_

## Requirements Coverage

Each entry shows a criterion and the tasks that build or test it. Task 50 checks all of them again and is not counted here. The table was written by a script from the tasks above.

| Requirement | Criterion → tasks |
|---|---|
| 1. Warnings for Exams | 1.1 → 18, 22, 28; 1.2 → 2; 1.3 → 5, 18, 20, 21, 28, 38 |
| 2. Question Bank Pages | 2.1 → 1, 12, 29; 2.2 → 12, 29; 2.3 → 12, 31, 43; 2.4 → 12, 29; 2.5 → 3, 12; 2.6 → 12, 29; 2.7 → 12, 26, 29, 36; 2.8 → 2, 29; 2.9 → 12 |
| 3. Adding a Question | 3.1 → 1, 11; 3.2 → 30; 3.3 → 3, 11, 30; 3.4 → 3; 3.5 → 3, 6; 3.6 → 6, 49; 3.7 → 3, 11, 30; 3.8 → 3, 11, 30; 3.9 → 28, 30, 35, 46 |
| 4. Editing and Hiding Questions | 4.1 → 11, 31; 4.2 → 12, 30; 4.3 → 11, 21; 4.4 → 12, 30; 4.5 → 11, 30, 31; 4.6 → 12, 26, 36; 4.7 → 1, 11; 4.8 → 11, 30 |
| 5. Format of the Word File | 5.1 → 14, 15, 32, 46, 48; 5.2 → 14; 5.3 → 14; 5.4 → 14; 5.5 → 14; 5.6 → 14, 15; 5.7 → 14; 5.8 → 14; 5.9 → 14; 5.10 → 14, 33; 5.11 → 14, 15, 16; 5.12 → 14, 16, 33; 5.13 → 14, 15 |
| 6. Importing Questions | 6.1 → 17, 32, 33; 6.2 → 13, 17, 32; 6.3 → 13; 6.4 → 16, 33; 6.5 → 16, 33; 6.6 → 16, 33, 46; 6.7 → 16, 33, 46; 6.8 → 33; 6.9 → 16, 33; 6.10 → 16, 33; 6.11 → 16; 6.12 → 16, 17, 33; 6.13 → 16, 33 |
| 7. Exams of an Offering | 7.1 → 1, 10; 7.2 → 4, 18, 35, 43; 7.3 → 18, 35, 43; 7.4 → 2, 34; 7.5 → 18; 7.6 → 1, 18; 7.7 → 1, 26 |
| 8. Questions of an Exam | 8.1 → 37; 8.2 → 12, 20, 37; 8.3 → 12, 37; 8.4 → 12, 37; 8.5 → 21, 37; 8.6 → 20, 37; 8.7 → 4, 20, 36; 8.8 → 20, 26, 36; 8.9 → 21, 26, 36; 8.10 → 21, 38; 8.11 → 1, 20, 27; 8.12 → 18, 20, 27 |
| 9. Dates, Publishing and States | 9.1 → 4, 18, 35, 49; 9.2 → 18, 35; 9.3 → 4, 18; 9.4 → 18, 35; 9.5 → 18, 35, 47; 9.6 → 4, 18, 35; 9.7 → 18, 23; 9.8 → 18, 35; 9.9 → 4, 7, 34; 9.10 → 39 |
| 10. Lock, Corrections and Cancelling | 10.1 → 20, 21, 38; 10.2 → 27; 10.3 → 5, 21; 10.4 → 21, 38, 47; 10.5 → 20, 38; 10.6 → 3, 21; 10.7 → 18, 35; 10.8 → 19, 35; 10.9 → 19, 23; 10.10 → 19, 35; 10.11 → 1; 10.12 → 5 |
| 11. Makeup Exams | 11.1 → 1, 22; 11.2 → 22, 40; 11.3 → 22, 40; 11.4 → 22; 11.5 → 22; 11.6 → 23, 41; 11.7 → 23, 41; 11.8 → 23, 41; 11.9 → 26, 40; 11.10 → 22, 23, 40, 47; 11.11 → 23, 26, 40; 11.12 → 22, 40; 11.13 → 22 |
| 12. Release of Results and Secrecy | 12.1 → 7, 18, 19; 12.2 → 7; 12.3 → 7, 22; 12.4 → 7, 26, 35; 12.5 → 8, 9, 23, 39, 44; 12.6 → 8; 12.7 → 11, 44; 12.8 → 12, 44, 47, 49 |
| 13. Exam Pages | 13.1 → 25, 34; 13.2 → 25, 34; 13.3 → 25, 34; 13.4 → 25, 34; 13.5 → 25, 43; 13.6 → 25, 34, 43; 13.7 → 29, 35; 13.8 → 29, 34, 36, 47, 49 |
| 14. Permissions | 14.1 → 11, 16, 17, 18, 20, 22, 23, 44; 14.2 → 5, 11, 21, 44; 14.3 → 12, 25, 26, 31, 44, 47; 14.4 → 5, 44; 14.5 → 5, 12, 25; 14.6 → 17, 23, 44; 14.7 → 11, 23, 26, 31, 44 |
| 15. Audit and Safe Changes | 15.1 → 2, 10, 11, 16, 18, 19, 20, 21, 22, 23; 15.2 → 10, 11, 18, 20, 22; 15.3 → 11, 18, 21; 15.4 → 27; 15.5 → 11, 18, 27; 15.6 → 45 |
| 16. Questions before the Exam | 16.1 → 24, 42; 16.2 → 24, 42; 16.3 → 24, 42; 16.4 → 24, 42; 16.5 → 42; 16.6 → 24; 16.7 → 24; 16.8 → 35, 39; 16.9 → 2, 24 |

**Total:** 147 of 147 criteria in 16 requirements are covered by at least one task.
