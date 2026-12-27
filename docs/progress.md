# Progress

A new chat can continue from this file. **Then read [project-manager.md](project-manager.md) completely: it has all rules and instructions of the owner.** After that, the files under "Read first".

## Now

**State on 2026-12-27, 14:00.** `master` is `04a2cca`. It has all lanes of the morning, the warnings for two lectures at the same time, the attendance records, the calculation and the changes of grades (spec 8 tasks 9 to 13, without pages) and the approved spec 11. On this version 88 browser tests and the unit tests passed. `alakademia_dev` has all 18 migrations.

Worktrees are in `/private/tmp/claude-501/s/129028838289/scratchpad/wt/` and `/private/tmp/claude-501/s/600476015816/scratchpad/wt/`. If they are gone: `git worktree prune`, `git worktree add <folder> <branch>`, then `npm install` and `npm run prisma:generate` in it. If the project folder is renamed, Git stops working in all of them: run `git worktree repair <folders>` from the main folder.

**Next round:** `lane/attendance` is the joined branch for the next merge. Since `master` it has the independent review of the grades (6 fixes), spec 8 tasks 15, 17, 18 and spec 9 tasks 1 to 6. Its grade, results and changed unit tests passed; browser tests are still needed before `master`.

| Branch | Work | State |
|---|---|---|
| `lane/grades` | Spec 8 tasks 20 to 22 (automatic year results) | Being built |
| `lane/grades-exams` | Spec 8 task 14 | Being built |
| `lane/grades-pages` | Spec 8 tasks 27, 28, 30 | Being built |
| `lane/grades-student` | Spec 8 tasks 25, 26 | Being built |
| `lane/results` | Spec 9 tasks 7 to 9 (answers PDF) | Being built |
| `lane/request-limit` | Spec 11 phase 1: the request limit | Being built |
| `lane/review-lectures`, `lane/review-academics`, `lane/review-exam-pages` | Security reviews: spec 5 task 35; spec 2 tasks 36 and 51; spec 6 task 44 and spec 7 task 24 | Running |
| `lane/book-tests` | Spec 3 tasks 35 to 38 | Running |

**Open work:** spec 2 tasks 36, 51 to 58; spec 3 tasks 35 to 38, 42 to 49; spec 5 tasks 35 to 41; spec 6 tasks 44 to 51; spec 7 tasks 24 (server done; screen, result and staff pages open) to 31; spec 8 tasks 14, 16, 19 to 22 and 24 to 41 (15, 17 and 18 still need an independent review, in task 34); spec 9 tasks 7 to 22; spec 10 tasks 15 to 19; spec 11 all tasks.

- **Before the site goes live (medium):** a general request limit. One user with 1,500 parallel requests slows the site for others by up to 10 s. It belongs to `security-operations`.
- Spec 8 must show on the waiting list the warnings that stopped an automatic placement (spec 2, 15.2), with `planPlacement`.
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
| 1 | foundation-auth | Built and reviewed. 37 and 41 (with the owner) and 42 are open |
| 2 | academic-structure | Built: all code tasks are on `master`. Open: reviews (36, 51), seed, browser tests, final checks. Task 58 deletes `prototype/` |
| 3 | books-library | Server, reader, upload and "كتبي" are built. The security review of the server is done (task 22). Open: 35 to 38, 42 to 49. Host must allow answers of up to 60 minutes, so not Vercel |
| 4 | book-text-extraction | Removed from version 1 (answer 15) |
| 5 | lectures-attendance | Built: tasks 1 to 34. Open: security review (35), seed, browser tests, final checks |
| 6 | question-bank-exams | Built: tasks 1 to 43. Open: security review (44), seed, browser tests, final checks. The owner has no real Word files: I made 6 samples in `samples/` (outside Git), and the owner checks them |
| 7 | exam-taking | Built: tasks 1 to 23. The security review of the server is done. Open: review of the screen, result and staff pages (24), 25 to 31 |
| 8 | grades | Tasks 1 to 13, 15, 17, 18 and 23 are built; 1 to 13 and 23 are reviewed. The pages and the automatic year results are being built |
| 9 | results-publishing | Requirements (61 criteria), design and tasks (22 in 6 phases) approved. Tasks 1 to 6 are built. The answers PDF is being built. One new package: `@myriaddreamin/typst-ts-node-compiler` 0.7.0 (Apache-2.0) |
| 10 | practice-exams | Built and reviewed for security: tasks 1 to 14. Open: 15 to 19 |
| 11 | security-operations | Requirements (84 criteria), design and tasks (27 in 7 phases) approved. Phase 1 is being built. Phase 2 (database rights) waits until all new tables of specs 8 and 9 are joined. One new package: `age-encryption` 0.4.0 (BSD-3-Clause) |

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

**Last full run:** 2026-12-27 on the joined branch: all unit tests, all 3,145 integration tests (5 failures, all corrected and run again) and all 88 browser tests. Not in a full run yet: spec 5 tasks 28 to 30 and spec 8 tasks 9 to 13.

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
- A connection pooler may ignore the startup options, because `npm run db:deploy` saves the time zone and both time limits at the database role (`security-operations`, 3.8).
- The proxy must replace the trusted IP header, not add to it.
- `login_attempts` and `rate_limit_locks` grow forever: add a cleanup job.
- Use a database role for the app that does not own `audit_logs`, so it cannot disable the triggers.
- User guide: if the site starts in the middle of a year, do not add the first-semester subjects to the classes, or they show as "مؤجلة".
- Tests need Node.js 24.15 or newer, because of `jsdom`.
- `postinstall` runs the Prisma CLI, which is a dev dependency.
