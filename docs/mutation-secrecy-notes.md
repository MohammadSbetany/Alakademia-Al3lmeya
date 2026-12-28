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

