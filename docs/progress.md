# Progress

A new chat can continue from this file. **Then read [project-manager.md](project-manager.md) completely: it has all rules and instructions of the owner.** After that, the files under "Read first".

## Now

**State on 2026-12-28, evening: stopped by the owner (usage limit). All agents are stopped; unfinished work is in a commit "Work in progress at the stop" on its branch.** `master` is the joined version (`lane/joined-4`, worktree `db-rights` in the scratchpad of the chat). If the scratchpad is empty after a restart: run `git worktree prune`, and make a worktree again where you need one (`git worktree add <folder> <branch>`, then `npm ci`). The branches are all in the repository. The brief for subagents is [agent-brief.md](agent-brief.md).

**Read this first: what is in `master` but not fully checked.** The last three merges (`lane/mut-grades`: only tests; `lane/empty-states`; `lane/slow-net`) have: the type check, all unit tests (2,486, one outdated test corrected), the build, 337 database tests of their parts, and 141 of the 169 browser tests on the phone project, all passed. **Not run on this state: the rest of the phone project, and desktop, WebKit and Firefox.** `lane/slow-net` changes how every page and every save is asked for, so the first step of the next chat is the whole browser suite in all four projects with one worker (`$S/pm-check8.sh` shows the commands), then a full check on a quiet computer.

**Next steps, in order**

1. The browser suite of `lane/joined-4` in four projects, one worker.
2. Merge the three finished branches (reviewed by the project manager, nothing wrong found): `lane/sec-today` (two medium problems fixed: a very long search text blocked the site; hundreds of logins at once took all database connections, now at most four logins use the database at once, `src/lib/auth/login-queue.ts`; run its tests `login.test.ts`, `account-create.test.ts`, `account-edit.test.ts`, `academics/change.test.ts`, `built-attacks.test.ts`, unit `security/normalize`), `lane/deps` (`b473740d`: `src/lib/db/one-by-one.ts` sends the queries of a transaction in turn, a guard fails tests on the `pg` warning; `findSetupStep` and `findFilterChoices` take only the pool), `lane/specs-sync` (`e83c42c7`: only documents; it also changed `docs/subagent-brief.md` to one browser worker).
3. On a quiet computer: full check, `npm run test:audit-probe`, `npm run measure:grades`, `rate-limit.test.ts`, and `npm run measure:exam` to see that a whole class that logs in at the start of an exam never sees "busy" with the new login queue.
4. Resume the stopped agents (each: read its branch and its last commits, then go on with the same task; the tasks are in the list below).

**Stopped in the middle** (branch, worktree `wt/<name>` in the scratchpad, state):

| Branch | Task | State at the stop |
|---|---|---|
| `lane/data-integrity` | Rules held by the database itself, `npm run check:data`; migrations after `20261228150000`; every trigger and constraint also in `src/lib/db/queries/database-rules.ts` | Far: it was applying its migrations to a large academy (2.2 million answers) to time them. `lane/owner-questions-2` question 13 must come after it |
| `lane/leftovers` | Seven small points (built secrecy test and `fetchMany()`, accessibility helper, `/admin/lectures` with "recorded", the long student record, pages for imports, races in built attack tests, focus test) | Almost finished: all committed, `lane/joined-4` merged in, 25 browser tests passed; the last test runs and the report are missing |
| `lane/desktop-ideas` | Look ideas 7 to 12, one commit each, waits for the owner's yes | Committed up to idea 10; pictures were being copied |
| `lane/other-browsers` | The desktop look in WebKit, Firefox and iPad sizes | In the middle |
| `lane/mut-secrecy` | Secrecy and privacy rules broken on purpose, one at a time (answers before release, practice, ID number, logs) | Early. **Its last commit may hold a break made on purpose: look at `git diff lane/joined-4 -- src` and undo it before anything else** |
| `lane/deploy-walk` | The deployment guide followed literally in a fresh copy, guide corrected | In the middle (it was adding a "Migrations" line to `check:deployment`). Its copy `deploy-walk-site` in the scratchpad can be deleted |
| `lane/guide-walk` | The three user guides followed in the browser at phone width, guides corrected | Early: only the build was done |
| `lane/page-weight` | Weight of every page for a weak phone, `npm run measure:pages` | Early: the measuring script was started |

Test databases of these agents (`alakademia_test_lane_*`, `alakademia_test_other_browsers*`) and old `alakademia_test_manager_*_e2e` may be dropped.

**Full check 10** (on `6e4f8111`, quiet computer, 2026-12-28): build good; unit 2,376 passed; integration 4,408 passed (all four groups); desktop 169 passed; Firefox 43 passed; phone 169 passed and 1 failed (`session.spec.ts:210`, the page from the memory of the browser: passed in later runs); WebKit 91 passed and 2 failed (`accessibility.spec.ts`, corrected by `lane/a11y`, which is merged now).

**In `master` since check 10** (each merge reviewed line by line for the code, with the type check, all unit tests, the database tests of its parts, about 2,300 in all, and its browser tests on the phone project, some also on desktop, WebKit and Firefox):

- `lane/time-edges`: an exam that ends at 00:00 gave a wrong 0 to students who joined the next day; results could be hidden again without W30 when they came out during a change (`commitBefore()` in `change.ts`: the change runs again); changes that waited for a lock saved the old time; `check:deployment` has a line "Clock changes".
- `lane/brief-check`: the site against the owner's words, 273 promises ([brief-check-notes.md](brief-check-notes.md)); one fix: a student who left the class after the semester saw later lectures.
- `lane/a11y`: keyboard and screen reader on all pages.
- `lane/arabic-search`: one search rule (`foldText()`, in SQL `fold_text()`, columns `search_name`) and one sorting rule (`compareArabic()`). Migration `20261228100000_arabic_search`. The host needs PostgreSQL with ICU and UTF8.
- `lane/desktop-look`: the pages at desktop width (`page-*` and `list-columns` in `globals.css`), a clean printed page.
- `lane/small-ux`: confirm buttons name their action (`ConfirmDialog` requires `confirmLabel`), one form for dates with a time and for links back, the page «ملخص آخر إصدار» (`/admin/grades/release/last`), the result date on the exam screen comes with the end of the attempt.
- `lane/failures`: a lost database connection ends after 35 s (before: ten of them stopped the site until a restart), `statement_timeout` of 30 s (the real site needs `npm run db:deploy` once), a hand-in after the clock of the server was set back, books and PDFs when the program is stopped, a missing or unknown migration raises an alarm.
- `lane/sec-audit`: final security review, part 4: no change without an audit entry, no personal data in logs or entries. `check:deployment` refuses `auto_explain`; a trigger on `users` against DELETE and TRUNCATE (migration `20261228110000_accounts_never_deleted`; tests that remove accounts use `removeUsers()`); an ID number typed in groups is hidden in audit entries. Lasting test `built-clean-records.test.ts`, script `test:audit-probe`.
- `lane/big-data`: every page with four years of data. Fixed what grew with the years: the admin dashboard (7.2 s before), missing attendance, results that wait, an exam page, makeup requests, imports, the release page (10 offerings a page). Migration `20261228140000_attendance_recorded` (an index). The deployment guide says how much room four years need. The database with the four years is gone; `scripts/big-data/` in the history of `lane/big-data` (commit `e9202fa8`) makes it again.
- `lane/mut-access`: 311 permission checks broken one at a time: 258 caught by old tests, 27 got a new test, 26 open nothing. No real hole. Only test files changed.
- `lane/races`: many people at the same moment. Two faults of the audit log of grades corrected; a change runs again after a duplicate key (`change.ts`); the mixed random test passes 20 of 20.
- `lane/arabic-proof-2`: spelling and grammar of the texts; three questions of taste are in `owner-review.md`.
- `lane/mut-grades`: 486 rules of grades and exams broken one at a time: 429 caught by old tests, 46 got a new test, 11 need none. No rule was wrong. Only tests changed.
- `lane/empty-states`: an empty academy on the first day: one form for an empty list (`EmptyNote`), the next step for admin (`FirstStep`), `/403` with status 403 and the navigation, a page for an unknown address (`global-not-found.tsx`, `admin/not-found.tsx`), an Arabic page for what Next.js answers before the proxy (`src/pages/_error.tsx`), a title of its own for every browser tab.
- `lane/slow-net`: the site on a slow phone connection: `window.fetch` waits and tries again for pages and Server Actions (`patient-fetch.ts`, `instrumentation-client.ts`), a line at the top while a page loads, buttons wait for the code of the page (`data-loading`), links load nothing in advance (`@/components/ui/Link`: a unit test refuses `next/link` anywhere else).

**Lessons of today, for the project manager**

- **Browser tests always with one worker** (`workers: 1` in the config). The tests share the seed accounts, and a second login ends the first: with two workers tests land on `/login?expired=1`.
- With 15 agents the load is 20 to 50. Then a failure by a time limit says nothing: run that test alone. Agents follow `shared-computer.md` in the scratchpad (few tests, 2 workers for Vitest, one run at a time).
- After a merge that changes `src`, built-site tests need a new build in the worktree.
- A full check on a quiet computer is due after the branches below are merged, with `npm run test:audit-probe` and `npm run measure:grades` (the dashboards branch added three lines to it), and `tests/integration/rate-limit.test.ts` (its "exactly 200 of 260" fails by time under load).

**Prepared, merged only after the owner's yes** ([owner-review.md](owner-review.md))

| Branch (last commit) | Waits for | State |
|---|---|---|
| `lane/bulk-accounts` (`608daa11`) | Question 12: many accounts at once | Finished. After a yes: merge (it is behind `lane/joined-4` by a day: expect conflicts), move `docs/user-guide/admin-bulk-accounts-draft.md` into `admin.md`, delete the draft and its test, remove the "waits for the owner" notes in the spec |
| `lane/dashboards` (`4a6e441f`) | Ideas 1 to 3 about the look: the main pages show the work of today | Finished and tested on the phone project. Not proven: the limit of 1.7 s of the admin page (run `npm run measure:grades` on a calm computer). The specs do not describe the new parts yet. Pictures: `samples/look-shots/dashboards/` |
| `lane/owner-questions` (`a6a7e61a`) | Questions 2, 3, 5, 8, 10, 11 | Finished, each question can be taken alone with `git cherry-pick`: Q2 `aa12d9a8 f42f54b3 b8cff448 c5f1b306` (migration `20261228200000_question_reports_from_exams`), Q3 `0d97ae43 3f6d95fa 7eefac82` (page `/admin/continued-warnings`; the last check of `built-clean-records.test.ts` must expect `['lib/db/queries/continued-warnings.ts']`, and the line "No page shows the audit log" in `security-plan.md` changes), Q5 `eabbbc96`, Q8 `8deef04c`, Q10 `fdfad1de`, Q11 `b1b1cad1 8b1c8333`. After a yes to Q2 delete the line "How do I report a mistake in a real exam?" in `docs/user-guide/notes-for-owner.md` |
| `lane/owner-questions-2` | Questions 13 (phone of another country, passport) and 15 (delete an empty class, subject or year) | Finished. Q15 alone: `git cherry-pick 297b7636 382511bd 9b074c09`. Q13: `92516616 81ce77ec d120ec41 d849b9ef e9ff47e0` (conflicts with the slow-connection work: the agent saved solved patches in the scratchpad, `lane-owner-questions-2/question-13.patch`). Take `28f56e94` too. Migrations `20261228220000_numbers_of_another_form` (Q13, only after `lane/data-integrity`) and `20261228230000_delete_what_is_empty` (Q15). `lane/bulk-accounts` must then know W57 and W58 |

The three finished branches of this table are behind `lane/joined-4`. Before a merge each must take it in and follow its new rules: `@/components/ui/Link` in place of `next/link`, `confirmLabel` for `ConfirmDialog`, `removeUsers()` in tests, and the corrections of the Arabic proofreading (the list is in `pm-arabic-corrections.md` in the scratchpad: if it is gone, proofread the texts that these branches add once more).

A migration that reaches `master` needs `npx prisma generate` and `npx prisma migrate deploy` in the main folder, and its entry in `tests/integration/operations/rights.test.ts`. Migration names must sort in the order of merging.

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
