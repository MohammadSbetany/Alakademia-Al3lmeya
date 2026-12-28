# Progress

A new chat can continue from this file. **Then read [project-manager.md](project-manager.md) completely: it has all rules and instructions of the owner.** After that, the files under "Read first".

## Now

**State on 2026-12-28, morning.** `master` (`176d23f7`) has everything that passed check 8. `lane/joined-4` (worktree `wt/db-rights` in the scratchpad) is ahead of it with: the whole-year journeys (16 browser tests, five page faults fixed), spec 11 tasks 25 and 26 (74 of 84 criteria proved, the others need the real host), the Safari work (five real faults fixed, 90 tests in WebKit), the speed of exams (spec 7 tasks 26 and 31: all targets met with 500 students, `npm run measure:exam`), and [owner-review.md](owner-review.md): the one list of what waits for the owner. **No full check has run on this joined version yet.**

- **Last full run (check 8, 2026-12-27, 22:11), on `a3ae35ef`:** build, 2,292 unit tests, 4,356 integration tests in 239 files, 150 browser tests on phone size and 150 on desktop, 36 in WebKit.
- The development database has all 19 migrations. In development use `npm run prisma:migrate deploy`; `npm run db:deploy` is for the real site with its three roles.

Running since 2026-12-28 (all from `lane/joined-4`, except the first two, which continue from `a3ae35ef`):

| Branch (worktree in the scratchpad under `wt/`) | Work |
|---|---|
| `lane/speed-grades` | Spec 8 task 37 (1,000 students). Was stopped by the usage limit, continues |
| `lane/look` | A look at every page at 360 px. Was stopped by the usage limit, continues |
| `lane/fix-academics` | Faults that the journeys showed: teacher line, waiting list, card number, transfer plan, summary after the year results |
| `lane/fix-grades` | Order of the semesters, "علامة جزئية (0 من 1)", 30.25 shown as 30.3, draft exam after a paper midterm |
| `lane/fix-exams` | Date in the result text, deactivated account on the admin exam page, text when the time ended |
| `lane/phone-walk` | Every step of [phone-test.md](phone-test.md) tried in a browser at phone size, before the owner does it |
| `lane/guide-check` | The Arabic user guides against the real pages |
| `lane/sec-input` | Final security review, third part: input, files, headers, output |
| `lane/sec-audit` | Final security review, fourth part: the audit log is complete, and no log has personal data |
| `lane/hosting-list` | Every point of "To check before hosting" below |
| `lane/code-health` | Unused code and texts, the structure rules, the unstable `placement.test.ts` |
| `lane/a11y` | Keyboard and screen reader on every page |
| `lane/mut-access` | Break each permission check on purpose: a test must fail |
| `lane/mut-grades` | Break each grade and secrecy rule on purpose: a test must fail |

After these: a look at desktop width, every list with the data of four years, the browser tests once in Firefox, a README.

For each branch: review, merge into `lane/joined-4`, test what changed. Then one full check, and `master` moves forward.

**Next**

1. Merge the branches above, run the full check, move `master`.
2. The owner: the phone test (one session), the Arabic texts and the wording questions, the notes of the user guide. Then correct the texts.
3. Then ask the owner about hosting (spec 11 task 27).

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

**Open tasks:** spec 1: 37, 41 (owner); spec 2: 56 (owner); spec 3: 45 (owner), 46, 47; spec 5: 39 (owner); spec 6: 49 (owner); spec 7: 28 and 29 (owner); spec 8: 37, 39 (owner); spec 9: 18 to 20 (owner); spec 10: 17 (owner); spec 11: 27 (owner).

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
| 8 | grades | Finished: all 141 criteria proved, reviewed (34, 35), prototype deleted. Open: 37 (speed), 39 (owner) |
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
