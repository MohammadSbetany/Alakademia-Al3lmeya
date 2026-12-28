# Implementation Plan

## Overview

This plan builds `results-publishing` (spec 9) from [requirements.md](requirements.md) and [design.md](design.md) in small ordered tasks. "§6" is a section of the design. "QE 45" is task 45 of `question-bank-exams/tasks.md`; "AS", "BL", "ET" and "GR" are `academic-structure`, `books-library`, `exam-taking` and `grades`.

| Phase | Tasks | Model | Needs from other specs | Needs these phases |
|---|---|---|---|---|
| 1. Shared base | 1-3 | 1, 2 Sonnet, 3 Opus | ET 23 (`ExamLink`), BL reader (`pdf.ts`), QE 6 (`QuestionText`) | - |
| 2. Names and message | 4-6 | Opus | GR 4-8 (`loadFacts`, `gradeInUse`, second calculation), QE release and corrections, ET 9 | 1 |
| 3. Answers PDF | 7-9 | Opus | QE question versions | 1, 2 |
| 4. Pages | 10-13 | 10, 13 Sonnet, 11, 12 Opus | AS (`ClassName`), BL (`SESSION_CHANNEL`, `gestures.ts`) | 2, 3 |
| 5. Permissions, seed, browser, review | 14-17 | 14, 17 Opus, 15, 16 Sonnet | QE 45, ET 25 for the seed | 1 to 4 |
| 6. Final | 18-22 | 👤 and Opus | hosting with HTTPS for task 20 | all |

All code that phases 1 to 4 need is in `lane/review-auth` (checked at `8556ea3`). Start from there, or from `master` after it was merged. Pages of `grades` are not needed.

**What can run at the same time:** tasks 1, 2 and 3. Task 7 with phase 2. Task 12 with task 11. Everything else in order.

**How each task runs**

1. One task, then the next. A subagent does one phase. Rules: `docs/agent-rules.md`.
2. **Few tests** (owner, 2026-12-27): run only the tests of what the task adds or changes, and the type check. The whole unit, integration and browser suite runs **once**, in task 21.
3. One local commit per finished task, named "Spec 9, task N: …". Nothing is pushed.
4. If the design or a requirement is wrong, correct it first and say so. Never weaken a test. Adding a file to an exact list in an old test is not weakening.
5. Queries are in `src/lib/db/queries/`. All Arabic texts are in `src/lib/i18n/messages/ar.ts`.
6. This spec changes no data: no migration, no audit action, no write (5.7).

**The prototype** was deleted with task 22; Git keeps it. "Prototype:" in a task below names the files that the task started from, and "Missing:" what they did not have.

**Marks:** 👤 **YOU** is a step for the project owner.

## Tasks

### Phase 1: Shared base

- [x] 1. Add the texts (Sonnet)
  - `readyResults` with every text of the requirements, and the new ones of §11.
  - Design: §11. Prototype: `lib/i18n/messages/ready-results.ts`
  - Files: `src/lib/i18n/messages/ar.ts`, `tests/unit/i18n/messages.test.ts`
  - Tests: every quoted text of the requirements exists exactly; Arabic is still only in the allowed files. The scan also leaves out `.ttf`, as `.png`
  - _Requirements: 1.5, 1.8, 3.4, 3.8, 3.9, 3.10, 4.3, 4.7, 4.14, 4.15, 5.3, 5.4, 5.5, 6.5_

- [x] 2. Add the link, copying and the share window, and use them in `ExamLink` (Sonnet)
  - `whatsAppAddress()`, `copyText()`, `openShareWindow()`, `saveFile()`, `ShareText`. `ExamLink` keeps its texts and gets copying without HTTPS.
  - Design: §4, §7. Prototype: `lib/share/index.ts`, `components/share/`. Missing: the change of `ExamLink`
  - Files: `src/lib/share/index.ts`, `src/components/share/{share.ts,ShareText.tsx}`, `src/components/exams/ExamLink.tsx`, `tests/unit/share/share.test.ts`, `tests/unit/components/{share-text,exam-link}.test.tsx`
  - Tests: 2,000 characters are a link, 2,001 are not; the link gives back the same text; share window closed, refused, missing; copy refused selects the whole text; no address of the page in the link or the shared text
  - _Requirements: 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 3.12, 4.14_

- [x] 3. Move the font rule, and prepare the changes in books (Opus)
  - `needsQuranFont()` out of `QuestionText.tsx` into `question-bank/font.ts`; `count` and `pageAt()` in `pdf.ts`; the simple name in `attachment()`.
  - Design: §4, §14. Prototype: `lib/question-bank/font.ts`, `earlier-specs.patch`. Missing: `QuestionText.tsx` still has its own copy of the rule
  - Files: `src/lib/question-bank/font.ts`, `src/components/question-bank/QuestionText.tsx`, `src/components/books/pdf.ts`, `src/lib/books/delivery.ts`, their tests
  - Tests: the tests of `QuestionText`, the reader and the download pass unchanged; the simple name
  - _Requirements: 4.6, 4.10, 4.12_

### Phase 2: Names and message

**Model:** Opus. Skill `grade-rules-check` before each commit.

- [x] 4. Add the queries
  - Everything of §3, IDs with `changeInput.id`. The only condition for "released" is `isReleased(now)`. The file joins `READERS`.
  - Design: §3, §5. Prototype: `lib/db/queries/ready-results.ts`
  - Files: `src/lib/db/queries/ready-results.ts`, `tests/unit/answer-secrecy.test.ts`, `tests/integration/ready-results/queries.test.ts`
  - Tests: order by end; draft, running, waiting, cancelled, additional and demo exams are never there, also not in the filter choices; served class and class of a single student; number of open makeup exams; one flat `UNION` (time)
  - _Requirements: 1.1, 1.3, 1.6, 1.7, 1.8, 5.6, 6.4_

- [x] 5. Decide who has full marks, and write the message
  - `countedGrade()`, `hasFullMarks()`, `fullMarksMessage()`. Pure. No second calculation of a grade.
  - Design: §4. Prototype: `full-marks.ts`, `message.ts`
  - Files: `src/lib/ready-results/{full-marks,message}.ts`, `tests/unit/ready-results/{full-marks,message}.test.ts`
  - Tests: 5.5 of 5.5 counts, 99.99 of 100 does not; no points; admin grade in both directions; 0%; own makeup exam open; the message byte for byte as 3.1 and 3.2, also with direction characters and line breaks in a name; no other data in it
  - _Requirements: 2.2, 2.3, 2.4, 2.8, 3.1, 3.2, 3.3_

- [x] 6. Read the page, one exam and the marks from one state
  - `getReadyResults()`, `getReadyExam()`, `getMarks()` in one `RepeatableRead` transaction that is `READ ONLY`. The notes of 5.4 and 5.5, also for moved grades. The comparison with the second program.
  - Design: §1, §4, §5, §12. Prototype: `view.ts`, `tests/ready/{names,state,world}.test.ts`, `second_names.py`
  - Files: `src/lib/ready-results/{index,view}.ts`, `tests/integration/ready-results/{names,state,world}.test.ts`, `tests/integration/ready-results/helpers/second_names.py`
  - Tests: ended early, mistake, deactivated, each undone; completed; both kinds of transfer; the same name twice; waiting result; note after a change, a correction, a makeup exam and a change in the old class, and none before the release; 0 and 500 names; IDs in capital letters; filters together; no mix while another connection writes; a write is refused; two seeds equal the second program, and a planted difference is found
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 2.1, 2.3, 2.5, 2.6, 2.7, 2.8, 2.9, 5.1, 5.2, 5.4, 5.5, 5.6, 5.7, 6.5_

### Phase 3: Answers PDF

**Model:** Opus

- [x] 7. Add Typst, the fonts, the template and its program
  - `npm install --save-exact @myriaddreamin/typst-ts-node-compiler@0.7.0`: look at name, licence and `npm audit` again. Do not add it to `next.config.ts`. The official fonts and both licence texts.
  - Design: §6.1, §6.2, §15. Prototype: `answers-maker.mjs`, `answers-pdf.ts`, `answers.ts`, `answers.typ`, `fonts/`, `tests/ready/{pdf.test.ts,geo.mjs,read-pdf.mjs}`. Missing: the licence texts beside the fonts
  - Files: `package.json`, `package-lock.json`, `src/lib/ready-results/{answers.ts,answers-pdf.ts,answers-maker.mjs,answers.typ}`, `src/lib/ready-results/fonts/`, `tests/unit/ready-results/answers.test.ts`, `tests/integration/ready-results/pdf.test.ts`, `tests/integration/ready-results/helpers/`
  - Tests: unknown sign with its question number, also in question 200; a star in a class name; commands of Typst stay text; no text outside of a page (long words, four kinds of line ends, 100 short lines); the longest texts complete; a question on one page; 200 questions below 15 s; six files keep no memory; the program gets no environment; a program that hangs or ends is an error without any text of a question
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 6.7_

- [x] 8. Read the answers and name the file
  - `getAnswers()` from one state, `answersFileName()`.
  - Design: §3, §4. Prototype: `view.ts`, `file-name.ts`
  - Files: `src/lib/ready-results/{view,file-name,index}.ts`, `tests/integration/ready-results/answers.test.ts`, `tests/unit/ready-results/file-name.test.ts`
  - Tests: removed and returned question, corrected version, right letter after another order of the keys, order of the exam; no question left; a subject of 100 characters keeps the type in the name; forbidden characters; no name of a person in the texts or the properties
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.10, 5.1, 5.2_

- [x] 9. Add the two routes
  - PDF and marks. `requireAuth()` and `requireRole()` are the first two statements. Both routes join `STAFF`.
  - Design: §5, §6.3, §9, §10. Prototype: the two `route.ts`
  - Files: `src/app/api/ready-results/[examId]/answers/route.ts`, `src/app/api/ready-results/marks/route.ts`, `tests/unit/answer-secrecy.test.ts`, `tests/integration/ready-results/routes.test.ts`
  - Tests: 200, 404, 409, 422, 500, 503 with their text; not ready: nothing about the exam in the answer, also for admin; teacher of the offering, student and visitor get the same for every ID; headers; the log has only the exam ID; marks: at most 20 exams, only hashes
  - _Requirements: 4.7, 4.15, 5.3, 5.6, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7_

### Phase 4: Pages

Skill `arabic-rtl-review` before each commit. Look at each page at 360 px and at desktop width.

- [x] 10. Build the list page (Sonnet)
  - Filters, cards, notes, messages, 20 exams for each page.
  - Design: §8. Prototype: `app/admin/ready-results/page.tsx`, `ReadyExam.tsx`
  - Files: `src/app/admin/ready-results/page.tsx`, `src/components/ready-results/ReadyExam.tsx`, `tests/integration/ready-results/pages.test.ts`
  - Tests: both empty texts; a chosen class shows only its message; no share or copy button without names; the list loads no PDF; page 2
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.8, 1.9, 3.4, 3.5, 4.11, 5.4, 5.5_

- [x] 11. Build the page of one exam with its file (Opus)
  - Load once, share, save, try again. The preview draws only the pages near the screen; its canvas has `dir="ltr"`.
  - Design: §6.4, §7, §8. Prototype: `[examId]/page.tsx`, `AnswersFile.tsx`, `AnswersPages.tsx`
  - Files: `src/app/admin/ready-results/[examId]/page.tsx`, `src/components/ready-results/{AnswersFile,AnswersPages}.tsx`, `tests/unit/components/answers-file.test.tsx`, `tests/integration/ready-results/pages.test.ts`
  - Tests: loaded once; share gets only the file; no sharing of files: saved with the text of 4.14; closed window: nothing; a failure keeps the messages; not ready and not found; the page title has no subject
  - _Requirements: 1.7, 4.11, 4.12, 4.13, 4.14, 4.15, 6.5_

- [x] 12. Replace what is old while the page is open (Opus)
  - `ResultsWatch` with `SESSION_CHANNEL` of the reader, `ReplacedNote`.
  - Design: §5. Prototype: `ResultsWatch.tsx`
  - Files: `src/components/ready-results/ResultsWatch.tsx`, `tests/unit/components/results-watch.test.tsx`
  - Tests: every 30 s only while visible; on return; other mark: refresh and the text of 5.3; same mark: nothing; failed request: nothing; redirect: login; an old file is gone before the new one is loaded
  - _Requirements: 5.3, 5.6, 6.6_

- [x] 13. Link the page from the dashboard (Sonnet)
  - A card with the icon `results`, which exists already.
  - Design: §8. Prototype: none
  - Files: `src/app/admin/dashboard/page.tsx`, its test
  - Tests: admin has the link, teacher and student do not
  - _Requirements: 1.1_

### Phase 5: Permissions, seed, browser, review

- [x] 14. Test the whole permission table (Opus)
  - Design: §9, §10. Prototype: the last part of `browser.mjs`
  - Files: `tests/integration/ready-results/permissions.test.ts`, `tests/e2e/permissions.spec.ts`
  - Tests: every row and column of §9 on the built site; a deactivated admin; the same answer for every ID; before the release admin is refused at both routes and both pages; no phone or ID number, grade or point in any response
  - _Requirements: 3.3, 4.4, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_

- [x] 15. Extend the development seed (Sonnet)
  - Invented data only. **Needs:** QE 45, ET 25.
  - Design: §13. Prototype: `tests/ready/live-seed.ts`
  - Files: `scripts/dev-seed/ready-results.ts`, `tests/integration/seed-dev{,-data}.test.ts`
  - Tests: a ready midterm with two classes, one with and one without full marks; a ready final corrected after the release; a second run changes nothing
  - _Requirements: 6.9_

- [x] 16. Test the whole way in the browser (Sonnet)
  - Design: §13. Prototype: `tests/ready/browser.mjs`
  - Files: `tests/e2e/ready-results.spec.ts`, `tests/e2e/accessibility.spec.ts`, `playwright.config.ts` (WebKit runs this file too)
  - Tests: at 360 px and desktop width: list, filter, message, copy with and without HTTPS, share window (simulated), file and its name, preview, a change while the page is open, logout in another tab, back button; no request to another site; also in WebKit
  - _Requirements: 1.9, 3.12, 4.10, 4.12, 5.3, 6.6_

- [x] 17. Security review (**a new agent** that wrote none of this; Opus)
  - Skills `permission-review`, `grade-rules-check`. Try to see a name or an answer before the release, to get the file as another role, to bring a question text into a log, to run a command through a question or class name, and to use up the memory. A second look at both kinds of transfer. One failing test and one commit for each problem.
  - Design: §6.1, §9, §10, §12. Files: as found
  - Tests: one for each fixed finding
  - _Requirements: 1.7, 5.2, 5.7, 6.2, 6.4, 6.6, 6.7_

### Phase 6: Final

- [ ] 18. 👤 **YOU**: Read the new Arabic texts
  1. Open the file `src/lib/i18n/messages/ar.ts` and search for `readyResults`.
  2. Read the texts under the comment "not in the requirements", and the four labels of the PDF.
  3. Tell Claude which words to change.
  - _Requirements: 4.1_

- [ ] 19. 👤 **YOU**: Try the messages on your phones, in the Wi-Fi
  - **One session for all phone tests:** `docs/phone-test.md`, steps 26–27. It covers this task.
  - An agent first starts the site for the phone, as in QE 49, and gives you the address.
  1. Open "النتائج الجاهزة" on the Android phone and log in as the test admin.
  2. Open a short message and press "مشاركة في واتساب". Choose a test group and send it. You should see every name on its own line, with its number on the right.
  3. Do the same with a long message. You should see "الرسالة طويلة، فتم نسخها". Paste it in the group.
  4. Do the same on the iPhone.
  - _Requirements: 6.8_

- [ ] 20. 👤 **YOU**: Try the share window and the PDF on your phones, after the hosting
  - Browsers open the share window only with HTTPS, so this does not work in the Wi-Fi. It waits for the hosted site. An agent first makes a file with 200 questions on that server: this tests the Linux build of Typst, its time and its memory.
  1. Open the page of one exam and wait for the file.
  2. Press "مشاركة في واتساب" above the file, choose a test group and send it.
  3. Open the file in WhatsApp. Its name has the subject, exam and year, and the Arabic text is joined.
  4. Share a long message. The share window opens with the whole text.
  5. Do the same on the other phone.
  - _Requirements: 4.9, 6.8_

- [x] 21. Check all 61 criteria, with the one full run (Opus, new agent)
  - `npm run check`, all browser tests, `npm audit`. One row for each criterion: the test that shows it. Say what is not proved. For the deployment guide: the folder `src/lib/ready-results` on the server, native programs and processes allowed, 1.5 GB of free memory for the largest file.
  - Design: §15, §16
  - Files: tests where a criterion has none
  - Tests: everything
  - _Requirements: all_

- [x] 22. Delete the prototype (Sonnet)
  - First check that each of its tests has an equal one in the project.
  - Files: `.kiro/specs/results-publishing/prototype/` (deleted), `design.md`
  - _Requirements: none, cleaning up_

## Later work (2026-12-28)

Work after the plan above, by branches that the project manager reviewed and merged. Each line names the criteria or the design section that describe it. No numbers, so a later task keeps its own.

- [x] `lane/hosting-list`: `npm run check:deployment` makes a small PDF of the answers and looks at the free memory. _`security-operations` 8.1_
- [x] `lane/arabic-search`: the names of a message are sorted with `compareArabic()`. _Design: "Message"_
- [x] `lane/failures`: a program that the system stops (`SIGKILL`) is not the fault of the texts, and admin is told to try again. _Design: §4_
- [x] `lane/small-ux`, `lane/arabic-proof-2`: dates with a time have one form, and "العودة إلى النتائج الجاهزة". _Requirements: 5.4, 5.5_
- [x] `lane/a11y`: the names of the buttons also tell the classes. _`foundation-auth` 3.13_

## Requirements Coverage

Each entry shows a criterion and the tasks that build or test it. Task 21 checks all again and is not counted. The table was written by a script.

| Requirement | Criterion → tasks |
|---|---|
| 1. The Page "النتائج الجاهزة" | 1.1 → 4, 6, 10, 13; 1.2 → 6, 10; 1.3 → 4, 6, 10; 1.4 → 6, 10; 1.5 → 1, 6, 10; 1.6 → 4, 6; 1.7 → 4, 11, 17; 1.8 → 1, 4, 6, 10; 1.9 → 10, 16 |
| 2. Names in the Message | 2.1 → 6; 2.2 → 5; 2.3 → 5, 6; 2.4 → 5; 2.5 → 6; 2.6 → 6; 2.7 → 6; 2.8 → 5, 6; 2.9 → 6 |
| 3. Text and Sharing of the Message | 3.1 → 5; 3.2 → 5; 3.3 → 5, 14; 3.4 → 1, 10; 3.5 → 2, 10; 3.6 → 2; 3.7 → 2; 3.8 → 1, 2; 3.9 → 1, 2; 3.10 → 1, 2; 3.11 → 2; 3.12 → 2, 16 |
| 4. Answers PDF | 4.1 → 7, 8, 18; 4.2 → 7, 8; 4.3 → 1, 7, 8; 4.4 → 7, 8, 14; 4.5 → 7; 4.6 → 3, 7; 4.7 → 1, 7, 9; 4.8 → 7; 4.9 → 7, 20; 4.10 → 3, 8, 16; 4.11 → 10, 11; 4.12 → 3, 11, 16; 4.13 → 11; 4.14 → 1, 2, 11; 4.15 → 1, 9, 11 |
| 5. Always the Current Data | 5.1 → 6, 8; 5.2 → 6, 8, 17; 5.3 → 1, 9, 12, 16; 5.4 → 1, 6, 10; 5.5 → 1, 6, 10; 5.6 → 4, 6, 9, 12; 5.7 → 6, 17 |
| 6. Permissions and Secrecy | 6.1 → 9, 14; 6.2 → 9, 14, 17; 6.3 → 9, 14; 6.4 → 4, 9, 14, 17; 6.5 → 1, 6, 9, 11, 14; 6.6 → 9, 12, 14, 16, 17; 6.7 → 7, 9, 17; 6.8 → 19, 20; 6.9 → 15 |

**Total:** 61 of 61 criteria are covered by at least one task.
