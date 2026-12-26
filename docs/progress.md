# Progress

A new chat can continue from this file. Read it first, then the files under "Read first".

## Now

- Spec 1, `foundation-auth`: phases 1 to 4 done. Current: phases 5 and 6 (tasks 12 to 18).
- Waiting for the project owner: questions 23 to 27 in [open-questions.md](open-questions.md). They block the design of spec 3 and parts of specs 6 and 8, nothing in spec 1 or 2.

## Specs

| # | Spec | Status |
|---|------|--------|
| 1 | foundation-auth | Building, tasks 1 to 11 of 42 done |
| 2 | academic-structure | Requirements approved (246 criteria). Design in progress |
| 3 | books-library | Requirements drafted (128 criteria), waiting for answers 23 to 25 |
| 4 | book-text-extraction | Removed from version 1 (answer 15) |
| 5 | lectures-attendance | Requirements in progress |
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

## Running checks faster

`npm run check` runs everything in order. To save time, run `npm run prisma:generate` first, then these two groups at the same time: (1) `typecheck`, `build`, then `test:unit`, because one unit test starts the built server; (2) `test:integration`. Two integration runs at the same time need different `TEST_DATABASE_URL` names.

## To decide in later specs

- Specs 6 to 8: "Admin freedom" also covers the exam lock after the first start and the makeup deadline, so these become warnings for admin. Percentages that do not total 100% give a wrong grade: ask the project owner whether admin may release anyway.

## To check before hosting

- The connection pooler must accept the `-c TimeZone=UTC` startup option.
- Use a database role for the app that does not own `audit_logs`, so it cannot disable the triggers.
- User guide: if the site starts in the middle of a year, do not add the first-semester subjects to the classes, or they show as "مؤجلة".
- Tests need Node.js 24.15 or newer, because of `jsdom`.
- `postinstall` runs the Prisma CLI, which is a dev dependency.
