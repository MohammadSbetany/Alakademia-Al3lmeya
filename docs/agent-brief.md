# Common brief for every subagent

The project manager gives this file to every subagent, together with its task, worktree, branch and port. It adds to [agent-rules.md](agent-rules.md). The scratchpad is a temporary folder of the chat: after a restart of the computer it can be empty, and the paths below are then new ones.

You start without memory. The project is an Arabic web app for an Islamic studies academy (Next.js 16, Prisma 7, PostgreSQL, Vitest, Playwright). Main folder: "/Users/mohammadsbetany/GitHub Projects/Alakademia-Al3lmeya" (branch `master`): never change anything there. Scratchpad: `/private/tmp/claude-501/s/600476015816/scratchpad` (worktrees in `wt/`).

Your worktree and branch already exist (named in your task), made from `lane/joined-4`, which is newer than `master`. Run `npm ci` there first (it also generates the Prisma client).

Read first, in your worktree: `docs/agent-rules.md` completely, `docs/project-manager.md`, `docs/product-brief.md`, `docs/open-questions.md`, `docs/security-plan.md`, `docs/progress.md`, all of `.kiro/steering/`. Then what your task names, and the skills in `.kiro/skills/` that fit. Read the Next.js guides in `node_modules/next/dist/docs/` before you use a feature.

- Work only in your worktree and on your branch. About 14 agents work at the same time in the others.
- Own databases: names that start with `alakademia_test_<your branch name with underscores>`, through `TEST_DATABASE_URL` in front of every test command (and `E2E_DATABASE_URL` for browser tests), with the login from `.env.example`. Own port, given in your task (browser tests also use port+1000, +2000 and +3000). Never touch `alakademia_dev`, `.env`, or port 3000.
- Few tests: only those of what you change, plus the type check (`npx tsc --noEmit`). No full suites. The computer has 10 cores for everybody and is busy: if a test fails by time, run it again alone before you decide. Never raise a time limit or weaken a check because of load. Browser tests: always one worker (`--workers=1`, as the config says: the tests share the seed accounts, and a second login ends the first, which shows as a redirect to `/login?expired=1`), one project at a time.
- One commit per finished task or fixed problem, soon and often: a usage limit can stop you at any time. End each commit message with a `Co-Authored-By:` line that names your own model.
- Never delete, skip or weaken a test. Fix the cause. An outdated test (it asserts the old, wrong behaviour) is corrected, and you say so in the report.
- Do not start other subagents. Do not push. Do not play sounds. Never use `pkill` or `killall`: stop only your own processes, by process ID.
- Product decisions that the owner already made are in `docs/project-manager.md`. Never propose: another login step, any record or message about a login on another device, WhatsApp bots, AI. If a decision is missing, choose the safest option, go on, and report it. A real product question goes into your report with a recommendation, not into the code.
- New Arabic texts only in `src/lib/i18n/messages/ar.ts`, simple and consistent with the texts beside them; counted nouns as `{count:noun}`. Add each new or changed text to `docs/arabic-texts-to-review.md` in the same form as the lines there.
- `useChange` adds the field `confirmed` to every input: a strict schema without it refuses the form. A new form with only `action={serverAction}` must use `ActionForm`. Test each new form with its real action.
- Never contact an outside service with a name, text or data of this project (Context7 and npm only with public library names).
- Names in the shared scratchpad: every script, log and folder that you create there starts with the name of your branch.
- When finished: worktree clean (everything committed), your servers stopped by process ID, your databases dropped.
- Report in at most 40 lines, in simple English: commits, test numbers, problems by seriousness, differences from the design, what was not done or not tested, notes for merging (changed shared files, new texts, migrations, packages, env variables), and questions for the owner only if really needed, each with a recommendation.
