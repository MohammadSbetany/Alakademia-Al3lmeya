# Final security review, part 4: audit log and logs (notes, unfinished)

Branch `lane/sec-audit`. Stopped early on 2026-12-28 because the computer was turned off. The project manager decides whether this file stays.

## Problems found and fixed

| Seriousness | Problem | Commit |
|---|---|---|
| Medium (hosting) | `check:deployment` said "good" while `auto_explain` wrote phone numbers and other values into the PostgreSQL log, also with `log_error_verbosity = terse`. The plan repeats the values even with `auto_explain.log_parameter_max_length = 0`. The check now wants `auto_explain.log_min_duration = -1` or the module not loaded | b8f5383a |
| Low | An ID number that admin types in groups (`123 456 789`, `٩٨٧-٦٥٤-٣٢١`) into a reason or a name stayed in the audit entry. Now hidden like 7 digits in a row (academic-structure 21.5 and its design updated) | 3328d8c6 |

No change of history without an audit entry was found, and no entry without a change.

## New tests

- `tests/integration/setup/audit-probe.ts` and `npm run test:audit-probe` (`TEST_AUDIT_PROBE=1`): database triggers note what every transaction of the site changes. After each test file: every change of a table with history has an audit entry in the same transaction, and no entry is alone. Commits b9ebb8bb, c71a648a. Proved by `tests/integration/audit-probe.test.ts` (7 tests).
- `tests/integration/built-clean-records.test.ts` (14 tests, commit bbadbfe2): the dev seed, then work of admin, teacher and student on the built site as the app role, on a private cluster with `log_statement = all`. Then it searches the site output, the PostgreSQL log and the audit table for ID numbers, HMAC values, phone numbers, answers, question texts and reports; checks the form of every audit entry; the probe; time, user and address of every entry; and that no file in `src/` reads the audit log (point 5: no page shows it).
- `check-deployment.test.ts`: one new test (auto_explain). The file: 38 passed.

## Probe runs (operation tests with `TEST_AUDIT_PROBE=1`)

76 files of academics, accounts, login, exams, exam taking, question bank, import, practice, grades, lectures, books: about 1550 tests passed, no real finding. 8 files failed only because the test saved its own rows through `runChange()`, or built its own database: the probe was corrected (c71a648a) and these files passed again (9 files, 121 tests).

`tests/integration/rate-limit.test.ts` > "check exactly 200 of 260 for one IP, with one lock" failed by time (`auth.busy`), alone, with and without the probe, at load 17 to 25. I did not change this code. Run it again on a quiet computer.

Not run with the probe: the other test files on the built site (permission matrices, routes of books, import, practice, lectures). The full `npm run test:audit-probe` was never run.

## Audit events ("Audit Logging" in `.kiro/steering/security.md`)

Every event is proved by three things together: its own operation tests name the action (every one of the about 95 actions of `src/lib/audit/index.ts` is named in a test), the probe run of its area, and the lasting test where marked with *.

| Event | Paths | Actions | Probe group |
|---|---|---|---|
| Failed login | login action, `rate-limit.ts` | `login_failed`*, `login_rate_limited` | login |
| Account deactivation | account actions, `changeAccount()` | `account_deactivated`*, `account_reactivated`*, created*, edited* | accounts |
| Grade changes after release | `withGradeEffects` | grade and decision actions, `subject_grade_released` | grades |
| Attendance | route `/api/lectures/[id]/attendance` | `attendance_recorded`*, `_changed`, `_cleared` | lectures |
| Lectures | lecture actions | `lecture_created`*, updated, closed, restored | lectures |
| Books | upload routes, book actions | book edition and file actions | books |
| Exam percentage after release | `updateExam` + `withExamEffects` | `exam_updated` with warnings | exams, grades |
| Enrollment, leaving, removal, transfer | class and offering actions, automatic moves | `class_student_*` (`_left`*), `enrollment_*` | academics |
| Teacher assignment | assignment actions | `teacher_assigned`, `teacher_removed` | academics |
| Year results | admin action and automatic results | `year_result_recorded`, withdrawn | academics, grades |
| Questions, imports, exams, corrections, makeups | question bank, import, exam actions | `question_created`*, `question_updated`*, `exam_*` (`exam_cancelled`* with W31), `question_reported`* | exams |
| Admin continues after a warning | about 45 places with `unconfirmed`/`withExamEffects`/`withGradeEffects` | `warnings` inside the entry of the change | all |
| Commands | `create-admin`, `seed:prod`, `add-secret`, `end-sessions`, `restore` | entry in the same transaction, without user and address | read in the code, own tests |

Entries of the site have time, user and address (lasting test). Entries of automatic changes and commands have no address, and no user.

## Checked and found right

- Safe: the app role has only INSERT on `audit_logs`; the triggers refuse UPDATE, DELETE and TRUNCATE also for the owner; deletes in the code only on the six temporary tables; cascades only from users to sessions, import previews and reading positions, and from book uploads to their parts. Proved before by `operations/rights.test.ts`, `audit-log.test.ts`, `restore.test.ts`, `deploy-database.test.ts`.
- Clean: the builders of audit `details` hold IDs, dates, numbers, fixed words, names of classes, subjects and exams, and the reason (numbers hidden). Entries of questions, exams, reports and makeup requests hold only IDs. No `console.*` with values; errors go through `describeError`. The request log and the error pages of the built site hold nothing (lasting test, with two database errors).
- PostgreSQL log: with `terse`, a logged statement has `$1` and no values, and DETAIL lines (duplicate key, failing row) are hidden. Proved by the lasting test with `log_statement = all` and `log_min_duration_statement = 0`.

## Known and left so

- With `terse`, the first line of an error can still repeat a value of a cast (`invalid input syntax for type uuid: "…"`). The site casts only checked IDs, dates and numbers, and sends everything as parameters.
- `users` has no trigger against DELETE or TRUNCATE. The app role has no DELETE right, but the owner role could delete an account without dependent rows. Recommended: a trigger in a later migration.
- The app role can insert an audit entry with any time and user. It cannot be prevented without breaking the restore.
- `dev-seed`, `phone-test-data` and `measure-exam-data` insert users without audit entries. They refuse a database that is not local and not named for development or tests.
- One `login_rate_limited` entry for each lock; attempts refused during the lock write no further entry (by design).

## Left to do

1. `docs/deployment.md`, step 2: say that `auto_explain` must not be loaded, and add `ALTER SYSTEM SET log_parameter_max_length = 0;` as a second protection. `docs/security-plan.md` ("Before hosting", line about terse): the same. A short paragraph in `.kiro/specs/security-operations/design.md` (and requirement 8.6) about the new point of the check.
2. Run the built-site test files, and once the full `npm run test:audit-probe`, with the probe.
3. `rate-limit.test.ts` again on a quiet computer.
4. Cleanup, if the restart did not do it: databases `alakademia_test_lane_sec_audit_*` on the local PostgreSQL.
