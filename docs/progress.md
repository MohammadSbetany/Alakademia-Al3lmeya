# Progress

A new chat can continue from this file. Read it first, then the files under "Read first".

## Now

- Spec 1, `foundation-auth`: phases 1 to 6 done and reviewed. Current: phase 7 (tasks 19 to 21) and small corrections to the login limits.
- Paused by the project owner on 2026-12-26: start no new work until they say so. Three subagents were still running and may finish: phase 7 of spec 1 (changes the project), the design of spec 3 and the tasks of spec 2. The last two write to `/private/tmp/claude-501/s/129028838289/scratchpad/specs/`, so copy their results into `.kiro/specs/` before a restart of the Mac.
- Next, after the pause: review the login-limit corrections and phase 7, then phase 8 (activation). Review the spec 2 tasks and the spec 3 design.
- Waiting for the project owner: question 30 in [open-questions.md](open-questions.md). It stops nothing now. Without an answer, the recommendation is used.

## Specs

| # | Spec | Status |
|---|------|--------|
| 1 | foundation-auth | Building, tasks 1 to 18 of 42 done |
| 2 | academic-structure | Requirements (251 criteria) and design approved. Tasks in progress. `prototype/` in the spec folder is the tested start for the code; delete it when the spec is built |
| 3 | books-library | Requirements approved (128 criteria). Design in progress |
| 4 | book-text-extraction | Removed from version 1 (answer 15) |
| 5 | lectures-attendance | Requirements approved (123 criteria). Design not started |
| 6 | question-bank-exams | Not started |
| 7 | exam-taking | Not started |
| 8 | grades | Not started |
| 9 | results-publishing | Not started |
| 10 | practice-exams-ai | Not started. Questions come from the bank, without AI |

After all specs: full journeys as admin, teacher, student and repeating student, a final security review, backups, a deployment guide, a short Arabic user guide, then hosting.

## How we work

- The main chat is project manager and technical lead. Subagents write requirements, design, tasks, code and tests. Only one subagent changes the project at a time.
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
- 2026-12-26: A dialog that shows a one-time code closes only with its button, not with Escape.

## Tools for Claude and Kiro

- `CLAUDE.md` gives every Claude chat and subagent the project rules from `.kiro/steering/`.
- Skills are in `.kiro/skills/`, and `.claude/skills/` links to them. Added on 2026-12-26: `ui-ux-pro-max` (UI/UX Pro Max), `systematic-debugging` (Superpowers) and `supabase-postgres-best-practices` (Supabase). Taste was not added: it is for marketing pages, and one design skill is enough.
- `.claude/settings.json` blocks reading and changing `.env`, and asks before a push or a database reset. `.kiro/hooks/` does the same in Kiro, and checks the types after each spec task.
- MCP servers: Playwright and Context7 in both tools, and Fetch in Kiro. GitHub in both, read-only. Its token is in the Mac Keychain as `github-mcp-token`, and `~/.zshrc` puts it in `GITHUB_PAT`. The token works (tested 2026-12-26). It expires after about 90 days. Restart Kiro once, when no subagent is running.

## Running checks faster

`npm run check` runs everything in order. To save time, run `npm run prisma:generate` first, then these two groups at the same time: (1) `typecheck`, `build`, then `test:unit`, because one unit test starts the built server; (2) `test:integration`. Two integration runs at the same time need different `TEST_DATABASE_URL` names.

## To decide in later specs

- Specs 6 to 8: "Admin freedom" also covers the exam lock after the first start and the makeup deadline, so these become warnings for admin. Percentages that do not total 100% give a wrong grade: admin may release anyway after a warning and a confirmation (answer 27).

## To check before hosting

- The connection pooler must accept the startup options `TimeZone`, `lock_timeout` and `idle_in_transaction_session_timeout`.
- The proxy must replace the trusted IP header, not add to it.
- `login_attempts` and `rate_limit_locks` grow forever: add a cleanup job.
- Use a database role for the app that does not own `audit_logs`, so it cannot disable the triggers.
- User guide: if the site starts in the middle of a year, do not add the first-semester subjects to the classes, or they show as "مؤجلة".
- Tests need Node.js 24.15 or newer, because of `jsdom`.
- `postinstall` runs the Prisma CLI, which is a dev dependency.
