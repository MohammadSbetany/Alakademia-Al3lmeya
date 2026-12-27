# Progress

A new chat can continue from this file. Read it first, then the files under "Read first".

## Now

- **Login (2026-12-27, owner):** only phone number + ID number, no password, no activation code, for every role. Built (tasks 45 to 50), on `master`, and the migration is applied to `alakademia_dev`. A separate security reviewer attacked it and the account pages: 1 serious, 1 medium and 2 low problems, all fixed and merged (task 51).
- Spec 1, `foundation-auth`: open are only tasks 37 and 41 (with the project owner) and 42 (final check).
- Spec 2, `academic-structure`: tasks 1 to 23, 28 to 32, 59 and 60 are on `master` and reviewed. Being built: tasks 44 to 46, then 37 and 38 (Opus, `lane/academics`), and the pages of tasks 24 to 27 and 33 to 35 (Sonnet, `lane/seeds`). A security reviewer (`lane/review-auth`) attacks phases 5 and 7 and the first book phases. Tasks 39 and 40 wait for the design of spec 8.
- Document agents: designs of specs 7 and 8, tasks of spec 10. The design of spec 8 decides two points for phase 10 of spec 2. Then spec 9. All requirements are written.
- The logo is in the site (login page, top of each page, browser tab, phone home screen). Main color: a quiet blue (owner, 2026-12-27). The plain Word format (sample 1) is approved.

## Specs

| # | Spec | Status |
|---|------|--------|
| 1 | foundation-auth | Built and reviewed. 37 and 41 (with the owner) and 42 are open |
| 2 | academic-structure | Requirements (253 criteria), design and tasks (60) approved. Building, 30 of 60 tasks done. `prototype/` in the spec folder is the tested start for the code; task 58 deletes it |
| 3 | books-library | Requirements (128 criteria), design and tasks (49 in 18 phases) approved. Phases 1 to 13 need nothing open from spec 2; phases 1 to 3 (tasks 1 to 8) are on `master` and reviewed; phases 4 to 7 are being built in `lane/books`. `prototype/` in the spec folder is the tested start for the code. Host must allow answers of up to 60 minutes, so not Vercel |
| 4 | book-text-extraction | Removed from version 1 (answer 15) |
| 5 | lectures-attendance | Requirements (123 criteria) and design and tasks (41 in 13 phases) approved. Phases 1 to 3 (tasks 1 to 8) are on `master` and reviewed; phases 4 to 6 are being built in `lane/lectures`. Phases 1 to 7 need nothing open from spec 2. `prototype/` in the spec folder is the tested start for the code |
| 6 | question-bank-exams | Requirements (147 criteria), design and tasks (51 in 18 phases) approved. Phases 1 to 10 need nothing open from other specs. Being built: phases 1, 3, 4 in `lane/exams`, tasks 3, 6, 13, 14 in `lane/word`. The owner has no real Word files: I made 6 samples in `samples/` (outside Git), and the owner checks them |
| 7 | exam-taking | Requirements (149 criteria) design and tasks (31 in 12 phases) approved. Task 12 (login that returns to the exam) is being built in `lane/accounts`; the rest needs spec 6. `prototype/` in the spec folder is the tested start for the code |
| 8 | grades | Requirements approved (141 criteria). Design after spec 6 |
| 9 | results-publishing | Requirements approved (61 criteria) |
| 10 | practice-exams | Requirements (68 criteria) and design approved; design and tasks (19) are being corrected after answer 48. Questions come from the bank, without AI. Server parts need spec 6 (phases 1 to 9) and the queries of spec 7. `prototype/` in the spec folder is the tested start for the code |

Security: [security-plan.md](security-plan.md). A separate security tester attacks each spec, and a spec is not finished while a serious or medium problem is open. The reviews of spec 1 (login, sessions, account pages) are done (2026-12-27).

After all specs: full journeys as admin, teacher, student and repeating student, a final security review, backups, a deployment guide, a short Arabic user guide, then hosting.

## How we work

- The main chat is project manager and technical lead. Subagents write requirements, design, tasks, code and tests. More than 3 subagents may run at the same time again (2026-12-27); the owner asked twice for more, so about 10; each one commits often, because the usage limit can stop them. There are always separate subagents that test the work of the others and fix the faults. Each one that changes code has its own Git worktree and branch (`lane/...`), and the main chat reviews and merges into `master`. The common rules are in [agent-rules.md](agent-rules.md).
- For each spec: requirements, design, tasks, then code. The main chat reviews and approves each stage.
- Opus for design, database, security, login, exams and grades. Sonnet for normal pages, seeds and browser tests. Haiku for small text jobs. A separate reviewer checks login, permissions, exams, grades and results.
- One local commit per finished task. Never delete, skip or weaken a test. If an approved spec is wrong, correct it before the code.
- Check package names and versions on npm. Test on a real PostgreSQL database.
- Ask the project owner first for: anything that costs money or needs an account or key, pushing or deploying, deleting files, rewriting Git history, resetting `alakademia_dev`, new product decisions, and phone tests.
- Never open, print or change `.env`. Databases that start with `alakademia_test` may be recreated freely.
- Run `say "Claude needs you"` just before a question, or when the project owner must do something. No sound when a subagent or a step finishes.
- Use simple English with the project owner, and send a short report after each spec.

## Read first

`docs/product-brief.md`, `docs/open-questions.md`, `.kiro/steering/`, `.kiro/skills/`, and the current spec in `.kiro/specs/`.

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

**Not in a full run yet:** the logo, and everything merged after it. Merged since then: the logo, spec 2 phase 4, the login review, spec 5 phases 1 to 3, the browser tests of spec 1, spec 2 tasks 20 to 23 and 28 to 30, spec 3 phases 1 to 3, the colors, the link on the logo, spec 2 tasks 31, 32, 59, 60 (all unit and academics integration tests passed). All unit tests passed after these merges.

`npm run check` runs everything in order. To save time, run `prisma:generate`, `typecheck` and `build` first, because some integration tests start the built server. Then at the same time: `test:unit`, two halves of the integration tests (`npx vitest run --project integration --shard=1/2` and `2/2`), and `npm audit`. Two integration runs at the same time need different `TEST_DATABASE_URL` names.

Browser tests: `npm run test:e2e`, after the build of group 1 has finished, because both write to `.next`. It uses port 3100 and its own database (`E2E_DATABASE_URL`). To save time, start it together with the end of group 2.

The project owner may be running `npm run dev` in the main folder. Run builds and tests in a worktree with the same commit, not there.

## To decide in later specs

- Accepted in spec 2: a teacher who was assigned by mistake keeps the books of that subject, because there is no mark for it. The last of two admins who edit one class wins; both changes are in the audit log.

- Specs 6 to 8: "Admin freedom" also covers the exam lock after the first start and the makeup deadline, so these become warnings for admin. Percentages that do not total 100% give a wrong grade: admin may release anyway after a warning and a confirmation (answer 27).

- Spec 2 needs two changes for `grades`: AS 8.11 must accept the result of a subject-only membership before the semester ends (`grades` 10.11), and the automatic move also waits for subjects with other classes (`grades` 10.1). Decide them in the design of `grades`, before spec 2 builds placement.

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
