# Progress

A new chat can continue from this file. **Then read [project-manager.md](project-manager.md) completely: it has all rules and instructions of the owner.** After that, the files under "Read first".

## Now

**Stopped on 2026-12-27 about 09:35, because the computer was turned off.** No subagent runs. All work is in local Git branches, nothing is pushed.

The worktrees were in `/private/tmp/...` and may be gone after a restart. The branches stay. Make a worktree again with `git worktree prune` and `git worktree add <folder> <branch>`, then `npm install` and `npm run prisma:generate` in it.

**Before books go live:** finish the open medium problems of `lane/review-exams` below.

**First step: finish the joining.** `lane/review-auth` is the joined branch. Its last commit is `b5d1bc7`: all of `master` plus bank, exams (task 21), lectures, people, reader, academics and accounts. Type check and the changed exam tests pass. No full run and no browser run yet. Merge into it, in this order: `lane/books`, `lane/word`, `lane/practice`, `lane/review-word`, `lane/exam-screen`, `lane/exams`, `lane/review-exams`, `lane/student-books`, `lane/grades`, the newer commits of `lane/accounts` and `lane/academics`. Then one full run, then into `master`. After that, in the main folder: `npm install`, `npm run prisma:generate`, `npx prisma migrate deploy`, and the owner restarts `npm run dev`.

| Branch | Finished | Open |
|---|---|---|
| `lane/books` | Spec 3 tasks 23 to 26, 32, 33, 34, 41 | Nothing |
| `lane/word` | Spec 6 tasks 34 to 40 | 43 is built, but 13 of 957 tests failed in its last run and are not examined. 42 and 43 need the type check and a look at 360 px before they are ticked |
| `lane/practice` | Spec 10 tasks 1 to 13 | 15 to 19 |
| `lane/review-practice` | Nothing yet | Spec 10 task 14: the attacks are written in `tests/integration/zz/probe.test.ts` but not run. Correct `OUT` in it, run, fix, delete it. Known low problem: `setReportsClosed()` writes an ID in capital letters to the audit log |
| `lane/review-word` | Security review of bank, import and exams: 3 medium and 2 low problems fixed | Nothing |
| `lane/grades` | Spec 8 tasks 1 to 8 and 23 | Next is task 9, then 10 to 13. Task 9 uses `transferredTo` of `grade-facts.ts` |
| `lane/academics` | Spec 2 tasks 39, 40, 61 and warning W55 | `security-operations`: only notes and experiments, no requirements and design yet |
| `lane/accounts` | Spec 7 server, tasks 1 to 12 (`7d148f9`) | An independent review (task 24). The prototype of spec 8 still adds `exam_attempt_continued`: do not copy it, the owner refused it |
| `lane/exam-screen` | Spec 7 tasks 13 to 17, 19, 23. Also a fix: `MakeupRequest` could not save | The last clean commit is `e42861e`. Before merging the WIP commit: run `zz-look`, `permissions` and `accessibility`, look at the result page, delete `tests/e2e/zz-look.spec.ts` |
| `lane/student-books` | Spec 3 task 39, code and 69 tests | The random comparison takes 56 s and must also find a wrong result date. Then tick the task |
| `lane/review-exams` | Security review of the book server (spec 3, task 22). Fixed: a 100 KB PDF could stop the whole site (serious), many uploads at once (medium) | **Medium, open:** limit of 10,000 pages (written, its test fails); a picture shared by all pages makes 630 MB of 31 MB (plan: column `pages_bytes`, limit 2 GB). Low: file left after a cancelled upload start, null character in a title, cached 404 under `/pdfjs/`. Not attacked yet: roles, origins, IDs of others, endless bodies, storage failures, headers on the built site. Delete `tests/attack-wip/` at the end |
| `lane/exams` | Spec 6 tasks 21 and 27, and a queue lock per exam (`4a45eec`): code that locks an exam must use `lockExam()` or `shareExam()` | The tests of spec 7 were not all run with the new lock |

**Next work after the joining:** spec 2 tasks 42, 43, 36, 51 to 58; spec 3 tasks 35 to 38 (WebKit), 40, 42 to 49; spec 5 tasks 28 to 30, 35 to 41; spec 6 tasks 44 to 51; spec 7 tasks 18, 20 to 22, 24 to 31; spec 9: review the draft design, then tasks.

- Run `tests/integration/.../rate-limit.test.ts` ("exactly 200 of 260 for one IP") again on a quiet computer: it failed once at a very high load.
- New Arabic texts wait for the owner at the text tasks of the specs. No question to the owner is open.
- **Login (owner, final):** only phone number + ID number, no password, no activation code, for every role.
- Spec 1: open are only tasks 37 and 41 (with the owner) and 42 (final check).
- Main color: a quiet blue. The plain Word format (sample 1) is approved. Every section of a dashboard is a card with an icon. A click on the logo opens the main page.
- Two classes of one student in the same time: admin gets a warning (W55) and may continue (owner, 2026-12-27).

## Specs

| # | Spec | Status |
|---|------|--------|
| 1 | foundation-auth | Built and reviewed. 37 and 41 (with the owner) and 42 are open |
| 2 | academic-structure | Requirements (253 criteria), design and tasks (60) approved. Building, 37 of 60 tasks are on `master`. `prototype/` in the spec folder is the tested start for the code; task 58 deletes it |
| 3 | books-library | Requirements (128 criteria), design and tasks (49 in 18 phases) approved. Phases 1 to 13 need nothing open from spec 2; phases 1 to 3 (tasks 1 to 8) are on `master` and reviewed; phases 4 to 7 are being built in `lane/books`. `prototype/` in the spec folder is the tested start for the code. Host must allow answers of up to 60 minutes, so not Vercel |
| 4 | book-text-extraction | Removed from version 1 (answer 15) |
| 5 | lectures-attendance | Requirements (123 criteria) and design and tasks (41 in 13 phases) approved. Phases 1 to 6 (tasks 1 to 19) are on `master`; the pages (phases 7 and 8) are being built in `lane/lectures`. Phases 1 to 7 need nothing open from spec 2. `prototype/` in the spec folder is the tested start for the code |
| 6 | question-bank-exams | Requirements (147 criteria), design and tasks (51 in 18 phases) approved. Phases 1 to 10 need nothing open from other specs. Phases 1, 3 and 4 are on `master`. Phases 8 and 9 are being built in `lane/exams`, tasks 6, 11 to 17 in `lane/word`, the bank pages in `lane/bank`. The owner has no real Word files: I made 6 samples in `samples/` (outside Git), and the owner checks them |
| 7 | exam-taking | Requirements (149 criteria) design and tasks (31 in 12 phases) approved. Task 12 (login that returns to the exam) is on `master`. The server is being built in `lane/accounts`, the exam screen in `lane/exam-screen`. `prototype/` in the spec folder is the tested start for the code |
| 8 | grades | Requirements (141 criteria), design and tasks (41 in 14 phases) approved. Being built in `lane/grades`. `prototype/` in the spec folder is the tested start for the code |
| 9 | results-publishing | Requirements approved (61 criteria). `design.md` is a draft that is not reviewed yet; its `prototype/` was run. It needs one new package, Typst (Apache-2.0) |
| 10 | practice-exams | Requirements (68 criteria) design and tasks (19 in 7 phases) approved, also after answer 48. Questions come from the bank, without AI. The server is being built in `lane/practice`. `prototype/` in the spec folder is the tested start for the code |

Security: [security-plan.md](security-plan.md). A separate security tester attacks each spec, and a spec is not finished while a serious or medium problem is open. The reviews of spec 1 (login, sessions, account pages) are done (2026-12-27).

After all specs: full journeys as admin, teacher, student and repeating student, a final security review, backups, a deployment guide, a short Arabic user guide, then hosting.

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

**Not in a full run yet:** the logo, and everything merged after it. Merged since then: the logo, spec 2 phase 4, the login review, spec 5 phases 1 to 3, the browser tests of spec 1, spec 2 tasks 20 to 23 and 28 to 30, spec 3 phases 1 to 3, the colors, the link on the logo, spec 2 tasks 31, 32, 59, 60 (all unit and academics integration tests passed). Merged at 08:35: spec 6 phases 1, 3, 4, spec 5 phases 4 to 6, spec 2 tasks 24 to 27 and 33 to 35, spec 7 task 12, the security fixes, the dashboard icons. Before that merge all 1,037 unit tests, 1,017 integration tests (classes, lectures, login) and 54 browser tests (permissions, accessibility, login) passed.

`npm run check` runs everything in order. To save time, run `prisma:generate`, `typecheck` and `build` first, because some integration tests start the built server. Then at the same time: `test:unit`, two halves of the integration tests (`npx vitest run --project integration --shard=1/2` and `2/2`), and `npm audit`. Two integration runs at the same time need different `TEST_DATABASE_URL` names.

Browser tests: `npm run test:e2e`, after the build of group 1 has finished, because both write to `.next`. It uses port 3100 and its own database (`E2E_DATABASE_URL`). To save time, start it together with the end of group 2.

The project owner may be running `npm run dev` in the main folder. Run builds and tests in a worktree with the same commit, not there.

## To decide in later specs

- Accepted in spec 2: a teacher who was assigned by mistake keeps the books of that subject, because there is no mark for it. The last of two admins who edit one class wins; both changes are in the audit log.

- Specs 6 to 8: "Admin freedom" also covers the exam lock after the first start and the makeup deadline, so these become warnings for admin. Percentages that do not total 100% give a wrong grade: admin may release anyway after a warning and a confirmation (answer 27).

- Spec 2: the student picker also searches by phone number, so its search text must not be in the URL as in design §10.1 and §10.5. Use the way of the account list (`search-cookie.ts`), and `accountsMatching()` and `PERSON` in `queries/users.ts`.
- Searching names without hamza ("احمد" finds "أحمد"): add it to the account list together with the Arabic sorting of spec 2.

## To check before hosting

- User guide for teachers: practice exams can show questions of a coming exam with their answers (owner, answer 48). Who wants a question to be new for the students adds it to the exam shortly before the exam.
- Deployment guide: production does not start without `STORAGE_DRIVER`, also not `create-admin` and `seed:prod`.
- `security.md` asks for a general rate limit per IP and user for actions and routes. Only the login and practice exams have one so far. Build one shared limit in the final security phase.
- When old `login_attempts` are cleaned up, keep the successful ones longer: they are the only record of who logged in from where, and login has no password.
- `VACUUM FULL users` is not needed on a new production database. Old password hashes existed only on the development computer.
- The connection pooler must accept the startup options `TimeZone`, `lock_timeout` and `idle_in_transaction_session_timeout`.
- The proxy must replace the trusted IP header, not add to it.
- `login_attempts` and `rate_limit_locks` grow forever: add a cleanup job.
- Use a database role for the app that does not own `audit_logs`, so it cannot disable the triggers.
- User guide: if the site starts in the middle of a year, do not add the first-semester subjects to the classes, or they show as "مؤجلة".
- Tests need Node.js 24.15 or newer, because of `jsdom`.
- `postinstall` runs the Prisma CLI, which is a dev dependency.
