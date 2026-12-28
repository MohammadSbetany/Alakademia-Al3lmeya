# Implementation Plan

## Overview

This plan builds `grades` (spec 8) from [requirements.md](requirements.md) and [design.md](design.md) in small ordered tasks. "§6" is a section of the design. "AS 61" is task 61 of `academic-structure/tasks.md`. "QE" is `question-bank-exams`, "ET" is `exam-taking`, "LA" is `lectures-attendance`.

| Phase | Tasks | Model | Needs from other specs | Needs these phases |
|---|---|---|---|---|
| 1. Database, texts, names | 1-3 | Opus | 1, 2: ET 1. 3: nothing | - |
| 2. Calculation of one grade | 4-6 | Opus | 4: nothing. 5: ET 9 | 6: phase 1 |
| 3. Averages and year situation | 7-8 | Opus | AS 61 | 7: task 4. 8: tasks 6, 7 |
| 4. Views and secrecy | 9-10 | Opus | 10: ET 11 | 2, task 7, task 3 |
| 5. The frame, percentages, admin grade | 11-13 | Opus | AS 61 (`afterCommit`) | 4 |
| 6. The frame in spec 6 | 14 | Opus | QE 18-22 | 5 |
| 7. Activities | 15-16 | 15 Opus, 16 Sonnet | 15: LA 10, 15 (done). 16: LA 11-13 (done); teacher offering page of AS 48 or LA | 5; 16 also task 27 |
| 8. Release and waiting results | 17-19 | Opus | - | 5; task 19 also tasks 14, 15 |
| 9. Automatic results, moves, lists | 20-22 | Opus | 20: AS 61. 21: AS 39, 40 | 5; 22 also phase 8 |
| 10. Semester recitation | 23-24 | 23 Opus, 24 Sonnet | 24: LA 7.5 buttons, AS 48 | 23: tasks 1, 3; 24 also task 27 |
| 11. Pages of the student | 25-26 | Sonnet | 26: AS 49 | 4; 25 also task 23 |
| 12. Pages of teacher and admin | 27-33 | 27 Opus, rest Sonnet | AS 41, 42, 48 | 7 to 10, as each task says |
| 13. Review, seed, speed, browser | 34-38 | 34 Opus (new agent), 35, 37 Opus, 36, 38 Sonnet | QE 45; ET 25; AS 52 | 1 to 12 |
| 14. Final | 39-41 | 👤, Opus, Sonnet | - | all |

**What can run at the same time**

- Tasks 3 and 4 need nothing. They can start now.
- Task 5 with task 1. Task 7 with tasks 5 and 6.
- Task 23 with phases 2 to 9, after tasks 1 and 3.
- Phases 6, 7 (task 15), 8 (tasks 17, 18) and 9 (task 20) after phase 5. They add to different files. Tasks 14, 17 and 20 all touch `effects.ts` or `operations.ts`: merge one at a time.
- Phase 11 with phases 6 to 10.

**How each task runs**

1. One task, then the next. A subagent does one phase. Rules: `docs/agent-rules.md`.
2. **Few tests** (owner, 2026-12-27): run only the tests of what the task adds or changes, and the type check. A task is done when these pass. The whole unit, integration and browser suite runs **once**, in task 40.
3. One local commit per finished task, named "Spec 8, task N: …". Nothing is pushed.
4. If the design or a requirement is wrong, correct it first and say so. Never weaken a test. Adding tables, rows or audit actions to an exact list in an old test is not weakening.
5. Queries are in `src/lib/db/queries/`. All Arabic texts are in `src/lib/i18n/messages/ar.ts`.
6. Every task about grades or results runs the skill `grade-rules-check` before its commit.

**The prototype** was deleted with task 41; Git keeps it, with `earlier-specs.patch`. "Missing:" and "Leave out:" in a task below speak about it.

**Corrections to the design that the tasks include** (correct design.md in the task named):

| # | Problem | Change | Task |
|---|---|---|---|
| C1 | §5.3 puts `withExamEffects()` into `exams/access.ts`. `exams/attempts.ts` (ET 6, student side) imports `access.ts`. Then the start and save of an exam reach `grades/effects` → `grade-facts` → the file that reads `answer_keys`, and also the automatic moves. The secrecy test fails. `access.ts` and `effects.ts` would also import each other | `withExamEffects()` gets its own file `lib/exams/effects.ts`. Only the exam operations of staff import it. `access.ts` imports nothing of grades | 14 |
| C2 | §19 puts `examResultsOf()` beside `examResults()` in `exam-results.ts`. That file reads the correct answers and, by the rule of ET, only `/exams/[id]/page.tsx` of the student side may import it. The pages "علاماتي" and the class page reach it through `grade-facts.ts` | `examResultsOf()` and the SQL of the points go into `lib/db/queries/exam-points.ts`: it returns points, total and `visible`, never a key. It joins `READERS`. The secrecy test lets only the two grade pages of the student reach it, and still not `exam-results.ts`. `examResults()` calls it | 5, 10 |
| C3 | The prototype `automatic.ts` calls `recordYearResultIn(c, { membershipId, … })`. The real one (AS 61) takes `{ memberships: [{ id }], result, confirmed }`; `result: null` withdraws | Call the real signature. No change of spec 2 | 20 |
| C4 | The frame imports `settleStudents()` from `automatic.ts`, which comes only in phase 9 | Task 11 adds `automatic.ts` with an empty `settleStudents()`; task 20 fills it | 11, 20 |
| C5 | The design does not say which file has the query of `/student/grades`. `grade-pages.ts` also has queries of admin | The student queries get their own file `lib/db/queries/student-grades.ts`. Student pages never import `grade-pages.ts` | 9 |
| C6 | The migrations of the prototype are dated 20270501 | `20261227160000_grades` and `20261227160100_grades_rules`, after the two of exam-taking | 1 |
| C8 | `later-specs.ts` reaches the grades now, and `academics/index.ts` reached `later-specs.ts`. So every student page did | `index.ts` leaves out `setNextClass`, the operations of the year 3 recitation and of the year results: `academics/placing.ts` has them. `hasAcademicRecords()` moved to `records.ts`, `canHaveResult()` to `rules.ts`. `actions/auth.ts` and `actions/offerings.ts` import the search cookie directly | 21 |
| C7 | The audit part of `earlier-specs.patch` still has `exam_attempt_continued`, refused by the owner (ET §17) | Leave it out | 3 |

**Marks:** 👤 **YOU** is a step for the project owner.

## Tasks

### Phase 1: Database, texts, names

**Model:** Opus. **Needs:** tasks 1 and 2: ET 1 on `master`, because a decision points to `exam_attempts`. Task 3: nothing, it can start now.

- [x] 1. Add the tables, the two migrations and the constraint tests
  - `pass_mark`, `activities_percentage` (default 20), the two new unique keys, the six new models, then the raw SQL (checks, partial indexes, triggers). Load the skill `supabase-postgres-best-practices` first.
  - Design: §2.1, §2.2, §2.3. Prototype: `prisma/schema.prisma`, `prisma/migrations/`, `tests/grades/constraints.sql`. Missing: the run behind the newest `master`
  - Files: `prisma/schema.prisma`, `prisma/migrations/20261227160000_grades/`, `prisma/migrations/20261227160100_grades_rules/`, `tests/integration/grades/constraints.test.ts`
  - Tests: each forbidden statement is refused; no delete or truncate on the history tables; the migrations apply on an empty database and after exam-taking, with no difference to the schema
  - _Requirements: 2.1, 4.1, 5.8, 15.7_

- [x] 2. Give a new academic year the pass mark of the year before
  - `insertYear` copies `pass_mark` from the year with the latest earlier start; the first one has 60.
  - Design: §2.3, §19 step 1. Prototype: none. Missing: all of it
  - Files: the query file with `insertYear`, `tests/integration/academics/years-subjects.test.ts`
  - Tests: first year 60; copy from the year before, also when years are created out of order
  - _Requirements: 5.8_

- [x] 3. Add the texts, the warnings W46 to W54 and the 16 audit actions
  - `gradesMessages` and `semesterRecitation`; `WarningParams` and `GradeChange`; the names in `AuditAction`. All texts exactly as in §13.
  - Design: §5.2, §13, §14. Prototype: `lib/i18n/messages/grades.ts`, `earlier-specs.patch` (`warnings.ts`, `audit/index.ts`). Leave out: `exam_attempt_continued` (C7)
  - Files: `src/lib/i18n/messages/ar.ts`, `src/lib/academics/warnings.ts`, `src/lib/audit/index.ts`, their tests
  - Tests: each of W46 to W54 gives its text; the exact list of audit actions
  - _Requirements: 1.1, 1.2, 15.1_

### Phase 2: Calculation of one grade

**Model:** Opus. **Needs:** task 4: nothing, it can start now. Task 5: ET 9. Task 6: tasks 1, 4, 5.

- [x] 4. Add the exact numbers, the display and the subject grade
  - `fraction.ts`, `display.ts`, `subject.ts` (types of the facts, grade in use, moved grade, subject grade, list of 7.5). All pure. `index.ts` exports pure functions only.
  - Design: §1, §3.1 to §3.4, §3.6, §3.7, §4. Prototype: these three files, `tests/grades/examples.test.ts`. Missing: `index.ts`
  - Files: `src/lib/grades/{index,fraction,display,subject}.ts`, `tests/unit/grades/subject.test.ts`, `tests/unit/grades/display.test.ts`
  - Tests: the examples of 5.11, exact text; every limit of rounding and input and one step beside it; the order of 3.1 with 0% parts; each rule of a moved grade; a scan test: no rounding outside `display.ts`
  - _Requirements: 3.1, 3.2, 3.4, 3.6, 4.3, 4.4, 4.5, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.11, 6.3, 8.2, 8.3, 8.4_

- [x] 5. Add `examResultsOf()` for a list of students and exams
  - In its own file (C2), from the same SQL as `examResults()`, which calls it.
  - Design: §19 (`exam-taking`). Prototype: the `exam-results.ts` part of `earlier-specs.patch`
  - Files: `src/lib/db/queries/exam-points.ts`, `src/lib/db/queries/exam-results.ts`, `tests/unit/answer-secrecy.test.ts`, `tests/integration/grades/exam-points.test.ts`
  - Tests: same rows as `examResults()`; own makeup open: not visible; the result of ET 9 is unchanged (its tests); the file is in `READERS`
  - _Requirements: 3.3_

- [x] 6. Load the facts of enrollments
  - `loadFacts()`, `loadStudentFacts()`, `loadOfferings()`: a fixed number of queries, old enrollments of a transfer too.
  - Design: §3.2, §3.3. Prototype: `lib/db/queries/grade-facts.ts`. Missing: nothing known
  - Files: `src/lib/db/queries/grade-facts.ts`, `tests/integration/grades/facts.test.ts`
  - Tests: transfer, transfer undone, shared offering, cancelled and demo exam not loaded, the number of queries does not grow with the students
  - _Requirements: 8.1, 8.6, 8.7_

### Phase 3: Averages and year situation

**Model:** Opus. **Needs:** task 4; AS 61 (`LeftOut.semester`); task 8 also task 6.

- [x] 7. Add the averages and the year situation
  - `averages.ts` and `situation.ts`. Pure.
  - Design: §3.5, §8.1. Prototype: these two files
  - Files: `src/lib/grades/averages.ts`, `src/lib/grades/situation.ts`, `tests/unit/grades/averages.test.ts`, `tests/unit/grades/situation.test.ts`
  - Tests: repeat in the same and in another year; repeat not final; a year with one semester; no finished year; single subject of an unstudied year; left-out subject; only semester 1; failed subject of an older year
  - _Requirements: 7.7, 8.8, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.11, 9.12, 10.1, 10.7, 10.8, 10.9, 10.11_

- [x] 8. Compare random students with a second calculation
  - The Python program reads the tables and shares no code. It needs `python3` and `psql`. Its files go to a temporary folder, and it never prints the database address.
  - Design: §3.7, §15. Prototype: `tests/grades/calculation.test.ts`, `random-world.ts`, `school.ts`, `second_calculation.py`
  - Files: `tests/integration/grades/calculation.test.ts`, `tests/integration/grades/helpers/`
  - Tests: several seeds give the same grades and averages; a planted difference is found
  - _Requirements: 5.3_

### Phase 4: Views and secrecy

**Model:** Opus. **Needs:** tasks 3, 6, 7; task 10 also ET 11.

- [x] 9. Add the student view, the staff rows and the student queries
  - `student-view.ts` is the only source for students and returns texts. `staff-view.ts` has a fixed list of fields for a teacher. The queries take the student from the session (C5).
  - Design: §10, §11.1. Prototype: `lib/grades/student-view.ts`, `staff-view.ts`. Missing: the queries
  - Files: `src/lib/grades/student-view.ts`, `src/lib/grades/staff-view.ts`, `src/lib/db/queries/student-grades.ts`, `tests/integration/grades/views.test.ts`
  - Tests: before and after the release of an exam and of the grade; draft additional exam (C1 of §18); 0 for nothing submitted; student who left (C2 of §18); moved; marked "أُضيف بالخطأ"; teacher row has no forbidden field
  - _Requirements: 5.7, 8.5, 8.9, 8.10, 12.3, 12.4, 12.5, 12.7, 13.2, 13.3_

- [x] 10. Extend the secrecy tests
  - The test of §10: hidden data changes four times, the answer of the student stays the same byte for byte. The seven planted mistakes are found. The same for a teacher before a release. Scan: student pages use only `student-view.ts`, and may reach only `exam-points.ts` of the readers (C2). Every later function that returns something to a student joins here.
  - Design: §10, §15. Prototype: `tests/grades/secrecy.test.ts`. Missing: pages that do not exist yet
  - Files: `tests/unit/answer-secrecy.test.ts`, `tests/integration/grades/secrecy.test.ts`
  - Tests: as above
  - _Requirements: 14.5, 14.7_

### Phase 5: The frame, percentages, admin grade

**Model:** Opus. **Needs:** phase 4; AS 61 (`afterCommit`).

- [x] 11. Build the frame `withGradeEffects()` and `lockSubjects()`
  - Change, compare before and after, W49 to W52, roll back without a confirmation, `USED` rows, ended releases, one entry for each student, names of others removed. `settleStudents()` goes to `c.afterCommit` and is empty for now (C4).
  - Design: §5.1, §5.2, §6.1, §6.3, §14. Prototype: `lib/grades/effects.ts`, `lockSubjects` in `operations.ts`
  - Files: `src/lib/grades/effects.ts`, `src/lib/grades/locks.ts`, `src/lib/grades/automatic.ts`, `src/lib/db/queries/grade-changes.ts`, `tests/integration/grades/effects.test.ts`
  - Tests: each warning with and without confirmation; other grades give the dialog again; a failed audit entry saves nothing; no phone, ID number, question or answer in an entry
  - _Requirements: 1.3, 7.2, 7.3, 15.2, 15.5, 15.6_

- [x] 12. Change percentages and the pass mark
  - `changePercentages()`, `changePassMark()`.
  - Design: §7.2, §5.3. Prototype: `operations.ts`, `tests/grades/stories.test.ts`
  - Files: `src/lib/grades/operations.ts`, `tests/integration/grades/percentages.test.ts`
  - Tests: limits of the input; total not 100 is saved; 17 of 20 stays exact after several changes; all classes of the offering; pass mark changes one year only; old page: `staleData`; same values: no entry
  - _Requirements: 2.2, 2.3, 2.4, 2.6, 2.7, 2.8, 2.9, 5.9, 5.10, 15.4_

- [x] 13. Save and remove admin grades
  - `saveAdminGrade()`.
  - Design: §7.3. Prototype: `operations.ts`
  - Files: `src/lib/grades/operations.ts`, `tests/integration/grades/admin-grade.test.ts`
  - Tests: exam not taken; part with 0% refused; enrollment that ended early allowed, mistake refused; removing uses the next source; nothing left ends the release after W51; a teacher is refused
  - _Requirements: 3.5, 3.6, 7.1, 7.3_

### Phase 6: The frame in spec 6

**Model:** Opus. **Needs:** phase 5; QE 18 to 22.

- [x] 14. Put the frame around the ten exam operations
  - `lib/exams/effects.ts` (C1) in place of `stopFor()` in `createExam`, `addQuestions`, `copyQuestions`, `addNewQuestion`, `removeQuestion`, `setPoints`, `correctQuestion`, `cancelExam`, `restoreExam`, `unpublishExam`. `createExam`, `unpublishExam` and `restoreExam` get `confirmed`, also in their actions, and in their dialogs if QE 35 to 38 are built. The audit entry moves into the callback. A correction after the start must still set `exams.corrected_at`.
  - Design: §5.3, §19. Prototype: the `exams/` parts of `earlier-specs.patch`. Missing: actions, dialogs
  - Files: `src/lib/exams/effects.ts`, `operations.ts`, `questions.ts`, `corrections.ts`, `src/app/actions/exams.ts`, `tests/integration/grades/exam-changes.test.ts`, `tests/unit/grades/writes.test.ts`
  - Tests: the exam tests of spec 6 again; "cancelled and restored" expects W31 and W49; for a teacher and a demo exam nothing changes; scan test: `percentage`, `points`, `state`, `version` of exams, `activities_percentage`, `pass_mark` and the grade tables are written only in files that use the frame. §15 says one QE test (W30 after "back to draft") failed without this spec: check it on `master` and report it
  - _Requirements: 2.5, 2.8, 2.10, 7.4_

### Phase 7: Activities

**Needs:** phase 5; LA 10 to 15 (done).

- [x] 15. Save the activities grades, with the route (Opus)
  - `saveActivities()` and `POST /api/offerings/[id]/activities`.
  - Design: §7.4, §11.4, §12. Prototype: `lib/grades/activities.ts`. Missing: the route
  - Files: `src/lib/grades/activities.ts`, `src/app/api/offerings/[id]/activities/route.ts`, `tests/unit/auth/authorization-coverage.test.ts`, `tests/integration/grades/activities.test.ts`
  - Tests: admin and teacher with an open assignment; another or ended teacher; one wrong value saves nothing; empty is no grade; conflict; percentage changed; released student named; 0%; more than 500 students refused; another origin refused
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.7, 4.9, 4.10, 4.11, 4.12, 14.2_

- [x] 16. Build the activities form and its two pages (Sonnet; after task 27)
  - `ActivitiesForm` with `useBulkSave`, `SaveBar` and the leave guard of LA.
  - Design: §11.2, §11.3, §11.5. Prototype: none
  - Files: `src/components/grades/ActivitiesForm.tsx`, `src/app/teacher/offerings/[id]/activities/page.tsx`, `src/app/admin/offerings/[id]/activities/page.tsx`, `tests/integration/grades/pages-activities.test.ts`
  - Tests: all students sorted on one page, search, class filter, "بلا علامة" with its count; released as text; no field at 0%; wrong field marked
  - _Requirements: 4.6, 4.12_

### Phase 8: Release and waiting results

**Model:** Opus. **Needs:** phase 5; task 19 also tasks 14 and 15.

- [x] 17. Release, fill the missing with zero, and end a release
  - `releaseGrades()`, `fillWithZero()`, `endRelease()`.
  - Design: §7.5, §5.3. Prototype: `operations.ts`, `tests/grades/stories.test.ts`
  - Files: `src/lib/grades/operations.ts`, `tests/integration/grades/release.test.ts`
  - Tests: W46, W47, W48; a student taken out; nobody ready; already released: nothing; ready changed since the page: `staleData`; later students; past semester; end a release with W51 and W52; limits of 60 offerings and 1,000 students
  - _Requirements: 6.1, 6.3, 6.4, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 8.8_

- [x] 18. Decide about waiting results
  - `waitingResults()` and `decideResult()`.
  - Design: §4, §7.6. Prototype: `lib/db/queries/grade-lists.ts`, `operations.ts`
  - Files: `src/lib/db/queries/grade-lists.ts`, `src/lib/grades/operations.ts`, `tests/integration/grades/waiting-results.test.ts`
  - Tests: makeup exam and correction after the release keep the final grade; both buttons; a kept result comes back only when it changes; second correction between: `staleData`; the list equals a search over all students
  - _Requirements: 3.7, 7.5, 7.6_

- [x] 19. Test changes of grades at the same time
  - The table of §6.2. Also the makeup and correction cases of QE.
  - Design: §6.2. Prototype: `tests/grades/parallel.test.ts`
  - Files: `tests/integration/grades/parallel.test.ts`
  - Tests: each row of §6.2; without `lockSubjects()` the first rows fail; 200 random changes, no deadlock and every stored grade fits
  - _Requirements: 4.8, 15.8, 15.9_

### Phase 9: Automatic results, moves, lists

**Model:** Opus. **Needs:** phase 5; AS 61; task 21 also AS 39 and 40.

- [x] 20. Record the year results after the commit
  - `settleStudents()` and `settleResults()`: one transaction for each student, locks of §6.1, main class and single subjects, also withdrawing. Call `recordYearResultIn()` with its real input (C3).
  - Design: §8.1, §8.2. Prototype: `lib/grades/automatic.ts`. Missing: a test of a thrown error after the commit
  - Files: `src/lib/grades/automatic.ts`, `tests/integration/grades/automatic-results.test.ts`
  - Tests: release gives ناجح once; a failed or missing subject gives none; single subjects record, change, withdraw; a result of admin is never touched; an error for one student leaves the release and the others; the log has the ID only; a main result does not change after a later grade change
  - _Requirements: 7.8, 7.9, 10.1, 10.11, 10.12, 15.3_

- [x] 21. Move the student, and try again
  - `placeAutomatically()` through `placeStudentIn()`; fill `placeAfter()` in `later-specs.ts`: it adds to `afterCommit` and never runs inside the change.
  - Design: §8.3, §8.4. Prototype: `automatic.ts`. Missing: `placeAfter`
  - Files: `src/lib/grades/automatic.ts`, `src/lib/academics/later-specs.ts`, `tests/integration/grades/automatic-moves.test.ts`
  - Tests: move for years 1 to 3; each reason of §8.3; result by hand and mistake membership are not placed; passed year 3 recitation, new next class and reactivation move the student; a second run does nothing; the secrecy test still passes (`later-specs.ts` now reaches the grades)
  - _Requirements: 10.2, 10.3, 10.4, 10.5, 15.3_

- [x] 22. Add the lists, "إعادة المحاولة" and W53, W54
  - `readyEnrollments()`, `waitingForResult()`, `tryAgain`, and fill `resultWarnings()` in `later-specs.ts`.
  - Design: §8.5, §11.3. Prototype: `grade-lists.ts`. Missing: `tryAgain`, W53, W54
  - Files: `src/lib/db/queries/grade-lists.ts`, `src/lib/grades/automatic.ts`, `src/lib/academics/later-specs.ts`, `src/app/actions/grades.ts`, `tests/integration/grades/lists.test.ts`
  - Tests: the three lists equal a search over all students; a student who reached the situation by leaving a subject is listed; withdrawn automatic result (C6 of §18); W53 and W54 for a main and a single-subject membership
  - _Requirements: 6.2, 10.6, 10.10, 10.12, 13.6_

### Phase 10: Semester recitation

**Needs:** tasks 1 and 3.

- [x] 23. Record, change and configure the semester recitation (Opus)
  - `recordRecitations()`, `changeSemesterRecitation()`, `setRequiredHizb()`, the route, and the query of `hasAcademicRecords` (add to what other specs put there).
  - Design: §9.1, §9.2, §11.4, §12. Prototype: `lib/grades/recitations.ts`. Missing: route, actions, `hasAcademicRecords`
  - Files: `src/lib/grades/recitations.ts`, `src/app/api/classes/[id]/semester-recitations/route.ts`, `src/app/actions/semester-recitations.ts`, `src/lib/academics/later-specs.ts`, `tests/unit/auth/authorization-coverage.test.ts`, `tests/integration/grades/recitations.test.ts`
  - Tests: hizb 1 to 60; no hizb set; future date; one student of another teacher refuses all; two teachers at once; same request again; change and cancel with old values, admin only; class of the semester after a transfer; W16; scan test: no grade or move code reads these tables
  - _Requirements: 8.11, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.8, 11.9, 11.11_

- [x] 24. Build the recitation pages (Sonnet; after task 27)
  - Design: §11.2, §11.3, LA §7.5. Prototype: none
  - Files: `src/app/teacher/offerings/[id]/recitations/page.tsx`, `src/app/admin/recitations/page.tsx`, `src/components/grades/`, `tests/integration/grades/pages-recitations.test.ts`
  - Tests: several students with one button and one date; recorded ones as text; admin changes with a confirmation and sees old values
  - _Requirements: 11.7, 11.9_

### Phase 11: Pages of the student

**Model:** Sonnet. **Needs:** phase 4; task 25 also task 23; task 26 also AS 49.

- [x] 25. Build "علاماتي" and its dashboard link
  - `GradeCard`, `PartsList`. Only `studentPage()` of the student query. Run the skill `arabic-rtl-review`.
  - Design: §11.1, §11.5. Prototype: none
  - Files: `src/app/student/grades/page.tsx` (no `loading.tsx`, design §11.5), `src/components/grades/{GradeCard,PartsList}.tsx`, the student dashboard, `tests/integration/grades/pages-student.test.ts`
  - Tests: overall with its years and the text without a finished year; newest first; "إعادة" and "نتائج سابقة"; no grades; recitation or "لم يُسجَّل بعد"; 360 px; the secrecy test includes the page
  - _Requirements: 9.10, 9.11, 11.10, 12.1, 12.2, 12.3, 12.4, 12.5, 12.8_

- [x] 26. Show the grades on the class page of the student
  - Design: §11.1. Prototype: none
  - Files: `src/app/student/classes/[id]/page.tsx`, `src/lib/db/queries/student-grades.ts`, `tests/integration/grades/pages-student.test.ts`
  - Tests: the grade of that class, also after a repeat; moved text; another student's class
  - _Requirements: 12.6, 14.3_

### Phase 12: Pages of teacher and admin

**Needs:** as each task says. Pages in pages of 20, "لا توجد نتائج", "الصفحة غير موجودة" (13.7). Run `arabic-rtl-review` and `permission-review`.

- [x] 27. Add the page queries of staff (Opus)
  - Offering rows for teacher and admin, history of one enrollment, release page, recitation pages. The open assignment is inside each query of a teacher.
  - Design: §11.2, §11.3, §12. Prototype: none (`grade-pages.ts` was not built). **Needs:** phase 4
  - Files: `src/lib/db/queries/grade-pages.ts`, `tests/integration/grades/page-queries.test.ts`
  - Tests: teacher without or with an ended assignment gets nothing; no hidden field in a teacher row; admin also sees students who left; wrong ID; no phone or ID number
  - _Requirements: 13.1, 13.3, 13.4, 13.5, 14.3, 14.4_

- [x] 28. Build the grades of an offering for admin, and the percentages page (Sonnet)
  - `GradesTable`, `PercentagesForm`, `GradeChanges` inside `WarningDialog`. **Needs:** tasks 12, 27
  - Design: §11.3, §11.5
  - Files: `src/app/admin/offerings/[id]/page.tsx`, `.../percentages/page.tsx`, `src/components/grades/`, `src/app/actions/grades.ts`, `tests/integration/grades/pages-admin.test.ts`
  - Tests: total while typing; the line of 2.4; old and new grade in the dialog; source of each grade
  - _Requirements: 1.3, 2.2, 2.4, 5.7, 13.4_

- [x] 29. Show the grades on the offering page of the teacher (Sonnet)
  - **Needs:** tasks 23, 27; AS 48 or the offering page of LA
  - Design: §11.2
  - Files: `src/app/teacher/offerings/[id]/page.tsx`, `tests/integration/grades/pages-teacher.test.ts`
  - Tests: parts, partial grade, "صادرة", recitation; exam grades only after the release of results; "منقولة" without the class
  - _Requirements: 8.5, 13.1, 13.2_

- [x] 30. Build the page of one student in one offering (Sonnet)
  - **Needs:** tasks 13, 17, 27
  - Design: §11.3
  - Files: `src/app/admin/grades/enrollments/[id]/page.tsx`, `src/app/actions/grades.ts`, `tests/integration/grades/pages-admin.test.ts`
  - Tests: source, person, time and earlier values; admin grade in and out; "إلغاء الإصدار"
  - _Requirements: 3.5, 3.6, 6.10, 7.1, 13.4_

- [x] 31. Build the release page (Sonnet)
  - `ReleaseList`, the confirmation of 6.1, a waiting state, skeleton (design §11.5). **Needs:** tasks 17, 22, 27
  - Design: §11.3, §11.4, §11.5
  - Files: `src/app/admin/grades/release/page.tsx`, `src/components/grades/ReleaseList.tsx`, `src/app/actions/grade-release.ts`, `tests/integration/grades/pages-release.test.ts`
  - Tests: filters keep the choices; three numbers; missing parts; fill with zero; several offerings in one action
  - _Requirements: 6.1, 6.2, 6.4, 6.5, 6.6, 6.7_

- [x] 32. Build the two decision lists, and add to the pages of spec 2 (Sonnet)
  - "نتائج امتحانات بانتظار القرار", "طلاب بانتظار قرار الإدارة"; grades on the results page of a class (AS 41); warning texts and "إعادة المحاولة" on the waiting list (AS 42), with `stoppedMoves()` of `automatic.ts` for the 20 shown, called by the page itself (C8). **Needs:** tasks 18, 22; AS 41, 42
  - Design: §8.3, §8.5, §11.3
  - Files: `src/app/admin/grades/{results,decisions}/page.tsx`, `src/app/admin/classes/[id]/results/page.tsx`, `src/app/admin/waiting/page.tsx`, `tests/integration/grades/pages-lists.test.ts`
  - Tests: both buttons; each stop reason with its text; W53 and W54 in the dialog
  - _Requirements: 7.5, 10.3, 10.6, 10.10, 13.7_

- [x] 33. Add to the student page of admin, the year form and the dashboard (Sonnet)
  - All grades, averages, older results and recitations; the pass mark field; three numbers with links in their own `Suspense` part. **Needs:** tasks 12, 22, 23, 27
  - Design: §11.3
  - Files: `src/app/admin/students/[id]/page.tsx`, `src/app/admin/academic-years/[id]/edit/` (the year form), `src/app/admin/dashboard/page.tsx`, `src/components/layout/Navigation.tsx`, `tests/integration/grades/pages-admin.test.ts`
  - Tests: the numbers equal the lists; pass mark with W50 and W52; navigation
  - _Requirements: 5.10, 13.5, 13.6, 13.7_

### Phase 13: Review, seed, speed, browser

**Needs:** phases 1 to 12.

- [x] 34. Security review (**a new agent** that wrote none of this; Opus)
  - Skills `grade-rules-check`, `permission-review`. Try to get a hidden grade or an answer key as student or teacher, to change a grade without the frame, and to make two requests break a release. Fix or report each finding.
  - Design: §10, §12. Files: as found
  - Tests: one test for each fixed finding
  - _Requirements: 14.1, 14.2, 14.5, 14.7, 15.6, 15.8_

- [x] 35. Test the whole permission table (Opus)
  - Design: §12, §15
  - Files: `tests/integration/grades/permissions.test.ts`
  - Tests: every row and column of §12, with IDs of others and wrong IDs; ended assignment with the next request; visitor and deactivated; identity only from the session
  - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.6, 14.7_

- [x] 36. Extend the development seed (Sonnet)
  - **Needs:** QE 45, ET 25, AS 52. Invented data only.
  - Design: §15 (Seed)
  - Files: the seed files, their test
  - Tests: every case of §15 exists; a second run changes nothing
  - _Requirements: 15.10_

- [x] 37. Measure the speed with 1,000 students (Opus)
  - Design: §15, §19 (risks). Prototype: `tests/grades/speed.test.ts`
  - Files: `scripts/measure-grades.ts`, `scripts/measure-grades-data.ts` (`npm run measure:grades`, not a test of the normal run)
  - Tests: pages of student and offering, percentages, a large release, the three lists; report the times, and run `ANALYZE` first
  - _Requirements: 13.7_

- [x] 38. Test the whole way in the browser, at 360 px (Sonnet)
  - Teacher enters activities, a conflict, lost connection; admin releases with W47; student sees the grade; correction with the dialog of 1.3; student moves up.
  - Design: §15
  - Files: `tests/e2e/grades.spec.ts`
  - Tests: as above
  - _Requirements: 4.7, 6.8, 7.2, 10.2, 12.1_

### Phase 14: Final

- [ ] 39. 👤 **YOU**: Read the new Arabic texts
  - First an agent copies the 29 texts marked `// N` in §13, each with the place where it shows. Also say yes or no to C4 to C6 of §18, the three that admin will notice.
  - Design: §13, §18. Files: `src/lib/i18n/messages/ar.ts` for corrections
  - _Requirements: 1.2, 12.7_

- [x] 40. Check all 141 criteria, with the one full run (Opus)
  - One row per criterion: the test or the check that shows it. Then the whole unit, integration and browser suite, once. Update `docs/progress.md`.
  - Design: §16, §17
  - Files: tests where a criterion has none
  - Tests: the full run
  - _Requirements: 15.10_

- [x] 41. Delete the prototype (Sonnet)
  - Keep what spec 9 needs written in §17. Remove `prototype/` and the links to it.
  - Files: `.kiro/specs/grades/`
  - _Requirements: none_

## Later work (2026-12-28)

Work after the plan above, by branches that the project manager reviewed and merged. Each line names the criteria or the design section that describe it. No numbers, so a later task keeps its own. `lane/mut-grades` and `lane/mut-access` added only tests.

- [x] `lane/fix-grades`: W56 for an exam that is still a draft at the release; no "علامة جزئية" before the first final grade; the released activities grade has one decimal in its form too. _Requirements: 6.4, 9.6, 9.7, W56 in the table of warnings_
- [x] `lane/fix-academics`: the summary "نتائج السنة" after a release that ends the year, and each reason of the waiting list once. _Requirements: 10.3, 10.13; design §8_
- [x] `lane/speed-grades`: automatic results and moves in groups of 50, one read of the grades for a result by hand, `jit = off`, `npm run measure:grades` (task 37). _Design: D9, §8, §15_
- [x] `lane/time-edges`: an exam that ends at 00:00 ended on the day before; a recitation that waited is saved with the time after the wait. _Requirements: 3.2; `academic-structure` design §6.1, rule 6_
- [x] `lane/small-ux`: the page "ملخص آخر إصدار" (`/admin/grades/release/last`). _Requirements: 10.13; design §11_
- [x] `lane/big-data`: the release page has 10 offerings a page; the waiting results look only at corrections that change points. _Requirements: 13.7; design §4, §11_
- [x] `lane/races`: the audit entry of a second release has the present grade, and a final grade that a correction changes while the student is out of the class has its entry (`subject_grade_recalculated`). _Design: §5_
- [x] `lane/arabic-words`: the words that the owner chose, `docs/arabic-wording-questions.md`, questions 11, 15, 16, 17, 19, 21, 24. _Requirements: W47, W50, W51; 11.5, 11.10_
