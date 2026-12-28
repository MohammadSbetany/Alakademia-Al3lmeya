# Implementation Plan

**Status:** written 2026-12-27, approved by the project manager 2026-12-27.

## Overview

This plan builds `security-operations` (spec 11) from [requirements.md](requirements.md) and [design.md](design.md) in small ordered tasks. "§6.3" is a section of the design. "FA", "AS", "BL" and "ET" are `foundation-auth`, `academic-structure`, `books-library` and `exam-taking`.

| Phase | Tasks | Model | Needs from other specs | Needs these phases |
|---|---|---|---|---|
| 1. Limit | 1-4 | Opus | ET 5.8 (the exam routes) | - |
| 2. Database: tables, rights, cleanup | 5-9 | Opus | All migrations of the joined branch | - |
| 3. Checks at the start, health, alarms | 10-13 | Opus, task 13 Sonnet | - | 2; task 10 also 1 |
| 4. Backup and restore | 14-17 | Opus | BL (storage, `splitPages`) | 2 |
| 5. Keys and sessions | 18-19 | Opus | - | 2 |
| 6. Deployment commands and documents | 20-23 | 20-21 Opus, 22-23 Sonnet | ET (attempts) | 3, 4, 5 |
| 7. Review and final check | 24-27 | Opus (new agents) | All specs built | all |

Phases 1 and 2 can run at the same time. So can 4 and 5, after 2.

**When:** phase 2 is best after all other specs are joined, because the list of rights needs every table. It can start earlier: the exact list in the test then fails for each new table until it is added.

**How each task runs**

1. One task, then the next. A subagent does one phase. Rules: `docs/agent-rules.md`.
2. **Few tests** (owner, 2026-12-27): only the tests of what the task adds, and the type check. Everything runs **once**, in task 25.
3. One local commit per finished task, named "Spec 11, task N: …". Nothing is pushed.
4. If the design or a requirement is wrong, correct it first and say so. Never weaken a test. A new table, route or audit action in an exact list of an old test is not weakening.
5. Queries are in `src/lib/db/queries/`, Arabic texts in `src/lib/i18n/messages/ar.ts`.
6. No command prints or logs a secret, an address of a database, a phone number or an ID number, also not in an error (7.8). Each command has a test for it.
7. Never add a step to the login, and no record or message about a login during an exam.

**The prototype** was deleted with task 26; Git keeps it. "Prototype:" in a task below names the files that the task started from, and "Missing:" says what they did not have.

**Marks:** 👤 **YOU** is a step for the project owner.

## Tasks

### Phase 1: Limit

**Model:** Opus.

- [x] 1. Add the mark to the session token
  - `newToken()` and `isOwnToken()`, and `createSession()` uses the first. Still 64 hex characters.
  - Design: §2.2. Prototype: `session-token.ts.txt`, `proxy-and-session.patch`. Missing: the key from the last extra secret (task 18)
  - Files: `src/lib/security/session-token.ts`, `src/lib/security/index.ts`, `src/lib/auth/session.ts`, `tests/unit/security/session-token.test.ts`
  - Tests: own token; one changed character in each half; too short, capital letters, empty; another secret; the mark is not the HMAC of an ID number; the old session tests stay as they are
  - _Requirements: 1.11, 1.13_

- [x] 2. Add the counters and the settings
  - `countRequest()` with windows, `LIMIT_SESSION_PER_MINUTE` and `LIMIT_VISITORS_PER_MINUTE`. `ip.ts` logs once a minute and remembers when.
  - Design: §2.1, §2.3, §2.5. Prototype: `request-limit.ts.txt`
  - Files: `src/lib/security/request-limit.ts`, `src/lib/security/ip.ts`, `src/lib/config/env.ts`, `.env.example`, `tests/unit/security/request-limit.test.ts`, `ip.test.ts`, `tests/unit/config/env.test.ts`
  - Tests: request 120, 121 and the next window; a refused one is not counted; two keys; 100,000 keys and one more; settings 299, 300, 1,499, 1,500 and empty; 1,000 requests without an address give one log line
  - _Requirements: 1.2, 1.3, 1.12, 1.14, 1.15_

- [x] 3. Put the limit into the proxy
  - Who is counted (§2.1), the answer 429 (§2.4). The matcher does not change.
  - Design: §2.1, §2.4. Prototype: `proxy-and-session.patch`. Missing: the counter for exam requests, the four addresses that are not counted, `busy-answer.ts`, the small page
  - Files: `src/proxy.ts`, `next.config.ts`, `src/lib/security/busy-answer.ts`, `tests/unit/security/proxy-limit.test.ts`
  - Tests: each row of the table in §2.1; a page loaded in advance at 60 and a click at 61; exam requests and pages do not use up each other; a false token counts for the address; HTML and JSON, `Retry-After`, `no-store`, the policy header; no ID or token in the answer
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.11, 1.12_

- [x] 4. Prove the limit on the built site
  - With real requests and in a browser. This is what the design read only from the code. Correct a form that loses what was typed.
  - Design: §2.4, §11, §12. Prototype: `experiments/parallel.mjs`, `flood-test.sh`, `limit429.mjs`
  - Files: `tests/integration/built-limit.test.ts`, `tests/e2e/limit.spec.ts`; fixes: `src/components/ui/ActionForm.tsx`, the five searches, `LogoutButton.tsx`, `StartExam.tsx`, `RunningExam.tsx`, `tests/e2e/permissions.spec.ts`
  - Tests: with small limits: the 429 for a page, link, account form, form with `useChange`, attendance, reader and exam page, each at 360 px, and the typed values are still there; visitors of an address are over the limit and a known session is not; 1,500 requests at once to a page, an action and an exam route, and another user waits less than 2 seconds. By hand, once: 500 students, with the numbers in the report
  - _Requirements: 1.6, 1.7, 1.8, 1.9, 1.10, 1.13_

### Phase 2: Database

**Model:** Opus. Use the skill `supabase-postgres-best-practices`.

- [x] 5. Add the two tables, the index and the function for the rights
  - `site_state`, `backup_notes`, the index, `set_site_rights()`. Look for every `delete` in `src/lib/db/queries` of all specs, also 8 to 10, and complete the list.
  - Design: §4.1, §4.2. Prototype: `rights.sql`. Missing: the Prisma models, the tables of the later specs
  - Files: `prisma/schema.prisma`, one folder in `prisma/migrations/`, `tests/integration/schema.test.ts`
  - Tests: the catalog; the function refuses equal roles
  - _Requirements: 2.8, 3.3, 3.4, 3.5_

- [x] 6. Add a test cluster with three roles, and the exact list of rights
  - A helper starts an own PostgreSQL with `initdb` in a temporary folder (1.4 s) and stops it. So no right on the computer of the owner is needed, and no database there changes.
  - Design: §4.1, §11. Prototype: `experiments/cluster.sh`
  - Files: `tests/integration/setup/cluster.ts`, `tests/integration/operations/rights.test.ts`
  - Tests: the exact rights of each table and role; the app cannot create, drop, truncate, switch off a trigger, make a role; `audit_logs` cannot be changed; the backup role can only write its notes; a new table without an entry makes the test fail
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.12_

- [x] 7. Run the site with the app role
  - A setting for the tests, so that the integration tests of login, accounts, books, import, exams, attempts, attendance, grades and practice can run as the app role in the cluster of task 6. Tests that need the owner on purpose (`LOCK TABLE`, `ADD CONSTRAINT`, forbidden changes) get an own owner connection. Do not weaken them.
  - Design: §4.1, §11. Prototype: `experiments/lab-changes.patch`
  - Files: `tests/integration/setup/each-file.ts`, `global-setup.ts`, the test files that need the owner
  - Tests: one or two files of each spec as the app role; the log of PostgreSQL has no refused statement of the site
  - _Requirements: 3.2, 3.4_

- [x] 8. Add `npm run db:deploy`
  - The five steps of §4.3. The owner address is only in the environment of this process.
  - Design: §4.3. Prototype: `rights.sql`, `experiments/pooler.sh`. Missing: the command
  - Files: `scripts/deploy-database.ts`, `src/lib/operations/deploy-database.ts`, `package.json`, `.env.example`, `tests/integration/operations/deploy-database.test.ts`
  - Tests: an empty and an old database; run twice; a migration that fails leaves the rights as they were and names the step; equal roles or two databases refused; the three settings of the role; no address or password in any output
  - _Requirements: 3.1, 3.6, 3.7, 3.8, 7.7, 7.8_

- [x] 9. Add the cleanup
  - One entry in `JOBS` with four parts.
  - Design: §3. Prototype: `experiments/cleanup.sql`. Missing: `SKIP LOCKED`, the four parts, the saved time
  - Files: `src/lib/operations/cleanup.ts`, `index.ts`, `src/lib/db/queries/operations.ts`, `src/instrumentation-node.ts`, `tests/integration/operations/cleanup.test.ts`, `tests/unit/config/cleanup-timer.test.ts`
  - Tests: each limit exactly and one millisecond beside it; 12,000 rows; an active lock, a valid session, the audit log and the last 30 days stay; two runs at once; one part fails, the others go on and no time is saved; a login during a run
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8_

### Phase 3: Checks at the start, health and alarms

**Model:** Opus, task 13 Sonnet.

- [x] 10. Check the database and the secret at the start
  - `checkDatabase()` and the check value. Stop for the time zone and the secret, an alarm for the rest. Again every minute while the database does not answer.
  - Design: §4.4, §7.1
  - Files: `src/lib/operations/start-checks.ts`, `secret-check.ts`, `src/lib/db/queries/operations.ts`, `src/instrumentation.ts`, `src/instrumentation-node.ts`, `tests/integration/operations/start-checks.test.ts`
  - Tests: the built site with another time zone and with another secret stops with a message; as the owner and without time limits it runs and has an alarm; without a database it starts and finds a wrong secret later; two first starts at once; the check value is in no log
  - _Requirements: 3.9, 3.10, 3.11, 7.3, 7.8_

- [x] 11. Add the two health addresses
  - Design: §6.1
  - Files: `src/app/api/health/route.ts`, `src/app/api/health/alarms/route.ts`, `tests/integration/operations/health.test.ts`, `tests/integration/built-alarms.test.ts`, `tests/unit/auth/authorization-coverage.test.ts` (two routes without a login, by name)
  - Tests: with the database stopped the first gives 200 at once and the second 503 within 6 seconds; 100 requests give one query; the body is one word; `no-store`
  - _Requirements: 5.1, 5.2, 5.8_

- [x] 12. Add the alarms
  - `readAlarms()`, the counter of errors, the lines in the log, the timer of 5 minutes.
  - Design: §6.2. Missing: a proof that the counter is the same for `register()`, routes and pages in the built site. If it is not, count in the database
  - Files: `src/lib/operations/alarms.ts`, `error-count.ts`, `src/lib/db/queries/operations.ts`, `src/lib/security/log-error.ts`, `src/instrumentation.ts`, `src/instrumentation-node.ts`, `tests/integration/operations/alarms.test.ts`, `tests/integration/built-alarms.test.ts`
  - Tests: each alarm at its limit and one below, its start and its end; the lock of a student is not an attack on an admin, also with a shared phone number of a deactivated admin; no phone, ID, HMAC, address or name in the result and the log; an error of a page, an action and a route on the built site is counted once
  - _Requirements: 5.2, 5.3, 5.7, 5.10_

- [x] 13. Add the page "حالة الموقع" (Sonnet)
  - The page, the line and the card on the dashboard, the texts of §10. Use the skill `arabic-rtl-review`.
  - Design: §6.2, §10
  - Files: `src/app/admin/site-status/page.tsx`, `src/components/operations/SiteStatus.tsx`, `src/components/operations/AlarmNotice.tsx`, `src/app/admin/dashboard/page.tsx`, `src/components/ui/Icon.tsx`, `src/lib/i18n/messages/ar.ts`, `tests/integration/operations/site-status-page.test.ts`, `tests/e2e/site-status.spec.ts`
  - Tests: visitor, student, teacher, deactivated admin, admin; no alarm, one, all six; the alarms cannot be read and the dashboard still works; 360 px, no scrolling to the side
  - _Requirements: 5.4, 5.5, 5.6, 5.7_

### Phase 4: Backup and restore

**Model:** Opus. Check `age-encryption` on npm before installing it: name, version, licence, `npm audit`.

- [x] 14. Add `npm run backup` for the database
  - The six first steps of §6.3 with the storage code of BL, and own settings.
  - Design: §6.3. Prototype: `backup.mjs`, `experiments/backup-test.sh`. Missing: Prisma instead of `pg`, the storage, the folders `daily/` and `monthly/`, `backup_notes`
  - Files: `src/lib/backup/env.ts`, `save.ts`, `index.ts`, `src/lib/db/queries/operations.ts`, `scripts/backup.ts`, `package.json`, `.env.example`, `tests/integration/operations/backup.test.ts`
  - Tests: rows added during the dump are in neither the file nor the counts; `pg_dump` stops, is missing, or is too old; the upload breaks off: no file, no note, exit code 1; the first of a day and of a month; no known text of the database in the file; the same storage as the books refused; no password in the list of processes or an output
  - _Requirements: 6.1, 6.2, 6.3, 6.5, 6.6, 6.7, 7.8_

- [x] 15. Add the backup of the book files
  - Step 7 of §6.3.
  - Design: §6.3
  - Files: `src/lib/backup/books.ts`, `scripts/backup.ts`, `tests/integration/operations/backup-books.test.ts`
  - Tests: a second run copies nothing; one missing file: the others and the database are saved, exit code 1; a stopped copy is repeated; 300 MB without 300 MB of memory
  - _Requirements: 6.4, 6.5, 6.8_

- [x] 16. Add `npm run restore`
  - Design: §6.4. Prototype: `restore.mjs`, `experiments/backup-test.sh`, `interop.sh`. Missing: the question for the name, the rights, the sessions, the audit entry; the address must go through the environment, not as an argument
  - Files: `src/lib/backup/restore.ts`, `scripts/restore.ts`, `src/lib/audit/index.ts`, `package.json`, `tests/integration/operations/restore.test.ts`
  - Tests: equal rows and triggers; the rights of task 6; the audit log is protected; a login works; no old session; a database with one table, a wrong name typed, another key, half a file, 20 bytes less and one changed byte: refused, and nothing is left; no secret in an output
  - _Requirements: 6.9, 6.10, 6.11, 6.12, 6.15, 7.6, 7.7, 7.8_

- [x] 17. Add `npm run restore:books`
  - The loop of `checkUpload()` that makes the page files becomes a function for both.
  - Design: §6.4
  - Files: `src/lib/backup/books.ts`, `src/lib/books/uploads.ts`, `scripts/restore-books.ts`, `package.json`, `tests/integration/operations/restore-books.test.ts`
  - Tests: an empty storage, then a book opens again; stopped in the middle and started again; a damaged file is named and the others are restored; the old tests of uploads
  - _Requirements: 6.13_

### Phase 5: Keys and sessions

**Model:** Opus.

- [x] 18. Add the extra secrets and `npm run add-secret`
  - `HMAC_SECRET_EXTRA` in one function for all uses of the secret, and the command.
  - Design: §7.2. Prototype: `add-secret.mjs`, `experiments/secret.sh`. Missing: the list, the check value, the audit entry, parts for many attempts
  - Files: `src/lib/security/hmac.ts`, `session-token.ts`, `src/lib/operations/add-secret.ts`, `src/lib/db/queries/operations.ts`, `src/lib/config/env.ts`, `scripts/add-secret.ts`, `src/lib/audit/index.ts`, `package.json`, `.env.example`, `tests/unit/security/hmac.test.ts`, `tests/integration/operations/add-secret.test.ts`
  - Tests: without an extra secret every value is as before; login after one and after two changes; the connection breaks: nothing changed; another connection of the site: refused; the wrong old secret, the same secret again or a short one: refused; a new account and a second one with the same ID number
  - _Requirements: 7.4, 7.6, 7.7, 7.8_

- [x] 19. Add `npm run end-sessions`
  - Design: §7.3
  - Files: `src/lib/operations/end-sessions.ts`, `scripts/end-sessions.ts`, `src/lib/audit/index.ts`, `package.json`, `tests/integration/operations/end-sessions.test.ts`
  - Tests: all, and one role; a wrong role name and a wrong database name; no change when the audit entry fails; a login at the same moment; a running attempt continues after the new login
  - _Requirements: 7.5, 7.6, 7.7_

### Phase 6: Deployment commands and documents

**Model:** 20 and 21 Opus, 22 and 23 Sonnet.

- [x] 20. Add `npm run check:deployment`
  - Every line of §5. The tests use a small proxy that can be right or wrong.
  - Design: §5. Prototype: `ip-check.mjs`
  - Files: `src/lib/operations/check-deployment.ts`, `scripts/check-deployment.ts`, `package.json`, `tests/integration/operations/check-deployment.test.ts`
  - Tests: a right proxy; one that passes on, adds or removes the address; no redirect; a missing header; the same nonce twice; a wrong host name; a cached page; a seed account; the owner role; `log_error_verbosity` default; each gives its line and exit code 1; what the command leaves in the database is one failed login and its audit entry
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 8.1, 8.2, 8.6_

- [x] 21. Add `npm run check:exams` and the settings for new versions
  - Design: §8. Prototype: `experiments/skew.sh`
  - Files: `src/lib/operations/check-exams.ts`, `src/lib/db/queries/operations.ts`, `scripts/check-exams.ts`, `package.json`, `.env.example`, `tests/integration/operations/check-exams.test.ts`, `tests/integration/built-new-version.test.ts`
  - Tests: a running, a submitted and an ended attempt; an exam in 59 and in 61 minutes; an open exam without an attempt; a demo exam and a cancelled one; a makeup exam; an open form and an open page over two builds
  - _Requirements: 8.3, 8.4_

- [x] 22. Write the deployment guide (Sonnet)
  - Short steps with exact commands and what one should see. The parts of §7.4 and the table of §9. Keep what is there about the first admin and `HMAC_SECRET`; correct "a new secret needs a plan".
  - Design: §4.1, §6.3, §7.4, §8, §9
  - Files: `docs/deployment.md`
  - Tests: every command in it exists in `package.json`; every variable is in `.env.example`; run the steps for the roles, backup and restore once on the test cluster, exactly as written
  - _Requirements: 4.1, 4.6, 5.9, 6.2, 6.3, 6.4, 6.14, 7.1, 7.2, 8.5, 8.6, 8.7, 8.8_

- [x] 23. Write the incident plan (Sonnet)
  - At most two pages, with the SQL for the audit log.
  - Design: §7.2, §7.4
  - Files: `docs/incident-plan.md`
  - Tests: run each command and each SQL once on the test cluster, with a role that only reads
  - _Requirements: 7.9_

### Phase 7: Review and final check

**Model:** Opus, each time a new agent that did not write the code.

- [x] 24. Attack this spec
  - Try: more requests than allowed with made-up, old and many tokens; to lock out a school; to fill the memory of the counters; to learn something from the health addresses, the alarms, the 429 and the outputs of the commands; to change history as the app role; to read or replace a backup with the keys of the server; a false backup file; two commands at once; to open the page as a teacher.
  - Design: all
  - Files: tests beside the others, plus fixes, one commit for each problem
  - Tests: a failing test for each problem, then the fix
  - _Requirements: 1.11, 1.13, 1.14, 3.2, 3.3, 3.4, 5.6, 5.7, 6.4, 6.10, 7.8_

- [x] 25. Check every requirement
  - Done: [coverage.md](coverage.md), `npm audit` without a finding, and the tests that changed. The full run of all tests is done by the project manager.
  - **The one full run of this spec:** `npm run check`, all browser tests, `npm audit`. Then show for each of the 84 criteria the test, the file or the step of the guide that proves it. Say what is not proved.
  - Design: §11 to §13
  - Files: `.kiro/specs/security-operations/tasks.md`, plus fixes
  - Tests: everything
  - _Requirements: all_

- [x] 26. Delete the prototype and the experiments
  - First check that nothing uses the folders and that each result has an equal test or a line in the design.
  - Files: `prototype/` and `experiments/` in this folder (deleted), `design.md`
  - Tests: type check; no file names the folders, except this plan
  - _Requirements: none, cleaning up_

- [ ] 27. 👤 **YOU**: Prepare the real site, after the host is chosen
  - Claude asks you about the host first and then gives you the exact commands. Your part will be:
    1. Create the new secrets on your computer, as the deployment guide shows.
    2. Save `HMAC_SECRET` and the private backup key, each in two safe places. Never in the chat.
    3. Create a free account of a watch service, and give it the address of `/api/health/alarms`.
    4. Run `npm run check:deployment`. You should see "good" in every line.
    5. Restore one real backup into another database, and write the date in the table of the guide.
  - Files: none
  - _Requirements: 4.2, 5.9, 6.14, 7.1, 7.2, 8.1, 8.8_

## Later work (2026-12-28)

Work after the plan above, by branches that the project manager reviewed and merged. Each line names the criteria or the design section that describe it. No numbers, so a later task keeps its own.

- [x] `lane/hosting-list`: `check:deployment` makes a PDF of the answers and looks at the free memory; a missing cleanup is no alarm in development. _Requirements: 5.3, 8.1, 8.5_
- [x] `lane/speed-grades`: `jit = off` at the connection and at the app role. _Design: §4.3_
- [x] `lane/time-edges`: `check:deployment` has the line "Clock changes". _Requirements: 8.1_
- [x] `lane/failures`: a lost connection ends after 35 seconds, `statement_timeout` of 30 seconds (the real site needs `npm run db:deploy` once), and a missing or unknown migration is logged and raises the alarm. _Requirements: 3.8, 3.10, 3.13; design §4.3, §4.4_
- [x] `lane/sec-audit`: `check:deployment` refuses `auto_explain`; the triggers on `users`; `npm run test:audit-probe` and `tests/integration/built-clean-records.test.ts`. _Requirements: 8.6; design §4.1, §12_
- [x] `lane/big-data`: the deployment guide says how much room four years need. _Design: §6.5_
- [x] `lane/slow-net`: the site loads no page in advance, and the login form keeps what was typed when the limit refuses it. _Requirements: 1.7; design §2.4_

## Requirements Coverage

Each entry shows a criterion and the tasks that build or test it. Task 25 checks all again and is not counted. The table was written by a script.

| Requirement | Criterion → tasks |
|---|---|
| 1. One Limit for All Requests | 1.1 → 3; 1.2 → 2, 3; 1.3 → 2, 3; 1.4 → 3; 1.5 → 3; 1.6 → 3, 4; 1.7 → 4; 1.8 → 4; 1.9 → 4; 1.10 → 4; 1.11 → 1, 3, 24; 1.12 → 2, 3; 1.13 → 1, 4, 24; 1.14 → 2, 24; 1.15 → 2 |
| 2. Cleanup of Login Records | 2.1 → 9; 2.2 → 9; 2.3 → 9; 2.4 → 9; 2.5 → 9; 2.6 → 9; 2.7 → 9; 2.8 → 5, 9 |
| 3. Rights in the Database | 3.1 → 6, 8; 3.2 → 6, 7, 24; 3.3 → 5, 6, 24; 3.4 → 5, 6, 7, 24; 3.5 → 5, 6; 3.6 → 8; 3.7 → 8; 3.8 → 8; 3.9 → 10; 3.10 → 10; 3.11 → 10; 3.12 → 6 |
| 4. Proxy, HTTPS and Headers | 4.1 → 20, 22; 4.2 → 20, 27; 4.3 → 20; 4.4 → 20; 4.5 → 20; 4.6 → 20, 22; 4.7 → 20 |
| 5. Health and Alarms | 5.1 → 11; 5.2 → 11, 12; 5.3 → 12; 5.4 → 13; 5.5 → 13; 5.6 → 13, 24; 5.7 → 12, 13, 24; 5.8 → 11; 5.9 → 22, 27; 5.10 → 12 |
| 6. Backups and Restore | 6.1 → 14; 6.2 → 14, 22; 6.3 → 14, 22; 6.4 → 15, 22, 24; 6.5 → 14, 15; 6.6 → 14; 6.7 → 14; 6.8 → 15; 6.9 → 16; 6.10 → 16, 24; 6.11 → 16; 6.12 → 16; 6.13 → 17; 6.14 → 22, 27; 6.15 → 16 |
| 7. Keys and Incidents | 7.1 → 22, 27; 7.2 → 22, 27; 7.3 → 10; 7.4 → 18; 7.5 → 19; 7.6 → 16, 18, 19; 7.7 → 8, 16, 18, 19; 7.8 → 8, 10, 14, 16, 18, 24; 7.9 → 23 |
| 8. Deployment and Host | 8.1 → 20, 27; 8.2 → 20; 8.3 → 21; 8.4 → 21; 8.5 → 22; 8.6 → 20, 22; 8.7 → 22; 8.8 → 22, 27 |

**Total:** 84 of 84 criteria are covered by at least one task.

Added on 2026-12-28, built by the work under "Later work" and not in the table: 3.13. With it there are 85 criteria.
