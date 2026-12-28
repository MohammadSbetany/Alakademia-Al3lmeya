# Breaking the permission checks on purpose: notes

Work in progress of branch `lane/mut-access` (start: `082b2717`). It was stopped early. No break was ever committed.

- 88 checks broken one at a time: 76 caught, 12 not caught at first, 3 of these are covered now.
- No real hole found so far.
- "Caught" means that a test failed. Only a few of the failures were read. The computer was very busy, so a test can also have failed by time.

## Not caught

| Break | State |
|---|---|
| P6-moves-student, P9-list-owner, P10-list-subjects | Covered now in `tests/integration/practice/state.test.ts`. Each was seen to fail with its break and to pass without it |
| S10-activeAdmin-role | Seems only defence in depth: the role of an account cannot change |
| E2-lockAttempt-owner | Defence in depth: `findOwnAttempt()` comes first. Both broken together (E1b) are caught |
| P17-byStudent-role | Defence in depth: the action and the route check the role too |
| E16-route-roles | Seems defence in depth: `startAttempt()` and `enter()` check the role (E8 is caught) |
| G4-open-mistake | Seems defence in depth: marking a mistake also ends the enrollment. Not proved |
| G6-teacherGrades-offering, G8-activitiesPage | Seems defence in depth: `findHead()` asks for the assignment first. Not proved |
| G7-teacherGrades-other-offering | **Open.** Teacher grades of the students from another offering of the same teacher. Look at it, probably write a test |
| O4-moves-mistake | **Open.** A student keeps the exams of a class that was a mistake, after a move. Probably write a test in `own-exams.test.ts` |

## Not reached

- `b1.py` (student exams, results, staff view of attempts, release): 50 left: O5-draft, O6-cancelled, O7-makeup-of-other, O8-makeup-withdrawn, O9-running-of-other, O10-here-of-other, O11-last-of-other, O12-attempt-of-other-opens, O13-came-later, O14-left-earlier, O15-canStart-enrolled, O16-canStart-released, O17-canStart-here, O18-running-list-owner, O19-openexams-cancelled-running, O20-openexams-makeup-after-release, R1-ownExam-in-result, R2-visible, R3-running, R4-page-visible, R4b-page-and-query-visible, R5-page-intro-early, R6-page-role, R7-page-ownexam, T1-taughtBy-teacher, T2-taughtBy-ended, T3-studentsOf, T4-people-left, T5-people-mistake, T6-attempts-counts, T7-attempts-taught, T8-attempts-left, T9-attempts-mistake, T10-removed-admin-only, T11-asking-role, T12-intro-list, T13-intro-attempt, T14-record, T15-intro-page, T16-attemptStudent-person, M1-request-role, M2-request-enrolled, M3-request-changed, L1-24h, L2-before-end, L3-open-makeup, L4-undecided, L5-cancelled, L6-own-makeup, L7-points-visible
- `b2.py` (question bank, exams of staff): 47 left: Q13-bankRows, Q14-findBankQuestion, Q15-findVersions, Q16-randomQuestions, Q17-mayUseBank, Q18-mayUseBank-role, Q19-create-first, Q20-create-second, Q21-edit-first, Q22-edit-second, Q23-hide-own, Q24-hide-second, Q25-wrong-id-teacher, X1-openExam-teacher, X2-openExam-adminOnly, X3-openExam-role, X4-openExam-first, X5-openExam-second, X6-create-type, X7-create-taught, X8-create-second, X9-dates, X10-unpublish-final, X11-cancel-official, X12-restore, X13-copy-from, X14-grant-makeup, X15-openMakeup-role, X15b-openMakeup-both, X16-reject-role, X17-list-mayOpen, X18-findExam-mayOpen, X19-questionsOf, X20-questions-removed, X21-makeups-mayOpen, X22-makeups-withdrawn, X23-makeups-admin-fields, X24-copy-target, X25-copy-sources, X26-makeupStudents, X27-findRequests, X28-makeupRequests, X29-countRequests, X30-choices-subjects, X31-choices-role, X32-random-locked, X33-toFill-teacher-locked
- `b3.py` (grades, academics, lectures, books, ready results, import): 94 left: G10-act-role, G11-act-first, G12-act-second, G13-act-enrollments, G14-hizb-role, G15-recite-role, G16-recite-all-students, G17-recite-second, G18-recite-change-role, G19-taughtIn-teacher, G20-taughtIn-ended, G21-taughtIn-semester, G22-taughtIn-left, G23-taughtIn-mistake, G24-adminOnly, G25-automatic-role, G26-student-mistake, G27-student-activities, G28-student-shown, G29-student-missing-left, G30-student-draft, G31-shownGrade, G32-recitation-mistake, G33-teacherRow-left, G34-teacherRow-hidden, A1-taughtNow-teacher, A2-taughtNow-ended, A3-findTaughtOffering, A4-hasTaught-student, A5-hasTaught-left, A6-hasTaught-teacher, A7-taughtSubjects-teacher, A8-periods-mistake, A9-periods-moves-mistake, A10-teachesSubject-ended, A11-teachesSubject-teacher, A12-lists-taughtBy-teacher, A13-lists-taughtBy-ended, A14-list-findTaughtOffering, A15-taughtStudents, A16-inOffering-left, A17-taughtStudent-id, A18-recite-teaches, A19-recite-role, A20-recite-passed, A21-openEntry-role, A22-undo-role, A23-mistake-role, A24-class-offerings-mistake, A25-subjectsByClass-mistake, A26-wasThere, C1-taughtBy-teacher, C2-taughtBy-ended, C3-taughtBy-mistake, C4-teaches-teacher, C5-teaches-ended, C6-counts-teacher, C7-taughtStudent-teacher, C8-taughtStudent-left, C9-studentIn-teacher, C10-studentIn-left, C11-studentLectures-list, C12-studentLectures-mistake, C13-studentLectures-until, C14-enrollment-of-other, C15-lock-teacher, C16-lock-ended, C17-lock-mistake, C18-lock-second, C19-save-role, C20-save-teacher, C21-save-others, C22-day-ended, C23-view-cancelled, C24-offering-lectures, K1-allowed, K2-allowed-edition, K3-allowed-subject, K4-upload-role, K5-file-edition, K6-file-hidden, K7-file-old, K8-places-role, K9-reader-hidden, K10-fileBook-role, K11-position-edition, I3-preview-admin, I4-place-admin, Z1-ready-list, Z2-ready-official, Z3-answers-released, Z4-choices-released, I1-import-role, I2-hide-role
- `b4.py` (login, sessions, own grades, origin, book files): 20 left: N1-login-inactive, N2-login-phone-only, N3-user-with-phone, N4-account-raw-last4, N5-exceptToken, N6-last4-in-class, D1-gradesInClass-mistake, D2-facts-student, D3-own-recitations, D4-own-recitations-cancelled, D5-ownRequest-student, D6-ownRequest-cancelled, D7-gradesInClass-later-mistake, D8-shownMembership-mistake, D9-questions-dropped, H1-origin, H2-page-count, H3-page-access, H4-download-access, H5-answers-second-auth
- Wider role lists (a wrong role let through at all 189 places): only started, no result. In the unfinished TEACHER run, no test had tried a
  teacher yet at `student/practice/[id]`, its `result` page, `admin/ready-results/[examId]`, `offeringChoicesAction` and `searchTeachersAction`.

## How to go on

The scripts are in `scripts/mutation-access/`. They were written for a scratchpad: change the path `S` in them, and give the files their old names
(`mut-access-<name>`). They expect the worktree in `wt/mut-access` and copies of it in `mut-access-w1` to `-w4` (with `node_modules`, **without `.git`**).
Breaks are applied only in the copies.

- `run.py <copy> <breaks file>`: one break after the other. It skips those that are in `results.txt`. `--check` only looks for the texts to replace.
- `prove.py <breaks file> <break> <vitest args>`: shows that a new test of the worktree fails with the break (uses copy 4).
- `roles.py apply|restore <copy>`, then `npm run build` in the copy, then `roles-run.sh`: the wider role lists.
- The copies had a test order "shortest first" in `vitest.config.ts`, from `durations.json`. Without it a break takes much longer.
- `run.py` leaves out the `built-*` tests, `practice/route`, and the speed, backfill, random and constraints tests. Tests that start the built site
  (`grades/permissions`) use the build in the copy, so they do not see a break without a new build.
- The branches changed `src` after the start, so run `--check` first.


## State at the stop of 2026-12-28

- 262 breaks tried: 218 caught by a test that existed, 44 not caught at first.
- Of those not caught, covered now with a new test, each seen to fail with its break (17): P6-moves-student, P9-list-owner, P10-list-subjects, O4-moves-mistake, G7-teacherGrades-other-offering, O5-draft, G12-act-second, G17-recite-second, G21-taughtIn-semester, T16-attemptStudent-person, G32-recitation-mistake, X5-openExam-second, X8-create-second, M3-request-changed, D3-own-recitations, M2-request-enrolled, D7-gradesInClass-later-mistake.
- The others not caught: S10-activeAdmin-role, E2-lockAttempt-owner, P17-byStudent-role, G4-open-mistake, G6-teacherGrades-offering, E16-route-roles, G8-activitiesPage, G10-act-role, G11-act-first, R3-running, G15-recite-role, R4-page-visible, G23-taughtIn-mistake, T9-attempts-mistake, T11-asking-role, G24-adminOnly, T14-record, X3-openExam-role, T15-intro-page, D1-gradesInClass-mistake, M1-request-role, V9-outcome-by-admin, A19-recite-role, V11-outcome-mistake, A22-undo-role, A23-mistake-role, X14-grant-makeup. Looked at so far: another check stands behind it, or only a number for admin (V9, V11). Not looked at yet: those that came after D7.
- Role lists widened at the 189 places (TEACHER, STUDENT, ADMIN): done. With the role checks of the actions and of the operations both broken (TEACHER), every row of the tables of exams, grades and practice failed.
- No real hole found. `src` has no change of this branch.
- Left (49): X15-openMakeup-role, X15b-openMakeup-both, X16-reject-role, X17-list-mayOpen, X18-findExam-mayOpen, X19-questionsOf, X20-questions-removed, X21-makeups-mayOpen, X22-makeups-withdrawn, X23-makeups-admin-fields, X24-copy-target, X25-copy-sources, X26-makeupStudents, A24-class-offerings-mistake, A25-subjectsByClass-mistake, A26-wasThere, C1-taughtBy-teacher, C2-taughtBy-ended, C3-taughtBy-mistake, C4-teaches-teacher, C5-teaches-ended, C6-counts-teacher, C7-taughtStudent-teacher, C8-taughtStudent-left, C9-studentIn-teacher, C10-studentIn-left, C11-studentLectures-list, C12-studentLectures-mistake, C13-studentLectures-until, C14-enrollment-of-other, C15-lock-teacher, C16-lock-ended, C17-lock-mistake, C18-lock-second, C19-save-role, C20-save-teacher, C21-save-others, C22-day-ended, C23-view-cancelled, C24-offering-lectures, K1-allowed, K2-allowed-edition, K3-allowed-subject, K4-upload-role, K5-file-edition, K6-file-hidden, K7-file-old, K8-places-role, H5-answers-second-auth.
- Then: the reasons of the caught ones since T1 (mut-access-reasons.py; a wrong reason is marked WRONG-REASON in the results), remove this file and scripts/mutation-access, stop the private PostgreSQL (port 13220, folder mut-access-pg in the scratchpad), delete the copies mut-access-w1 to w6.
