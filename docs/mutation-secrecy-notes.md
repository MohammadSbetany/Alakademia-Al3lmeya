# Breaking the secrecy and privacy rules on purpose: notes

Work in progress of branch `lane/mut-secrecy` (start: `e5ff7e76`). No break is ever committed.

- The breaks are in `scripts/mutation-secrecy/b*.py`: id, group (1 to 6), what the break does, the edits, and the test files of each stage.
- `scripts/mutation-secrecy/run.py <batch>` makes one break, runs its tests, writes one line to `results.txt` and undoes the break.
- `results.txt`: id | group | file:line | break | caught by (first failing test) or NOT CAUGHT | seconds.
- Groups: 1 answers and grades before the release, 2 no preview and only a confirmation, 3 practice, 4 ID number, phone, logs and audit entries, 5 what a teacher and a student see, 6 session cookie and tokens.

## Not caught: what I decided

(filled while working)
