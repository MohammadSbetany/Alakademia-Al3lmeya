# Rules for subagents

Every subagent reads this file first. It starts without memory of the project.

## Read before you start

`CLAUDE.md`, `AGENTS.md`, `docs/product-brief.md`, `docs/progress.md`, all of `.kiro/steering/`, and the files of your spec in `.kiro/specs/`. This Next.js version differs from what you know: read the guides in `node_modules/next/dist/docs/` before you use a feature. Use the skills `permission-review`, `arabic-rtl-review`, `ui-ux-pro-max`, `systematic-debugging` and `supabase-postgres-best-practices` where they fit. The rules of this project win over a skill.

## Several agents work at the same time

- Each builder and each reviewer that fixes code has its own Git worktree and branch. Work only there. Never change files in another worktree or in the main project folder.
- Use your own database names, set with `TEST_DATABASE_URL`. They start with `alakademia_test_` and the name of your lane. The login is the one in `.env.example`. Write `TEST_DATABASE_URL=…` in front of **every** test command, or use a small script that sets it: an `export` does not last until the next command, and without it the tests use the shared default database and disturb the others. Never touch the databases of others, and never use `alakademia_dev`.
- Use your own port, never 3000. Stop only processes that you started, by their process ID. Never use `pkill` or `killall`.
- The computer is shared. If a test about time fails, run it again alone before you decide. Never make a test weaker because of this. Vitest with at most 2 workers (`--maxWorkers=2`), browser tests always with one (`--workers=1`: the tests share the seed accounts, and a second login ends the first), and one test run at a time.
- If you need newer work from `master`, merge `master` into your branch (or the joined branch that your task names). Never commit to `master`, never rebase, never push. The project manager merges your branch.
- Shared files (`ar.ts`, `users.ts`, `index.ts` files, `Navigation.tsx`, `tasks.md`) are changed by several agents: keep your changes there small and together.

## Security comes first

Read `docs/security-plan.md` and `.kiro/steering/security.md`. For every page, action and route you write:

- Check login, role and ownership on the server first, and test it with a wrong role and with the ID of another person.
- Return only the fields that are needed, and check the real response, not only the screen.
- Validate all input with Zod, also IDs and URL parameters. Never use raw HTML, `$queryRawUnsafe` or `$executeRawUnsafe`.
- Test two requests at once where data can change.
- If you see a security problem outside your task, report it, even if you are not sure.

## Work

- One task after the other, one commit per finished task, named like the earlier ones. Commit soon: a usage limit can stop you at any time. End each commit message with a `Co-Authored-By:` line that names your own model, for example `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
- Tick a task only when its tests really pass.
- Never delete, skip or weaken a test. Fix the cause.
- If a requirement or design is wrong, correct it first, then the code, and report it. If a product decision is missing, choose the safest option, continue and report it.
- No new npm package unless it is really needed. Check its name, version and licence on npm first.
- Never open, print or change `.env`. A new variable goes into `.env.example` and into your report.
- No secret or personal data (ID number, HMAC, phone) in logs, errors, URLs, audit entries or screenshots of real people.
- Simple code and few short comments. All Arabic text is in `src/lib/i18n/messages/ar.ts`.
- Rules that a test or the database enforces since 2026-12-28, also for a branch that was started before: links come from `@/components/ui/Link` (never `next/link`), `ConfirmDialog` needs `confirmLabel`, a test removes an account only with `removeUsers()`, a form with only a Server Action is an `ActionForm`, and a migration name sorts after those that are merged. The short lists are in `.kiro/steering/arabic-ui.md` ("Shared parts"), `database.md` and `testing.md`: read all three, whatever files you change.
- Keep the spec in step: what you change in the behaviour goes into the requirement or the design of its spec in the same branch, and one line into "Later work" of its `tasks.md`.
- Do not edit `docs/progress.md`, `docs/open-questions.md`, `docs/product-brief.md`, `docs/agent-rules.md`, `.claude/` or `.kiro/hooks/`.
- Look at new pages in a real browser at 360 px and at desktop width, and fix what is wrong.
- Run few tests (owner, 2026-12-27): only the tests of the thing you add or change, and the type check. Do not run the whole unit, integration or browser suite, also not at the end. The project manager runs everything once in a while, after several merges. This also replaces "`npm run check` passes" in the task lists. Say in the report what you did not run.
- At the end leave the worktree clean, and delete your databases.

## Reviewers

A reviewer did not write the code. Try to break it: wrong roles, IDs of other people, parallel requests, limits, wrong input, failures in the middle. Prove each problem with a failing test, then fix the cause, one commit per problem. Report problems by seriousness, and say what you checked and found correct.

## Report

Short: commits, test numbers, differences from the design, problems by seriousness, notes for later tasks, and questions for the owner only if really needed. Say plainly what was not done or not tested.
