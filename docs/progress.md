# Progress

A new chat can continue from this file. **Then read [project-manager.md](project-manager.md) completely: it has all rules and instructions of the owner.** After that, the files under "Read first".

## Now

**State on 2026-12-28, 08:00.** `master` is at `0a9ddc4b`. The joined version is `lane/joined-4` (worktree `db-rights` in the scratchpad of the chat): it has `master` plus the branches below. If the scratchpad is empty after a restart: run `git worktree prune`, and make a worktree again where you need one (`git worktree add <folder> <branch>`, then `npm ci`). The branches are all in the repository.

**In `lane/joined-4`, not yet in `master`:** the proofreading of the Arabic texts (`lane/arabic-proof`) and a small Firefox project of the browser tests (`lane/firefox`: 6 files; the full check runs it after WebKit).

**Full check 9** (on `0a9ddc4b`, while 15 agents used the whole computer): build good; 2,376 unit tests passed; phone 166 passed and 2 failed; desktop 165 and 2; WebKit 89 and 2. **The integration tests did not run** (every test ran out of time under the load; stopped). The failures, to run again alone on a quiet computer: `limit.spec.ts:308` (phone and desktop: the start dialog was still waiting after 5 s), `books-reading.spec.ts:104` (phone), `year-change.spec.ts:16` (desktop, the login stayed on its page), and in WebKit `accessibility.spec.ts:161` and `:316` (`lane/a11y` works on both).

**The grades were measured on the quiet computer** (2026-12-28): every limit held. The numbers are in §15 of the grades design.

**In `master` since check 8** (each merge with the type check, its own tests, and at the end the build and all 2,376 unit tests; the three whole-year journeys passed in the browser before the last four merges):

- The whole-year journeys (16 browser tests) and the faults they showed, in three branches: the admin pages of classes (summary «نتائج السنة» after a release, the number on the card of waiting students, the transfer plan), the grades («لم تصدر العلامة بعد» in place of "0 of 1", the new warning W56 for a draft at the release), the exams (when the result comes, «انتهى الوقت», «حساب غير نشط» for admin, old drafts leave «تحتاج إلى متابعة»).
- Spec 11 tasks 25 and 26, the Safari work, the speed of exams (`npm run measure:exam`) and of grades (`npm run measure:grades`, spec 8 task 37: automatic results and moves are saved in groups of 50; `jit = off` is a new setting of the connection, without a migration).
- The list "To check before hosting" (all points proved or done; `check:deployment` has a 14th line for the PDF of the answers), the Arabic user guides checked against the pages (test: `tests/unit/config/user-guides.test.ts`), a `README.md` with its test, the cleanup of unused code, the third part of the final security review (input, files, output: no serious or medium problem, three low ones fixed), the look at every page at 360 px, and the phone test tried step by step in a browser (31 of 57 steps corrected; the owner starts it with `npm run phone:site`, not with `npm run dev`).
- For the owner: [owner-review.md](owner-review.md) is the one list (12 product questions, 6 ideas about the look, the phone test, the Arabic texts).

**Do next**

1. **One full check on a quiet computer** (`docs/full-check.sh`, about 20 minutes with Firefox), after the branches below are merged. Then move `master`. `tests/integration/rate-limit.test.ts` ("exactly 200 of 260") failed by time under load: see if it passes.
2. **Merge the branches as their agents finish** (each agent works in its own worktree and commits there; at a stop, each has its state in its last commits):

| Branch | Work |
|---|---|
| `lane/sec-audit` | Final security review, part 4 (audit log and logs). Found and fixed: `check:deployment` said good while `auto_explain` wrote phone numbers into the PostgreSQL log (medium, hosting); an ID number typed in groups stayed in an audit entry (low). New lasting test `built-clean-records.test.ts`, new script `test:audit-probe` (needs its row in `README.md`). Left: the guide and `security-plan.md`, requirement 8.6, a trigger on `users` against DELETE |
| `lane/mut-grades` | Breaks each rule of grades and exams on purpose and looks whether a test notices: 207 of 384 run (182 caught, 19 got a new test, 1 open: `ops-w48-zero`). No wrong rule found. Its notes and `scripts/mutation-rules/` go away at the end |
| `lane/mut-access` | The same for the permission checks: 88 of 299 run (76 caught, 3 new tests, open: G7 and O4). No real hole found. Its notes and `scripts/mutation-access/` go away at the end |
| `lane/a11y` | Keyboard and screen reader on all pages (17 commits). Left: 3 failures of `accessibility.spec` in WebKit, the journeys. The merge conflicts with the look in `ResultsForm`, `SubjectList` and `IntroForm`: keep both sides. One question for the owner (scanned books cannot be read by a screen reader) |
| `lane/desktop-look` | A look at every page at desktop width |
| `lane/big-data` | Every page and list with the data of four years |
| `lane/arabic-search` | Search for names without regard to hamza and similar letters, and Arabic order (a migration) |
| `lane/time-edges` | Clock changes, midnight, the last minute of an exam |
| `lane/races` | Double sends and two people who change the same thing |
| `lane/failures` | Failures in the middle of work (database, storage, a lost connection) |
| `lane/brief-check` | The site against the owner's own words in the brief |
| `lane/small-ux` | Nine small faults of wording and flow from the look at every page |
| `lane/deps` | The deprecation warning of `pg`, and patch updates of packages |
| `lane/data-integrity` | Rules that the database itself holds, and `npm run check:data` |

3. **Prepared, merged only after the owner's yes** (`owner-review.md`):

| Branch | Waits for |
|---|---|
| `lane/bulk-accounts` (finished) | Question 12: many accounts at once. After a yes: merge, move `docs/user-guide/admin-bulk-accounts-draft.md` into `admin.md`, delete the draft and its test, remove the "waits for the owner" notes in the spec |
| `lane/dashboards` | Ideas 1 to 3 about the look: the main pages show the work of today |
| `lane/owner-questions` | Questions 2, 3, 5, 8, 10 and 11, each as its own commit |

A migration that reaches `master` needs `npx prisma generate` and `npx prisma migrate deploy` in the main folder, and its entry in `tests/integration/operations/rights.test.ts`.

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
