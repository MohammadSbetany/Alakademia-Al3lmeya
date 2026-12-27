# security-operations: notes of the experiments (WIP)

Not a spec yet. Missing: `requirements.md`, `design.md`, `tasks.md`, and the experiments marked "open". Then the project manager reviews, before anything is built. Tasks 39, 40 and 61 of spec 2 are finished.

## The lab (lost at a restart)

- Own PostgreSQL 16 on 127.0.0.1:55433 (`LC_ALL=C initdb` and `pg_ctl`, otherwise "postmaster became multithreaded"), with the roles `alakademia_owner`, `alakademia_app`, `alakademia_backup`. The local login `alakademia` cannot create roles. The passwords in the scripts are only for this lab.
- A detached worktree of `lane/academics` with `lane/exam-screen` and `lane/reader` merged, plus `lab-changes.patch`. Site on port 3177. Paths in the scripts must be changed.

## Results

**Role** (`grants.sql`): the app role owns nothing. It reads the rights from the triggers: a table with `refuse_history_change` or `prevent_audit_modifications` gets no DELETE or no UPDATE. Migrations run as the owner, then this script. Login, account, audit tests with the app role: 92 of 96 passed; the other 4 try to change the audit log or a table (`permission denied`, `must be owner`), as wanted. The seed, 500 logins and 500 exams also worked with it. The larger run over the other specs was stopped: `role-errors.txt`, look at it again (open). `FOR UPDATE` needs the UPDATE right, so a history table without it must never be locked.

**General limit** (`request-limit.ts.txt`, proxy part in the patch): one counter per minute in the memory of the server. In `next start` the proxy and the pages share `globalThis`, so `requireAuth()` can tell the proxy which session is known. Known session: counted for the user, idea 600 a minute. Everything else: counted for the IP network, idea 3,000 to 5,000. The three exam routes are not counted for a known session; they keep their own 120 a minute (5.8), which can use the same counter.
- 500 students behind one address, all logged in and started within 30 s: 500 of 500, 5,000 saves, no refusal (computer busy, so the times say nothing).
- With a flood from the same address: 7,481 flood requests got 429 and no student did, but the computer was overloaded: 94 logins "busy", 78 pages 500, and no save of a started exam failed. A flood must be stopped before the site too, by the proxy of the host. Repeat on a quiet computer (open).
- Real pages: login page 1 request, login and dashboard 11, exam page 9, first book page 4.
- Leave `icon.svg`, `apple-icon.png` and the manifest out of the count.
- Open: what the browser shows for 429 in a navigation, a Server Action, the login form and the reader.

**Policy (CSP):** exists in `src/proxy.ts`, tested for the reader in spec 3 (design §9). Fonts load in the built site. The browser test stopped at the book: no canvas for the student in `browse.mjs`, reason not looked at (open: the seed, or the page).

**Unit tests after the merge:** 2 of 1,423 failed in `tests/unit/config/env.test.ts` ("the built server"): this worktree has no build. Not checked further.

## Decisions planned

- Cleanup in `startCleanup()`: failed attempts 30 days, successful ones 12 months, locks one day after their end, sessions after their end.
- `prisma migrate deploy` and the rights in one command, with an address of the owner that the server never gets. At the start the site logs an error if its role may change `audit_logs`.
- Backups: `pg_dump` with a read-only role, encrypted for a public key, so the server cannot read old ones. `age` is not installed; the package `age-encryption` 0.4.0 (BSD-3-Clause) is possible. Another storage, where the server may only add. Every 6 hours 7 days, daily 35 days, monthly 13 months. Book files only once, because they never change. `HMAC_SECRET` separately. Restore script with row counts, tested by a real restore (open).
- `/api/health` for the host (site and database), and a second address for alarms (last backup, last cleanup), so a missing backup never restarts the site during an exam.
- Deployment checklist: no deployment while an exam is open, one server, keys, `log_error_verbosity = terse`.
- Question for the owner: the host.

## Second round (2026-12-27, afternoon)

- Lab log: everything the app role was refused came from tests that try it on purpose (constraints, `DISABLE TRIGGER`, `LOCK TABLE audit_logs`). No statement of the app.
- No canvas in the reader: students had no books yet in this branch (spec 3, task 39). As admin the book opens, 0 policy errors.
- One page of a book = 1 request, 40 pages in 1.4 s = 41. Largest admin page: 65 requests, 64 of them prefetches. Refused prefetches do no harm: the click works, without a full load.
- 429 in the browser: a navigation and a link show the HTML of the proxy; the login form shows the error page with "إعادة المحاولة"; the reader shows its own message.
- Session token = 32 hex random + 32 hex mark (HMAC). The proxy knows its own tokens without a shared memory; the Next.js docs warn against shared globals in the proxy. `session-token.ts.txt`.
- CPU of one refusal 0.5 ms, login page 4 ms, dashboard 6 to 9 ms.
- 500 logged-in students, 8 answers each about every 8 s, 1,000 flood requests a second for 45 s from the same address: no 429 for a student, 65 of 4,000 saves without a connection (busy computer).
- 1,500 parallel requests of one student: the other student waits up to 3.2 s; with 120 in 10 seconds at most 0.9 s. Page loads count too.
- `grants.sql` allowed DELETE on `users` and `reading_positions`. `grants-2.sql` has a list of the tables with DELETE.
- Backup with one snapshot, age, restore: wrong key, half file, 20 bytes missing, one changed byte, stopped `pg_dump`: all refused, target stays empty. 40 tables, 8,206 rows, 72 triggers equal, 0.3 s. The official age 1.4.0 opens the file.
- PgBouncer 1.26.2, transaction mode: refuses `lock_timeout` in the options, or with `ignore_startup_parameters = options` keeps TimeZone only and loses both timeouts. Settings at the role: right in every case.
- Cleanup of 1,000,000 attempts: 148 batches of 5,000 in 62 s; the hourly question 6 ms without and 0.6 ms with an index.
- Another `HMAC_SECRET` after a restore: nobody can log in. A second secret around the first (HMAC of the HMAC): 502 accounts in 37 ms, login works, no ID number typed again.
- Role, second list (`grants-2.sql`): 39 files of accounts, books, import, exams, attempts and lectures, 820 of 830 passed. 9 failed because the test itself needs the owner (`LOCK TABLE`, `ADD CONSTRAINT`, forbidden DELETE and UPDATE with another error text), 1 is a list of pages that the lab merge changed. No statement of the app was refused.
- A role may change its own settings (`ALTER ROLE CURRENT_USER SET`), the owner of the tables may not do it for the app.
- New PostgreSQL cluster with two roles for a test: 1.4 s, no right of the computer's owner needed.
- `ip-check.mjs`: one wrong login with a false header shows all four cases (replaced, passed on, added to, removed).
- PostgreSQL stopped: pages that need it give 500 in 14 ms, the login page works; after its start the site works again without a restart.
- New version while pages are open (`skew.sh`): without `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` every build gives the actions other IDs and an old login form ends on the error page. With a constant key the IDs stay and the old form logs in. With `NEXT_DEPLOYMENT_ID`, the next click loads the new version with one full load.
