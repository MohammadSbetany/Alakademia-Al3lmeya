# Progress

A new chat can continue from this file. **Then read [project-manager.md](project-manager.md) completely: it has all rules and instructions of the owner.** After that, the files under "Read first".

## Now

**State on 2026-12-28, 08:15. The owner turned off the computer: every agent was stopped, and everything is committed.** `master` is the joined version (`lane/joined-4`). The scratchpad of the chat, with all worktree folders, can be empty after the restart: run `git worktree prune`, and make a worktree again where you need one (`git worktree add <folder> <branch>`, then `npm ci`). The branches are all in the repository. The brief for subagents is [agent-brief.md](agent-brief.md).

**In `master` since the stop of 04:40:** the proofreading of the Arabic texts (`lane/arabic-proof`), a small Firefox project of the browser tests (`lane/firefox`: 6 files; the full check runs it after WebKit), and the quiet measurement of the grades (every limit held; numbers in §15 of the grades design). Checked with the type check and all unit tests.

**Full check 9** (on `0a9ddc4b`, while 15 agents used the whole computer): build good; 2,376 unit tests passed; phone 166 passed and 2 failed; desktop 165 and 2; WebKit 89 and 2. **The integration tests did not run** (every test ran out of time under the load). The failures, to run again alone on a quiet computer: `limit.spec.ts:308` (phone and desktop: the start dialog was still waiting after 5 s), `books-reading.spec.ts:104` (phone), `year-change.spec.ts:16` (desktop, the login stayed on its page). The two in WebKit (`accessibility.spec.ts:161` and `:316`) are corrected on `lane/a11y`.

**Do first in the next chat**

1. **One full check on the quiet computer, before any agent starts** (`docs/full-check.sh`, about 20 minutes). It is the first one with the integration tests since check 8. Then run alone what failed only by time under load: `tests/integration/rate-limit.test.ts` (10 of 37 by time), `exam-taking/parallel.test.ts` ("storm", `auth.busy`), `exams/release` ("60 stories"), `ready-results` (`world`, `pdf`), `lectures/random-lists.test.ts`.
2. **Then merge the stopped branches, one after the other, each with a review of its diff, the type check and its tests.** No branch below was reviewed by the project manager yet. An order that keeps conflicts small: `time-edges`, `races`, `brief-check`, `small-ux`, `a11y`, `desktop-look`, `arabic-search`, `sec-audit`, then the unfinished ones as they get ready. `change.ts` is changed by `time-edges` and `races`. Four branches have migrations (`sec-audit`, `arabic-search`, `data-integrity`, `big-data`), and `owner-questions`, which waits, has one too: each needs its entry in `tests/integration/operations/rights.test.ts`, the migration names must stay in order, and after `master` has one, run `npx prisma generate` and `npx prisma migrate deploy` in the main folder. A branch that adds a trigger or constraint must also add it to `src/lib/db/queries/database-rules.ts` once `data-integrity` is in.
3. **Run fewer agents at once, or run the tests one agent after the other.** With 15 agents the load was 40 to 90, a `DROP DATABASE` waited 87 seconds, and most test failures of this morning were only time limits. The work was good; the proofs were not.

**Stopped branches: finished by their agents, to review and merge**

| Branch (last commit) | What it has | Before the merge |
|---|---|---|
| `lane/time-edges` (`9c92f688`) | Fixed with tests: an exam that ends at 00:00 gave a wrong 0 to students who joined the next day; results could be hidden again without W30; changes that waited for a lock saved the old time; "it starts at once" used the phone's clock; the transfer page accepted days that do not exist. `check:deployment` has a 15th line (clock changes). One new Arabic line in the admin guide | Run alone: `exams/release`, `exams/parallel`, `grades/exam-changes`, `exam-taking/parallel`, unit `question-import/speed` |
| `lane/races` (`819466d2`) | Fixed with tests: long waits gave an error 500 in place of "busy"; an equal request at the same moment was refused as "data changed"; an import was lost when the cleanup ran at the same moment. 90 operations sent twice, 26 tests on the built site, a mixed run of 1,500 steps without deadlock | One open failure: in a run of 2,500 steps one login threw because its attempt row was gone (`finishAttempt`, `src/lib/db/queries/rate-limits.ts`), probably the cleanup after the test moved its clock: prove it. Known limit: a release seconds after a makeup exam ends can miss the last hand-in; the result then waits for admin |
| `lane/brief-check` (`e9a24c62`) | The site against the owner's words: 273 promises, 237 as written, 10 done differently, 2 missing, 19 more than asked, 5 contradictions in the owner's own texts. Table: `docs/brief-check-notes.md` on the branch (read it, put what matters into `owner-review.md`, then decide if the file stays). One fix: a student who left the class after the semester saw later lectures | Run alone: `lectures/random-lists.test.ts`, `lectures/speed.test.ts`. **Question 13 in `owner-review.md`:** admin cannot save an ID number that is not 9 digits or a phone that is not 05…/+970/+972 (a Jordanian phone, a passport). Recommended: a warning that admin can continue |
| `lane/small-ux` (`6151bc7f`) | 10 commits: confirm buttons name their action, one form for dates with a time and for links back, the result date on the exam screen, a draft card without empty rows, a date field in Safari, and more | The agent was stopped in the middle without a report: read the commits, run its tests |
| `lane/a11y` (`c032e287`) | Keyboard and screen reader on all pages; `lane/joined-4` merged; the 3 Safari failures fixed (accessibility and exam-taking 20 of 20); the scanner finds nothing; notes deleted | 8 integration files never ran (named in the last commit message); the journeys (every step passed, only the cleanup ran out of time). On a large screen the "next page" button of the reader scrolls out of sight. For the owner: 5 checks on a real phone, and question 14 in `owner-review.md` (blind students: books are scanned pictures) |
| `lane/desktop-look` (`7aa81e2b`) | 5 commits: header on tablet and computer, two columns for options and long lists, titles under the logo, a clean printed page | The agent was stopped in the middle: three tests of the grade release failed twice on the phone project and passed on desktop; find the cause first |
| `lane/arabic-search` (`b5b41479`) | One search rule (`foldText()`, in SQL `fold_text()`) for every search of names, books and questions, and one sorting rule (`compareArabic()`). Migration `20261228100000_arabic_search`. The host needs PostgreSQL with ICU and UTF8 (in the deployment guide) | Run alone: `ready-results` `world` and `pdf`. After the merge close the hamza point in this file |
| `lane/sec-audit` (`3c366a8c`) | Final security review, part 4, nearly complete: guide, `security-plan.md`, requirement 8.6, a trigger on `users` against DELETE and TRUNCATE (migration `accounts_never_deleted`; tests remove accounts with `removeUsers()`), README row for `test:audit-probe` | **Look first:** `lectures/built-attacks.test.ts`, "no audit entry of all this has a phone number, an ID number or an HMAC (12.6)" failed in 224 ms, so not by time: run it alone with and without `TEST_AUDIT_PROBE=1`. Then the probe over the built-site tests (`grades/permissions`, `ready-results/routes` failed by time) |

**Stopped branches: not finished (WIP commits; each last commit message says what is left). Do not merge yet**

| Branch (last commit) | State | Continue with |
|---|---|---|
| `lane/mut-grades` (`3a7b2f6c`) | Breaks each rule of grades and exams on purpose: 360 of 424 run, 318 caught, 28 not (19 with a new test, 3 new tests still to run against their break, 6 need none), 14 unclear by load. No wrong rule found. New tests for the groups of 50 | `docs/mutation-rules-notes.md`, `scripts/mutation-rules/`; both go away at the end. Merge `lane/joined-4` first |
| `lane/mut-access` (`ab39207c`) | The same for permission checks: 262 of 311 run, 218 caught, 44 not (17 with a new test, 25 have another check behind them, 2 only change a number that admin sees). All 189 places tried with a wrong role. No real hole found | `docs/mutation-access-notes.md`, `scripts/mutation-access/`; both go away at the end. 49 breaks left |
| `lane/failures` (`21638607`) | Done: a lost database connection no longer blocks the site until a restart (ends after 35 s; new `statement_timeout` of 30 s, saved by `npm run db:deploy`). Written, not fully tested: hand-in after the clock is set back, books and PDFs when the program is stopped, a missing migration raises an alarm | A new build, then the tests named in each commit. `operations/add-secret.test.ts` had 5 failures: the new limit could be the cause. Delete `tests/integration/failures-explore.txt` before the merge |
| `lane/deps` (`0e9aa97a`) | The `pg` warning comes from Prisma 7.10.1 (it loads relations in parallel, also in a transaction). An adapter `src/lib/db/one-by-one.ts` sends the queries of a transaction in turn, and a guard in the test setup fails on the warning. No package to update, `npm audit` clean | The guard over all integration areas, a build, the built-server tests. Later: plan Prisma 8 |
| `lane/data-integrity` (`08d8d25d`) | Three migrations (account rules, rows keep their place, rows belong together) and `npm run check:data` (46 rules), 54 tests pass. The database refuses a role change: tests use `changeRole()` | The migrations on the large academy, the other integration tests with them, tests of each refusal, false alarms, docs, README row |
| `lane/big-data` (`e9202fa8`) | Fixed: the number of missing attendance counts only lectures that can be incomplete (migration `20261228090000_attendance_recorded`), makeup requests without one query per exam, the practice page folds earlier semesters (new text «مواد سابقة»). **No page is measured yet** | The database `alakademia_test_big_data` holds the four years (an hour to build): keep it. Scripts in `scripts/big-data/` on the branch (from the scratchpad; decide if they stay). Check first `/admin/dashboard`, `/admin/classes/[id]/results`, `/admin/grades/release` |

**Prepared, merged only after the owner's yes** ([owner-review.md](owner-review.md))

| Branch (last commit) | Waits for | State |
|---|---|---|
| `lane/bulk-accounts` (`608daa11`) | Question 12: many accounts at once | Finished. After a yes: merge, move `docs/user-guide/admin-bulk-accounts-draft.md` into `admin.md`, delete the draft and its test, remove the "waits for the owner" notes in the spec |
| `lane/dashboards` (`922c244c`) | Ideas 1 to 3 about the look: the main pages show the work of today | Pages and queries done, 21 of 22 new tests pass (the last one creates the same academic year twice). Left: the old page tests, browser tests and journeys, and the speed (limit of the admin dashboard: 1.7 s). Pictures before and after: `samples/look-shots/dashboards/` in the main folder |
| `lane/owner-questions` (`aa12d9a8`) | Questions 2, 3, 5, 8, 10, 11 | One commit each, finished: 11 (`b1b1cad1`), 8 (`8deef04c`), 10 (`fdfad1de`), 5 (`eabbbc96`: «علاماتي» in the bar in place of «موادي الحالية», which stays a card). Question 2 is WIP with a migration (its new test never ran). Question 3 not started: it needs one named exception in `built-clean-records.test.ts` of `lane/sec-audit` |

**Test databases to drop** (all start with `alakademia_test_lane_`; keep `alakademia_test_big_data`): `sec_audit_*`, `races_b`, `races_template`, `races_b_template`, `brief_check*`, `deps_l1`, `deps_l1_template`, `deps_l2`, `deps_l2_template`, `deps_b_template`, `data_integrity*`, `a11y*`, `mut_grades_*`, `owner_questions`, `owner_questions_e2e`; also `alakademia_test_big_data_tests`.

**Small open points (low)**

- After a logout with old names: not changed, on purpose (full page load at logout is built).
- `TRACE` and the path `*` fail inside Next.js before our proxy: status 500, not counted for the alarm, one short log line a minute. The proxy of the host should refuse them.
- After a transfer, a full admin grade from the old class can put the name of a student into the full-marks message of the new class before the old exam is released (design of spec 9, §15, on purpose; admin sees the message before sharing).
- A student who left a subject can still start practice in it.
- Exams that were filled with "اختيار عشوائي" before 2026-12-27 have their questions in the order easy, medium, hard. Only development data.
- `grades.noSubmissionInList` in `ar.ts` is used nowhere.
- The backup bucket needs versioning or object lock. `LimitCORE=0` for the service (both in the deployment guide).
- The request limit is 120 requests in 10 seconds for one login (60 for pages loaded in advance). Tests that send more use `fetchMany()` (`tests/integration/setup/built-server.ts`): it logs in again after 50, and counts a request that is no GET twice, because the server asks for the next page itself after an action with a redirect. There is no bypass for tests. New forms with only `action={serverAction}` must use `ActionForm`.
- WebKit runs only the files in `testMatch` of `playwright.config.ts`. A pattern must match the file name only: the folder of a worktree can also start with "books-".

**Open tasks:** spec 1: 37, 41 (owner); spec 2: 56 (owner); spec 3: 45 (owner), 46, 47; spec 5: 39 (owner); spec 6: 49 (owner); spec 7: 28 and 29 (owner); spec 8: 39 (owner); spec 9: 18 to 20 (owner); spec 10: 17 (owner); spec 11: 27 (owner).

- Spec 8 task 34 (security review) must also look at tasks 20 to 22, 24 to 30 and 16: they have had only the review of the project manager.
- The PDF of the answers needs about 2 GB of free memory, the folder `src/lib/ready-results` on the server, and a host that allows native programs. Spec 11 and the deployment guide need this.
- Two clarified grade rules (spec 8, 3.3 and 7.5), told to the owner: no 0 while the result of the old class can still come; a late result of the old class also comes to the list of admin.
- Every lock has one fixed order: §6.1 of `academic-structure/design.md`. A new lock gets its place there first.
- `useChange` adds `confirmed` to every input: a strict schema without it refuses the form. Test each form with its real action.
- `entriesOf()` in the tests returns the audit entries of one change in random order.
- The page of a running exam has no logout button, on purpose (spec 1, 12.7).
- New Arabic texts wait for the owner at the text tasks of the specs. No question to the owner is open.
- **Login (owner, final):** only phone number + ID number, no password, no activation code, for every role.
- Spec 1: open are only tasks 37 and 41 (with the owner) and 42 (final check).
- Main color: a quiet blue. The plain Word format (sample 1) is approved. Every section of a dashboard is a card with an icon. A click on the logo opens the main page.
- Two classes of one student in the same time: admin gets a warning (W55) and may continue (owner, 2026-12-27).

## Specs

| # | Spec | Status |
|---|------|--------|
| 1 | foundation-auth | Finished: all 174 criteria proved. Open: 37 and 41 (with the owner) |
| 2 | academic-structure | Finished: all 254 criteria proved, prototype deleted. Open: 56 (owner) |
| 3 | books-library | Finished: 125 of 128 criteria proved, three in part (real bucket and phones), prototype deleted. Open: 45 (owner), 46, 47. Host must allow answers of up to 60 minutes, so not Vercel |
| 4 | book-text-extraction | Removed from version 1 (answer 15) |
| 5 | lectures-attendance | Finished: all 123 criteria proved, prototype deleted. Open: 39 (owner) |
| 6 | question-bank-exams | Finished: all 147 criteria proved, prototype deleted. Open: 49 (owner). The owner has no real Word files: I made 6 samples in `samples/` (outside Git), and the owner checks them |
| 7 | exam-taking | Finished: 148 of 150 criteria proved (two are the speed on the real server), speed measured with 500 students, prototype deleted. Open: 28 and 29 (owner) |
| 8 | grades | Finished: all 141 criteria proved, reviewed (34, 35), prototype deleted, speed measured with 1,000 students (37; one more run on a quiet computer is due). Open: 39 (owner) |
| 9 | results-publishing | Finished: 59 of 61 criteria proved (two need the real server and phones), prototype deleted. Open: 18 to 20 (owner). One package: `@myriaddreamin/typst-ts-node-compiler` 0.7.0 (Apache-2.0) |
| 10 | practice-exams | Finished: all 68 criteria proved, prototype deleted. Open: 17 (owner) |
| 11 | security-operations | Tasks 1 to 23 built: limit, database rights, start checks, health, alarms, backup and restore, keys, sessions, deployment checks, deployment guide, incident plan. The attack (24) found three serious and seven medium problems, all fixed. Tasks 25 and 26 done: 74 of 84 criteria proved, the others need the real host. Open: 27 (owner, after the host is chosen). One package: `age-encryption` 0.4.0 (BSD-3-Clause) |

Security: [security-plan.md](security-plan.md). A separate security tester attacks each spec, and a spec is not finished while a serious or medium problem is open. The reviews of spec 1 (login, sessions, account pages) are done (2026-12-27).

After all specs: full journeys as admin, teacher, student and repeating student, then hosting. Done already: the final security review, backups, the deployment guide and the short Arabic user guide.

## How we work

- The main chat is project manager and technical lead. Subagents write requirements, design, tasks, code and tests. Up to 15 subagents may run at the same time (owner, 2026-12-27); each one commits often, because the usage limit can stop them. There are always separate subagents that test the work of the others and fix the faults. Each one that changes code has its own Git worktree and branch (`lane/...`), and the main chat reviews and merges into `master`. The common rules are in [agent-rules.md](agent-rules.md).
- For each spec: requirements, design, tasks, then code. The main chat reviews and approves each stage.
- Opus for design, database, security, login, exams and grades. Sonnet for normal pages, seeds and browser tests. Haiku for small text jobs. A separate reviewer checks login, permissions, exams, grades and results.
- One local commit per finished task. Never delete, skip or weaken a test. If an approved spec is wrong, correct it before the code.
- Check package names and versions on npm. Test on a real PostgreSQL database.
- Ask the project owner first for: anything that costs money or needs an account or key, pushing or deploying, deleting files, rewriting Git history, resetting `alakademia_dev`, new product decisions, and phone tests.
- Never open, print or change `.env`. Databases that start with `alakademia_test` may be recreated freely.
- Run `say "Claude needs you"` just before a question, or when the project owner must do something. No sound when a subagent or a step finishes.
- Use simple English with the project owner, and send a short report after each spec.

## Read first

`docs/project-manager.md`, `docs/product-brief.md`, `docs/open-questions.md`, `.kiro/steering/`, `.kiro/skills/`, and the current spec in `.kiro/specs/`.

## Decisions

- 2026-12-26: Stay on Prisma 7.10.1, as approved. Version 8 is out, but changing now has no benefit for this project.
- 2026-12-26: Tests connect with the local database login from `.env.example`, so they never need `.env`.
- 2026-12-26: `overrides` in package.json pins patched `effect` and `mysql2`, because Prisma 7.10.1 uses versions with known security holes.
- 2026-12-26: The database connection always uses UTC. The Prisma adapter drops the time zone, so another zone would save wrong times.
- 2026-12-26: The project owner answered questions 1 to 13. The brief, steering files and skills are updated to match.
- 2026-12-26: The cancel button of dialogs says "رجوع", because "إلغاء" is easy to confuse with "إلغاء التفعيل".
- 2026-12-26: Spec 2: a student has one main class at a time, plus single subjects with other classes. The UI word for a class is "الصف". A class where a student takes single subjects gets "ناجح" only when all of them are passed.
- 2026-12-26: Admin is never blocked by an academic rule: warn, confirm, audit. Data protection stays (history, audit log, last admin).
- 2026-12-27: The owner removed passwords and activation codes. Added for protection: 20 failures lock an ID number, and a change of the phone or ID number by admin ends the sessions of that user.

## Tools for Claude and Kiro

- `CLAUDE.md` gives every Claude chat and subagent the project rules from `.kiro/steering/`.
- Skills are in `.kiro/skills/`, and `.claude/skills/` links to them. Added on 2026-12-26: `ui-ux-pro-max` (UI/UX Pro Max), `systematic-debugging` (Superpowers) and `supabase-postgres-best-practices` (Supabase). Taste was not added: it is for marketing pages, and one design skill is enough.
- `.claude/settings.json` blocks reading and changing `.env`, and asks before a push or a database reset. `.kiro/hooks/` does the same in Kiro, and checks the types after each spec task.
- MCP servers: Playwright and Context7 in both tools, and Fetch in Kiro. GitHub in both, read-only. Its token is in the Mac Keychain as `github-mcp-token`, and `~/.zshrc` puts it in `GITHUB_PAT`. The token works (tested 2026-12-26). It expires after about 90 days. Restart Kiro once, when no subagent is running.

## Running checks faster

The owner wants few tests (2026-12-27): only the tests of what changed. The full run below only once in a while: after several merges and at the end of each spec.

**Last full run:** 2026-12-27 evening with `docs/full-check.sh`: see "Now".

`npm run check` runs everything in order. To save time, run `prisma:generate`, `typecheck` and `build` first, because some integration tests start the built server. Then at the same time: `test:unit`, two halves of the integration tests (`npx vitest run --project integration --shard=1/2` and `2/2`), and `npm audit`. Two integration runs at the same time need different `TEST_DATABASE_URL` names.

Browser tests: `npm run test:e2e`, after the build of group 1 has finished, because both write to `.next`. It uses port 3100 and its own database (`E2E_DATABASE_URL`). To save time, start it together with the end of group 2.

The project owner may be running `npm run dev` in the main folder. Run builds and tests in a worktree with the same commit, not there.

## To decide in later specs

- Accepted in spec 2: a teacher who was assigned by mistake keeps the books of that subject, because there is no mark for it. The last of two admins who edit one class wins; both changes are in the audit log.

- Specs 6 to 8: "Admin freedom" also covers the exam lock after the first start and the makeup deadline, so these become warnings for admin. Percentages that do not total 100% give a wrong grade: admin may release anyway after a warning and a confirmation (answer 27).

- Spec 2: the student picker also searches by phone number, so its search text must not be in the URL as in design §10.1 and §10.5. Use the way of the account list (`search-cookie.ts`), and `accountsMatching()` and `PERSON` in `queries/users.ts`.
- Searching names without hamza ("احمد" finds "أحمد"): add it to the account list together with the Arabic sorting of spec 2.

## To check before hosting

All points below were checked on 2026-12-28 (`lane/hosting-list`): each is proved by a test, written in the deployment guide, or waits for the real host. New: an own domain name, or the login cookie needs the name `__Host-session` (`docs/security-plan.md`, "Before hosting").

- User guide for teachers: practice exams can show questions of a coming exam with their answers (owner, answer 48). Who wants a question to be new for the students adds it to the exam shortly before the exam.
- Deployment guide: production does not start without `STORAGE_DRIVER`, also not `create-admin` and `seed:prod`.
- `security.md` asks for a general rate limit per IP and user for actions and routes. Only the login and practice exams have one so far. Build one shared limit in the final security phase.
- When old `login_attempts` are cleaned up, keep the successful ones longer: they are the only record of who logged in from where, and login has no password.
- `VACUUM FULL users` is not needed on a new production database. Old password hashes existed only on the development computer.
- A connection pooler may ignore the startup options, because `npm run db:deploy` saves the time zone and both time limits at the database role (`security-operations`, 3.8).
- The proxy must replace the trusted IP header, not add to it.
- `login_attempts` and `rate_limit_locks` grow forever: add a cleanup job.
- Use a database role for the app that does not own `audit_logs`, so it cannot disable the triggers.
- User guide: if the site starts in the middle of a year, do not add the first-semester subjects to the classes, or they show as "مؤجلة".
- Tests need Node.js 24.15 or newer, because of `jsdom`.
- `postinstall` runs the Prisma CLI, which is a dev dependency.
