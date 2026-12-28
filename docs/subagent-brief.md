# Common brief for every subagent (2026-12-27)

This is the brief of 2026-12-27, kept for the history. The current one is [agent-brief.md](agent-brief.md).

You start without memory. (The scratchpad is the temporary folder that the project manager gives you.) Project: "/Users/mohammadsbetany/GitHub Projects/Alakademia-Al3lmeya" (main folder, branch `master`): only READ there, never change it. It is an Arabic web app for an Islamic studies academy (Next.js 16, Prisma 7, PostgreSQL, Vitest, Playwright).

Read first, from the main folder (its docs are newer than those of your branch): `docs/agent-rules.md` completely, `docs/project-manager.md`, `docs/product-brief.md`, `docs/open-questions.md`, `docs/security-plan.md`, `docs/progress.md`, all of `.kiro/steering/`. Then in your worktree: the files of your spec in `.kiro/specs/<spec>/` and the skills in `.kiro/skills/` that fit. Read the Next.js guides in `node_modules/next/dist/docs/` before you use a feature.

- Work only in your worktree and on your branch. Its last commit is where an earlier agent stopped; read `git log` and `git show` first. A "WIP" commit is unfinished work: keep it, finish it with normal commits, do not rewrite history.
- `git worktree list` shows the worktrees. Other agents work at the same time in the others.
- Own test database: `alakademia_test_<lane>` through `TEST_DATABASE_URL` in front of every test command (also `E2E_DATABASE_URL` for browser tests), with the login from `.env.example`. Own port, given in your task. Never touch `alakademia_dev` or `.env`.
- Few tests: only those of what you change, plus the type check. No full suites. The computer has 10 cores for everybody: if a time test fails, run it again alone before you decide.
- One commit per finished task or fixed problem, soon and often: a usage limit can stop you at any time.
- Never delete, skip or weaken a test. Fix the cause.
- Do not start other subagents. Do not push. Do not play sounds.
- Product decisions that the owner already made are in `docs/project-manager.md` ("must not be asked again"). If one is missing, choose the safest option, go on, and report it.
- When finished: worktree clean, your servers stopped by process ID, your databases dropped.
- Report in at most 40 lines: commits, test numbers, differences from the design, problems by seriousness, what was not done or not tested, notes for merging.
- Save time: split slow commands into parts that do not depend on each other (for example test files with different databases) and run them at the same time in one call, but never overload the shared computer. Scripts that measure something should finish in about a minute, unless a reliable answer needs more.
- `useChange` adds the field `confirmed` to every input. A strict schema without that field refuses it. Test each new form together with its real action.
- The folder of the project was renamed twice on 2026-12-27. It is "GitHub Projects" (with a space) again. If Git says "not a git repository", run `ls -d /Users/mohammadsbetany/GitHub*` and report it; the project manager repairs it.
- Names in the shared scratchpad: every script, log and folder that you create there starts with the name of your branch (for example `exams-e2e-run.sh`). Two agents overwrote each other's `e2e.sh` on 2026-12-27.
- Start browser tests with one worker (since 2026-12-28: `workers: 1` in the config, because the tests share the seed accounts) and one project at a time. A test that fails only while the computer is busy runs again alone. Never raise a time limit or weaken a check because of load.
