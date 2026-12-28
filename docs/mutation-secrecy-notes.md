# Breaking the secrecy and privacy rules on purpose: notes

Work in progress of branch `lane/mut-secrecy` (start: `e5ff7e76`). No break is ever committed.

- The breaks are in `scripts/mutation-secrecy/b*.py`: id, group (1 to 6), what the break does, the edits, and the test files of each stage.
- `scripts/mutation-secrecy/run.py <batch>` makes one break in a plain copy outside Git (`scratchpad/mut-secrecy-play`), runs its tests there, writes one line to `results.txt` and copies the original file back. The worktree of the branch never holds a break (since the stop of 2026-12-28).
- `results.txt`: id | group | file:line | break | caught by (first failing test) or NOT CAUGHT | seconds.
- Groups: 1 answers and grades before the release, 2 no preview and only a confirmation, 3 practice, 4 ID number, phone, logs and audit entries, 5 what a teacher and a student see, 6 session cookie and tokens.

## Not caught: what I decided

| Break | Decision |
|---|---|
| 1.13 `shownGrade()` returns `without` also when it is not shown | Opens nothing: `resultNow(e, part, shownGrade)` only returns grades with `shown: true` (a result, a zero, or a moved grade that comes from `shownGrade()` itself). The check is a second guard. No test, code stays |
| 2.03 the page of a cancelled exam still gets the questions | Opens something: after admin cancels an exam, a page that is opened in a running attempt got the questions again. New test in `tests/integration/exam-taking/save.test.ts` ("a cancelled exam gives a page that is opened now no questions") |

| 2.07 the page of the attempt reads the questions on the server | Opens something (the HTML of the page and the back button hold the questions). New test in `tests/integration/exam-taking/exam-page.test.ts` |
| 4.17 the log keeps the stack of an error whose message was changed after the stack was read | Opens something (the old message, with a value, is in the stack). New lines in `tests/unit/security/log-error.test.ts` |
| 4.43 the audit entry of a new admin has the phone number | Opens something. `tests/integration/create-admin.test.ts` and `seed-prod.test.ts` now compare the whole details |
| 5.07 `attemptStudent()` gives more than name and class | Opens something for a teacher. `tests/integration/exam-taking/staff.test.ts` compares the keys |
| 5.18 `semesterResults()` selects `recordedById` | Opens nothing alone: both readers in `grade-pages.ts` copy named fields. Together with a reader that gives the whole row (5.25) a test notices. No test, code stays |
| 6.19 the proxy logs the address and cookies of a refused form | Opens something. New test in `tests/unit/security/proxy-limit.test.ts` (the exact log line). `built-bad-requests.test.ts` would notice too, but needs a build |
| 1.24 no `Cache-Control: private, no-store` from the proxy | Only tests of the built site noticed. New test in `tests/unit/security/proxy-limit.test.ts` |
| 3.12 practice picks exam questions first | Opens something (a student learns which questions are in exams). Only the built site noticed by chance. New test in `tests/integration/practice/create.test.ts` (30 picks, every question comes) |
| 3.14 the answer to a report has the bank ID | Opens something. `tests/integration/practice/reports.test.ts` now checks the answer |
| 4.36 the log is not protected in production | Opens something. New test in `tests/unit/security/log-error.test.ts` (`protectLog()`) |
| 4.39 a request error logs the address | Opens something. New test in `tests/integration/log-error.test.ts` |
| 1.33 `studentResult()` without the check for a running attempt | Opens nothing: a result is visible only after the end of the exam and of the own makeup exam, and `moveDeadlines()` ends a running attempt at the new end when admin changes one. A released exam starts no new attempt without a makeup exam. The check is a second guard. No test, code stays |

## Tests that I did not run

The copy in which the breaks are made has no build. So nothing of `**/built-*`, "the built site" in `practice/route.test.ts`, "the start of the built site" in `operations/start-checks.test.ts`, `operations/check-deployment.test.ts`, `unit/layout` and `unit/config` ran with a break.
