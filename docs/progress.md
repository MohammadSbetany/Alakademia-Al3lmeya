# Progress

A new chat can continue from this file. **Then read [project-manager.md](project-manager.md) completely: it has all rules and instructions of the owner.** After that, the files under "Read first".

## Now

**State on 2026-12-27, 15:45. The owner stopped the session. No subagent, server or test runs.** Everything is committed.

- `master` contains `9c12fe7` (pages of students, teachers and admin for grades, automatic year results, ready results, seed) and after it only documents. Checked: all browser and unit tests, and the integration tests of academics, exams, exam-taking, grades, lectures and books. The check script had forgotten the other folders (practice, question-bank, question-import, ready-results, storage, and the files directly in `tests/integration/`). `docs/full-check.sh` now has all.
- **Next version: `lane/next-release` `a4e9b0d`**, reviewed and joined: release page, all grades on the student's page of admin, dashboard numbers (spec 8 tasks 31, 33), seed for grades (36), browser tests of specs 2, 6, 7, 10, safe refresh on a weak network, security review of spec 9 (14, 17), request limit (spec 11 tasks 1 to 4). Type check and the affected tests pass. **Its full check was stopped at the start and must run again.** Then: `master` moves to it (merge, because `master` has newer documents), `npm install`, `npm run prisma:generate`, and the owner runs `npm run seed:dev`.

**First steps of the next session**

1. Read this file and `project-manager.md`. Give new subagents [subagent-brief.md](subagent-brief.md).
2. Run the full check on `lane/next-release`: `docs/full-check.sh` (copied from the script that was used, not run since the copy).
3. Finish the branches below. Each has a last commit "WIP", which is not finished and not tested. All start from `lane/next-release` or an older commit of it.

| Branch | Work | State when stopped |
|---|---|---|
| `lane/review-grades-final` | Spec 8 tasks 34, 35 (Opus) | **Two problems proved.** (a) After a transfer, the mark "added by mistake" on the old class silently makes a released grade partial, without warning and audit; undoing an undone transfer has a similar problem. The fix is in the WIP commit (`mistakes.ts`), the affected tests have not run. (b) A teacher whose assignment has just ended can still save a semester recitation. **Not fixed yet**: check the assignment again inside the lock, also for activities. Task 35 is not started |
| `lane/books-final` | Spec 3 tasks 42 to 44 (Opus) | 44 done, one fix committed. 42 and 43 in the WIP commit. Account group 7 in browser tests |
| `lane/grades-e2e` | Spec 8 task 38 (Sonnet) | `tests/e2e/grades.spec.ts` written, and fixes of the keyboard focus. Not known whether it passes. Account group 20 |
| `lane/check-a` | All criteria of specs 2 (57) and 5 (40) (Opus) | Two commits with fixes and tests, WIP. `coverage.md` is not written yet |
| `lane/check-b` | All criteria of specs 6 (50), 7 (30), 10 (18) (Opus) | Four commits with fixes and tests, WIP. `coverage.md` is not written yet |
| `lane/db-rights` | Spec 11 phase 2 (tasks 5 to 8): database rights (Opus) | Not started, the branch is empty. All tables of specs 8 and 9 are joined now, so it can begin |

The worktrees are in `/private/tmp/claude-501/s/600476015816/scratchpad/wt/<name of the branch without lane/>`. A restart of the Mac can delete them, but not the branches. Then: `git worktree prune`, `git worktree add <folder> <branch>`, `npm install`, `npm run prisma:generate`. If the project folder is renamed, Git stops working in all of them: run `git worktree repair <folders>` from the main folder.

**Small open points (low)**

- When admin takes the last student with a warning out of an action, the dialog closes, nothing is saved, and no text says so (`useChange.drop`, five forms).
- After an action that removes its own button, the keyboard focus can go to the top of the page. `use-focus-back.ts` helps. Not checked: `CorrectQuestion`, and `SubjectList` could use it.
- `ConfirmDialog` then `WarningDialog`: for one frame the old empty dialog is open (`useEffect`).
- After a logout, names stay in the script data of the tab until the next full load. A full page load at logout would fix it.
- The answers PDF of 200 questions with about 2,000 line breaks each takes longer than 30 s. The deployment guide must switch core dumps off (`LimitCORE=0`).
- `updateSubject` has no `shown`; `offeringChoicesAction` answers a wrong ID with a server error; the release page disables more than 60 offerings without a message; the student search in "محاولات الطلاب" puts the name in the address.
- The request limit is 120 requests in 10 seconds for one login. Tests that send more use `fetchMany()` (`tests/integration/setup/built-server.ts`) or log in again. There is no bypass for tests. New forms with only `action={serverAction}` must use `ActionForm`.

**Open work after `lane/next-release`:** spec 2 tasks 56 to 58; spec 3 tasks 42 to 49; spec 5 tasks 39 to 41; spec 6 tasks 48 to 51; spec 7 tasks 26, 28 to 31; spec 8 tasks 34, 35, 37 to 41; spec 9 tasks 15, 16, 18 to 22; spec 10 tasks 17 to 19; spec 11 tasks 5 to 27.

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
| 1 | foundation-auth | Built and reviewed. 37 and 41 (with the owner) and 42 are open |
| 2 | academic-structure | Built and reviewed (36, 51: four small problems, fixed), with the seed (52). Browser tests (53 to 55) done in `lane/next-release`. Open: 56 (owner), 57, 58 |
| 3 | books-library | Built. The security review of the server (22) and the browser tests (35 to 38) are done. Open: 42 to 49. Host must allow answers of up to 60 minutes, so not Vercel |
| 4 | book-text-extraction | Removed from version 1 (answer 15) |
| 5 | lectures-attendance | Built, reviewed (35), with seed (36) and browser tests (37, 38). Open: 39 (owner), 40, 41 |
| 6 | question-bank-exams | Built and reviewed (44), with seed (45) and browser tests (46, 47). Open: 48 to 51. The owner has no real Word files: I made 6 samples in `samples/` (outside Git), and the owner checks them |
| 7 | exam-taking | Built and reviewed (24), with seed (25) and browser tests (27). Open: 26, 28 to 31 |
| 8 | grades | All pages are built, with seed (1 to 33, 36). Open: 34 (review, two problems proved), 35, 37 to 41 |
| 9 | results-publishing | Built and reviewed (14, 17: one medium problem, fixed). Open: 15, 16, 18 to 22. One new package: `@myriaddreamin/typst-ts-node-compiler` 0.7.0 (Apache-2.0) |
| 10 | practice-exams | Built and reviewed for security, with seed (15) and browser tests (16). Open: 17 to 19 |
| 11 | security-operations | Requirements (84 criteria), design and tasks (27 in 7 phases) approved. Phase 1 (request limit) is built, in `lane/next-release`. Next: phase 2 (database rights). One new package: `age-encryption` 0.4.0 (BSD-3-Clause) |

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
