# Implementation Plan

## Overview

This plan builds `foundation-auth` from [requirements.md](requirements.md) and [design.md](design.md) in small ordered tasks. Each task ends with a working project that can be committed.

**How each task runs**

1. Do one task, run its tests, show the real output, tick it off here, then stop.
2. A task is done only when `npm run check` passes. This runs the type check, all tests that exist so far, and the production build. Tasks 1 to 3 run the parts that exist by then.
3. The coding agent makes one local commit per finished task. Nothing is pushed.
4. New Arabic texts are shown to the project owner for review.

**Marks**

- 👤 **YOU**: a step for the project owner, with exact commands for a Mac with Apple silicon and Homebrew. All other tasks are for the coding agent.
- **Removed on 2026-12-27**: the project owner removed passwords and activation codes. The task was built, and tasks 45 to 50 took its result out again. Its number is not used again.
- `.env` is created and edited only by the project owner. The agent never opens it; the app and Prisma load it when they run. `.env.example` has no secrets and is written by the agent.

**Test databases:** integration and end-to-end tests use a real PostgreSQL server. They only use databases whose names start with `alakademia_test`, and never `alakademia_dev`.

## Tasks

### Phase 1: Project setup

- [x] 1. Create the base Next.js project
  - Set up by hand, because `create-next-app` refuses a folder that already has files. Pin the exact versions from the design and add `"engines": { "node": "^24.15.0 || >=26.0.0" }`.
  - Set TypeScript strict mode and the `@/` alias to `src/`. Folders from the design appear as later tasks add their files.
  - Write `.gitignore` first, so `.env` can never be committed. Also ignore `src/generated/`.
  - Files: `package.json`, `package-lock.json`, `tsconfig.json`, `next.config.ts`, `.gitignore`, `src/app/layout.tsx`, `src/app/page.tsx`
  - Tests: type check and build pass; `git check-ignore` shows `.env` and `.env.local` ignored and `.env.example` not ignored
  - _Requirements: 1.1, 1.3, 1.4, 1.6, 1.8_

- [x] 2. Add the test tools
  - Install Vitest and Playwright. Create separate Vitest projects for unit and integration tests, and the `check` script. Playwright is configured in task 38.
  - Files: `vitest.config.ts`, `package.json`, `package-lock.json`, `tests/unit/setup.test.ts`
  - Tests: one unit test that imports a file through `@/`
  - _Requirements: 1.3, 1.4, 1.6_

- [x] 3. Validate the environment at startup
  - Validate with Zod and name each missing or invalid variable, without printing its value. Default `NODE_ENV` to "development". `ADMIN_*` is checked only by the production seed.
  - Stop the server with `process.exit(1)` if anything is invalid.
  - Files: `src/lib/config/env.ts`, `src/instrumentation.ts`, `src/instrumentation-node.ts`, `.env.example`, `tests/unit/config/env.test.ts`
  - Tests: missing `DATABASE_URL`; `HMAC_SECRET` missing or shorter than 32 characters; default `NODE_ENV`; app settings valid without `ADMIN_*`; errors never contain values; the built server exits with code 1 when `HMAC_SECRET` is missing
  - _Requirements: 1.5, 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.9_

### Phase 2: Local database

- [x] 4. 👤 **YOU**: Install PostgreSQL 16 and create the local database
  - Run in Terminal, one block at a time:

    ```bash
    brew install postgresql@16
    brew services start postgresql@16
    ```

    ```bash
    /opt/homebrew/opt/postgresql@16/bin/psql postgres -c "CREATE ROLE alakademia LOGIN CREATEDB PASSWORD 'alakademia_local'"
    /opt/homebrew/opt/postgresql@16/bin/createdb -O alakademia alakademia_dev
    ```

  - This password is only for the database on your Mac. Never use it on a real server.
  - Files: none
  - Check: this command prints a line that starts with `PostgreSQL 16`:

    ```bash
    /opt/homebrew/opt/postgresql@16/bin/psql "postgresql://alakademia:alakademia_local@localhost:5432/alakademia_dev" -tc "SELECT version()"
    ```

  - _Requirements: 1.2_

- [x] 5. 👤 **YOU**: Create your `.env` file
  - Run in Terminal. The second line stops without changes if `.env` already exists; if it does, do not run the rest.

    ```bash
    cd "/Users/mohammadsbetany/GitHub Projects/Alakademia-Al3lmeya"
    test ! -e .env && cp .env.example .env && echo "created"
    ```

    ```bash
    sed -i '' "s|^HMAC_SECRET=.*|HMAC_SECRET=$(openssl rand -hex 32)|" .env
    chmod 600 .env
    open -e .env
    ```

  - In the window that opens, fill in `ADMIN_NAME`, `ADMIN_PHONE` and `ADMIN_ID_NUMBER`, then save. `DATABASE_URL` already matches task 4.
  - Never paste the contents of `.env` in a chat. Do not run the `sed` line again later: a new `HMAC_SECRET` breaks every login.
  - Files: `.env` (yours, not committed)
  - Check: `git status --short` does not list `.env`, and `npm run dev` starts without a configuration error
  - _Requirements: 1.5, 18.2, 18.3_

### Phase 3: Schema and triggers

- [x] 6. Create the Prisma schema and the first migration
  - Copy the schema, `prisma.config.ts` and database client from the design. Add scripts to generate the client and run migrations. If Prisma ever asks to reset a database, stop and ask.
  - Files: `prisma.config.ts`, `prisma/schema.prisma`, `prisma/migrations/<timestamp>_init/migration.sql`, `src/lib/db/index.ts`, `package.json`, `package-lock.json`, `vitest.config.ts`, `tests/unit/db/client.test.ts`
  - Tests: `prisma validate`; `prisma migrate dev` on `alakademia_dev`; `prisma migrate status` reports it up to date; the client is imported without environment variables and is kept across hot reloads
  - _Requirements: 1.2, 1.3, 1.4, 2.1, 2.2, 2.3, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.13, 2.14, 18.8_

- [x] 7. Set up integration tests on a real database
  - Migrate one template database per run, then recreate a test database from it before each test file. Refuse any database whose name does not start with `alakademia_test` or whose host is not local.
  - Files: `tests/integration/setup/global-setup.ts`, `tests/integration/setup/test-db.ts`, `tests/integration/setup/each-file.ts`, `tests/integration/test-db.test.ts`, `tests/integration/schema.test.ts`, `vitest.config.ts`, `package.json`, `src/lib/db/index.ts`
  - Tests: the harness refuses `alakademia_dev`; every table, column, index and unique constraint exists; date columns are `timestamptz`; names are snake_case; duplicate `idNumberHmac` and a second session for one user are refused; two users can share a phone; dates are stored in UTC when the server uses another time zone
  - _Requirements: 2.1, 2.2, 2.3, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.13, 2.14, 4.10, 12.4_

- [x] 8. Add the audit triggers
  - Files: `prisma/migrations/<timestamp>_audit_triggers/migration.sql`, `tests/integration/audit-log.test.ts`
  - Tests: INSERT works; UPDATE, DELETE and TRUNCATE each fail with an error and the entry is unchanged
  - _Requirements: 2.12, 14.12_

### Phase 4: Arabic RTL layout and messages file

- [x] 9. Build the RTL root layout
  - Configure Tailwind 4 in `globals.css`. Serve IBM Plex Sans Arabic from the project with its license file, preload it, and set fallback fonts and line height 1.8.
  - Files: `postcss.config.mjs`, `src/app/globals.css`, `src/app/layout.tsx`, `public/fonts/`, `package.json`, `package-lock.json`, `tests/unit/layout/root-layout.test.tsx`
  - Tests: the HTML has `dir="rtl"`, `lang="ar"` and the font preload; the preloaded font files exist; the built CSS contains logical properties
  - _Requirements: 1.7, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

- [x] 10. Create the messages file and date formatting
  - Add every key and text from the design's error table. Add a date helper that shows times in Asia/Hebron.
  - Files: `src/lib/i18n/messages/ar.ts`, `src/lib/i18n/index.ts`, `src/lib/i18n/format.ts`, `tests/unit/i18n/messages.test.ts`, `tests/unit/i18n/format.test.ts`
  - Tests: each error text matches the design exactly; no Arabic text exists in `src/` outside the messages file; a UTC time is shown correctly in Hebron for summer and winter
  - _Requirements: 3.7, 18.8_

- [x] 11. Build the shared UI components
  - Button, input, error message and confirmation dialog, using logical properties. Touch targets are at least 44×44px. Phone and ID inputs use `dir="ltr"`.
  - Files: `src/components/ui/Button.tsx`, `src/components/ui/Input.tsx`, `src/components/ui/ErrorMessage.tsx`, `src/components/ui/ConfirmDialog.tsx`, `tests/unit/components/ui.test.tsx`
  - Tests: labels are linked to inputs; errors are announced to screen readers; no `left` or `right` utility classes; review with the `arabic-rtl-review` skill
  - _Requirements: 3.2, 3.7_

### Phase 5: Security helpers

- [x] 12. Normalize phone and ID numbers
  - Files: `src/lib/security/normalize.ts`, `src/lib/security/index.ts`, `tests/unit/security/normalize.test.ts`
  - Tests: every accepted phone format, with spaces, dashes, Arabic and Persian digits; invalid phones; normalizing twice gives the same result; ID with leading zeros, Arabic and Persian digits, 8 digits, 10 digits and letters
  - _Requirements: 4.7, 4.8, 4.9, 13.6, 21.1, 21.2, 21.3, 21.4, 21.5_

- [x] 13. Compute the ID number HMAC
  - Also document that `HMAC_SECRET` must be backed up and never changed.
  - Files: `src/lib/security/hmac.ts`, `src/lib/security/index.ts`, `docs/deployment.md`, `tests/unit/security/hmac.test.ts`
  - Tests: matches a known HMAC-SHA256 value; same input gives the same result; a different secret gives a different result; last 4 digits keep zeros
  - _Requirements: 2.11, 13.4, 13.5, 13.7_

- [x] 14. ~~Hash and verify passwords~~ **Removed on 2026-12-27**
  - The site has no passwords. The package `@node-rs/argon2` is removed too.

- [x] 15. Read the trusted client IP address
  - Files: `src/lib/security/ip.ts`, `src/lib/security/index.ts`, `tests/unit/security/ip.test.ts`
  - Tests: reads only the configured header; ignores other IP headers; returns `127.0.0.1` in development; in production, a missing setting or header, or a value that is not one valid IP address, returns null and logs a configuration error
  - Added later: the /64 network of an IPv6 address; IPv4 stays the same
  - _Requirements: 11.10, 11.12, 14.13, 18.9_

- [x] 16. Write audit log entries
  - Add a test helper that searches audit entries and captured logs for ID numbers and HMAC values. Later flow tests reuse it.
  - Files: `src/lib/audit/index.ts`, `src/lib/db/queries/audit-logs.ts`, `tests/integration/audit-log.test.ts`, `tests/integration/setup/no-secrets.ts`
  - Tests: an entry is saved with the transaction; a rolled back transaction leaves no entry; `userId` and `ipAddress` can be null
  - _Requirements: 13.3, 14.1, 14.13, 14.14, 14.15, 14.16_

### Phase 6: Rate limiting

- [x] 17. Count attempts and create locks
  - Build `beginAttempt` and `failAttempt` from the design, with the Prisma calls in the queries folder.
  - Set time limits for waiting in the database client, so one stuck transaction cannot stop the whole site.
  - Files: `src/lib/auth/rate-limit.ts`, `src/lib/auth/index.ts`, `src/lib/db/queries/rate-limits.ts`, `src/lib/db/index.ts`, `tests/integration/rate-limit.test.ts`
  - Tests: locks are created when the 5th, 20th and 200th failures are recorded; blocked requests are not counted; one `login_rate_limited` entry per lock; attempts resume after 15 minutes; without a trusted IP only the IP limit is skipped
  - Added later: IPv6 addresses of one /64 network are counted and locked together, and the audit log keeps the full address
  - _Requirements: 10.9, 11.1, 11.2, 11.4, 11.5, 11.6, 11.7, 11.10, 11.12, 14.10, 14.11_

- [x] 18. Clear failures and block parallel requests
  - Build `succeedAttempt`.
  - Files: `src/lib/auth/rate-limit.ts`, `src/lib/auth/index.ts`, `src/lib/db/queries/rate-limits.ts`, `tests/integration/rate-limit.test.ts`
  - Tests: success clears the phone + ID failures and lock, and nothing for other IDs; 20 parallel requests check at most 5 times for one phone + ID, 40 check at most 20 for one phone, and 260 check at most 200 for one IP
  - Added later: 100 correct logins at the same moment from one IP all succeed; attempts still being checked give the busy message, not the lockout message; an attempt whose check never finished counts for only 1 minute
  - _Requirements: 10.8, 11.3, 11.7, 11.9, 11.11_

### Phase 7: Sessions and permissions

- [x] 19. Create and validate sessions
  - Files: `src/lib/auth/session.ts`, `src/lib/auth/index.ts`, `src/lib/db/queries/sessions.ts`, `tests/integration/setup/next-mocks.ts`, `tests/integration/session.test.ts`
  - Tests: 24-hour and 30-day expiry that does not move with use; only the token hash is stored; a new session replaces the old one, also with parallel logins; expired, unknown and deactivated users' sessions are rejected; cookie is HTTP-only, SameSite=Lax, and Secure in production
  - _Requirements: 2.5, 10.3, 10.4, 10.11, 10.12, 10.13, 12.1, 12.4, 12.5, 12.6, 12.8_

- [x] 20. Add `requireAuth`, `requireRole` and the 403 page
  - Create `/login` with only a title and the session expired message. Task 26 adds the form.
  - Files: `src/lib/auth/permissions.ts`, `src/lib/auth/index.ts`, `src/app/403/page.tsx`, `src/app/login/page.tsx`, `src/lib/i18n/messages/ar.ts`, `tests/integration/permissions.test.ts`
  - Tests: no cookie redirects to `/login`; an expired or invalid session redirects with the expired message; a deactivated user is rejected; every role against every allowed role
  - _Requirements: 12.1, 12.2, 12.8, 17.1, 17.2, 17.3, 17.4_

- [x] 21. Add the three dashboards
  - Add the navigation and simple placeholder content. `/` sends users to their dashboard or to `/login`. Task 27 adds the logout button.
  - Files: `src/app/page.tsx`, `src/app/admin/dashboard/page.tsx`, `src/app/teacher/dashboard/page.tsx`, `src/app/student/dashboard/page.tsx`, `src/components/layout/Navigation.tsx`, `src/components/layout/NavLink.tsx`, `src/lib/i18n/messages/ar.ts`, `tests/integration/permissions.test.ts`, `tests/unit/auth/authorization-coverage.test.ts`
  - Tests: each dashboard accepts only its role; a scan of `src/app/` fails if a page, Server Action or API route has no permission check and is not on the short public list
  - _Requirements: 17.5, 17.6, 17.7, 20.4, 20.5, 20.6, 20.7_

### Phase 8: Activation (removed)

- [x] 22. ~~Issue and check activation codes~~ **Removed on 2026-12-27**
  - The site has no activation codes.

- [x] 23. ~~Build the activation Server Action~~ **Removed on 2026-12-27**
  - The first login is the same as every other login (task 47).

- [x] 24. ~~Build the activation page~~ **Removed on 2026-12-27**
  - `/activate` does not exist any more. What it tested for `/login` (10.15) stays in `tests/integration/permissions.test.ts`.

### Phase 9: Login and logout

- [x] 25. Build the login Server Action
  - Task 47 changed it to a login without a password. The tests below are the ones that are left.
  - Files: `src/app/actions/auth.ts`, `src/lib/auth/login-user.ts`, `src/lib/auth/index.ts`, `src/lib/db/queries/users.ts`, `tests/integration/login.test.ts`
  - Integration tests on the real database:
    - each role logs in and is sent to its dashboard; 24-hour session, or 30 days with "تذكرني"
    - phone accepted in other formats and with Arabic digits; the right person is found when two share a phone
    - the lockout message and the busy message are the same for unknown accounts
    - success clears failures; a second login ends the first session
    - a deactivation during login does not leave a session, and never deadlocks
    - no secrets in audit entries or logs
  - _Requirements: 5.3, 10.2, 10.3, 10.4, 10.5, 10.7, 10.8, 10.9, 10.10, 11.1, 11.3, 11.8, 11.9, 11.11, 12.5, 13.3, 13.6, 14.11, 20.1, 20.2, 20.3_

- [x] 26. Build the login form
  - Files: `src/app/login/page.tsx`, `src/components/auth/LoginForm.tsx`, `src/lib/i18n/messages/ar.ts`, `tests/unit/components/login-form.test.tsx`
  - Tests: the phone number, the ID number and "تذكرني" are shown, and nothing else; the session expired message is shown when needed; review with the `arabic-rtl-review` skill
  - _Requirements: 10.1, 12.2_

- [x] 27. Add logout
  - Files: `src/app/actions/auth.ts`, `src/components/layout/LogoutButton.tsx`, `src/components/layout/Navigation.tsx`, `src/app/403/page.tsx`, `src/lib/i18n/messages/ar.ts`, `tests/integration/logout.test.ts`
  - Tests: logout deletes the session, clears the cookie and redirects to `/login`; the old token no longer works; it also works with an expired session, and clears the cookie when the database fails; the button is on every page that needs a login
  - _Requirements: 12.3, 12.7, 20.4, 20.5, 20.6_

### Phase 10: Admin account pages

- [x] 28. Build the account list
  - Add the link to it in the navigation of admins. Before this task, the page does not exist.
  - Files: `src/app/admin/accounts/page.tsx`, `src/components/accounts/AccountList.tsx`, `src/components/accounts/AccountFilters.tsx`, `src/components/ui/Select.tsx`, `src/components/ui/Pagination.tsx`, `src/components/ui/StatusBadge.tsx`, `src/components/layout/Navigation.tsx`, `src/app/actions/account-management.ts`, `src/lib/accounts/`, `src/lib/db/queries/users.ts`, `src/lib/i18n/messages/ar.ts`, `tests/integration/account-list.test.ts`
  - Integration tests: 20 per page; sort order; search by part of a name or phone, also with Arabic digits; role and status filters, alone and together; deactivated accounts are marked; only `****1234` is returned, never the HMAC; teachers and students are refused
  - _Requirements: 5.6, 13.1, 13.2, 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 19.8, 20.4_

- [x] 29. Build the create account Server Action
  - Files: `src/app/actions/account-management.ts`, `src/lib/accounts/create-account.ts`, `src/lib/accounts/change.ts`, `src/lib/accounts/form-rules.ts`, `src/lib/accounts/index.ts`, `src/lib/db/queries/users.ts`, `tests/integration/account-create.test.ts`
  - Integration tests on the real database:
    - creates a teacher and a student who can log in immediately
    - duplicate ID, also with two parallel requests; invalid phone and ID; a shared phone is accepted
    - role ADMIN is refused even if the request is changed by hand
    - teachers, students and visitors are refused
    - `account_created` has only the account's ID, name and role; the user and the audit entry are saved together or not at all
  - _Requirements: 4.2, 4.3, 4.4, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11, 13.3, 13.6, 14.2, 14.16, 16.5, 17.6_

- [x] 30. Build the create account page
  - Files: `src/app/admin/accounts/create/page.tsx`, `src/components/accounts/CreateAccountForm.tsx`, `src/components/accounts/use-account-form.ts`, `src/components/ui/ButtonLink.tsx`, `src/lib/i18n/messages/ar.ts`, `tests/unit/components/create-account-form.test.tsx`
  - Tests: the role list has only teacher and student; after creating, the page says that the user can log in, without the ID number; review with the `arabic-rtl-review` skill
  - _Requirements: 4.1, 4.5, 4.11_

- [x] 31. Edit accounts
  - Files: `src/app/admin/accounts/[id]/edit/page.tsx`, `src/components/accounts/EditAccountForm.tsx`, `src/app/actions/account-management.ts`, `src/lib/accounts/edit-account.ts`, `src/lib/accounts/index.ts`, `src/lib/db/queries/users.ts`, `src/lib/i18n/messages/ar.ts`, `tests/integration/account-edit.test.ts`
  - Integration tests on the real database: name, phone and ID changes each write their own audit entry; unchanged fields write none; the user can log in with the new phone or ID and not the old one; duplicate ID and invalid formats change nothing; a role sent by hand is ignored; the page shows only the masked ID; other roles are refused
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 13.1, 13.3, 14.5, 14.6, 14.7, 14.16_

- [x] 32. Deactivate and reactivate accounts
  - Files: `src/components/accounts/AccountActions.tsx`, `src/components/accounts/AccountList.tsx`, `src/app/actions/account-management.ts`, `src/lib/accounts/account-status.ts`, `src/lib/accounts/index.ts`, `src/lib/db/queries/users.ts`, `src/lib/i18n/messages/ar.ts`, `tests/integration/account-status.test.ts`
  - Integration tests on the real database: deactivation ends the session at once, blocks login, deletes no other records and writes its audit entry; admins cannot deactivate themselves; two admins deactivating each other at the same time leave one active; reactivation restores the login; opening pages changes nothing; other roles are refused
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.7, 5.8, 5.9, 6.1, 6.2, 6.3, 6.4, 14.3, 14.4, 14.16_

- [x] 33. ~~Reset a user's login~~ **Removed on 2026-12-27**
  - Without passwords there is nothing to reset. A wrong or misused number is changed with task 31.

### Phase 11: Admin command and seeds

- [x] 34. Add the create-admin command
  - Files: `scripts/create-admin.ts`, `src/lib/accounts/create-admin.ts`, `src/lib/accounts/index.ts`, `package.json`, `package-lock.json`, `tests/integration/create-admin.test.ts`
  - Integration tests: the script runs as a separate process, creates an admin who can log in, and prints neither number; missing or invalid arguments and a duplicate ID exit with an error and save nothing; `admin_created` has no secrets
  - _Requirements: 13.3, 16.1, 16.2, 16.3, 16.4_

- [x] 35. Add the production seed
  - Files: `prisma/seed.ts`, `package.json`, `docs/deployment.md`, `tests/integration/seed-prod.test.ts`
  - Integration tests: creates one admin who can log in, and prints neither number; refuses if any admin exists, also a deactivated one; missing or invalid `ADMIN_*` saves nothing; writes `system_initialized`
  - _Requirements: 15.1, 15.3, 15.4, 15.5, 18.4_

- [x] 36. Add the development seed
  - Files: `scripts/dev-seed.ts`, `package.json`, `tests/integration/seed-dev.test.ts`
  - Integration tests: creates one admin, two teachers and three students who can log in; running it twice does not fail or duplicate; refuses with the exact error when `NODE_ENV=production`
  - _Requirements: 15.6, 15.7_

- [ ] 37. 👤 **YOU**: Create your admin account and try the app
  - Run the production seed first, because it refuses to run when an admin already exists:

    ```bash
    cd "/Users/mohammadsbetany/GitHub Projects/Alakademia-Al3lmeya"
    npm run seed:prod
    ```

    ```bash
    npm run seed:dev
    npm run dev
    ```

  - Open http://localhost:3000/login and log in with the phone number and ID number that you wrote in `.env`. Never paste them in a chat.
  - Files: none
  - Check: you reach the admin dashboard, and the account list shows your account and the 6 test accounts
  - _Requirements: 15.1, 15.6_

### Phase 12: End-to-end tests

- [x] 38. Set up Playwright and test login and RTL
  - Run against the production build on port 3100 with its own `alakademia_test_e2e` database, never `alakademia_dev`. Test at 360×640 and 1280×720.
  - Files: `playwright.config.ts`, `tests/e2e/global-setup.ts`, `tests/e2e/login-flow.spec.ts`, `tests/e2e/arabic-rtl.spec.ts`, `package.json`, `.gitignore`
  - Tests: login and logout for each role; wrong ID number; lockout on the 6th try; expired session message; RTL, Arabic font, number fields left-to-right and no horizontal scrolling
  - _Requirements: 1.3, 3.1, 3.3, 3.5, 10.1, 10.10, 11.1, 12.2, 12.3, 12.7_

- [x] 39. Test account management in the browser
  - Files: `tests/e2e/account-management.spec.ts`
  - Tests: admin creates a student, and the student logs in immediately; search and filters; edit, and the student is logged out after a change of the phone or ID number; deactivate and reactivate with the dialog; cancelling a dialog changes nothing; after creating, the page never shows the ID number
  - _Requirements: 4.1, 4.2, 4.5, 5.6, 5.9, 6.4, 7.5, 19.3, 19.4, 19.5, 19.8_

- [x] 40. Test page permissions and accessibility in the browser
  - Let the development server accept a phone's address through `PHONE_HOST`, for task 41.
  - Files: `tests/e2e/permissions.spec.ts`, `tests/e2e/accessibility.spec.ts`, `next.config.ts`
  - Tests: every protected page with every role and with no login; keyboard use in RTL; visible focus; touch target size; color contrast; page and network responses contain no full ID number or HMAC
  - _Requirements: 13.1, 13.2, 17.3, 17.4, 17.5, 19.6, 20.7_

### Phase 13: Final check

- [ ] 41. 👤 **YOU**: Check the pages on your Android phone and iPhone
  - **One session for all phone tests:** `docs/phone-test.md`, steps 1–5 (and the logout in 29, 36, 44). It covers this task.
  - Connect the phones and the Mac to the same trusted Wi-Fi. The numbers of the test accounts are public and are enough to log in, so stop the server with Control + C when you finish.

    ```bash
    cd "/Users/mohammadsbetany/GitHub Projects/Alakademia-Al3lmeya"
    export PHONE_HOST=$(ipconfig getifaddr en0)
    echo "Open on the phone: http://$PHONE_HOST:3000/login"
    npm run dev -- -H 0.0.0.0
    ```

  - Files: none
  - Check: Arabic text and layout, the number keyboard, "تذكرني", login, logout and the confirmation dialogs
  - _Requirements: 3.1, 3.3, 10.1_

- [x] 42. Check every requirement
  - Run the full `check` script and all end-to-end tests. Review with the `permission-review` and `arabic-rtl-review` skills.
  - Go through every criterion in `requirements.md` and show in the chat the test or file that proves it. Report anything missing instead of marking it done.
  - Files: `.kiro/specs/foundation-auth/tasks.md`, plus fixes if a check fails
  - Tests: all unit, integration and end-to-end tests, and the production build
  - _Requirements: all_

- [x] 43. Send security headers
  - Added by the security review. Built before task 28, but numbered last so the other numbers stay.
  - Files: `src/proxy.ts`, `next.config.ts`, `src/app/not-found.tsx`, `src/app/error.tsx`, `src/lib/i18n/messages/ar.ts`, `tests/integration/built-server.test.ts`, `tests/integration/setup/built-server.ts`, `tests/unit/components/error-page.test.tsx`
  - Tests, on the built server: the headers of a public page, a private page, a redirect, a missing page, a failed page and a file; a new nonce for each request on every script; a Server Action with a foreign Origin; no secrets or server code in the browser files
  - _Requirements: 17.8, 17.9, 17.10, 17.11, 17.12, 17.13, 17.14, 17.15_

- [x] 44. Keep the details of errors out of the log and the pages
  - Added by the security review. Built before task 28.
  - Files: `src/lib/security/log-error.ts`, `src/instrumentation.ts`, `src/instrumentation-node.ts`, `src/app/global-error.tsx`, `tests/integration/built-server.test.ts`, `tests/unit/security/log-error.test.ts`, `tests/integration/log-error.test.ts`, `tests/unit/components/error-page.test.tsx`
  - Tests: the log of the built server after a failed page has the name, the code and the route, but no message; a real error of Prisma with values; the error page for a failed layout
  - _Requirements: 17.15, 17.16_

### Phase 14: Login without a password (2026-12-27)

The project owner decided that the phone number and the ID number are the whole login, for every role. These tasks change what the tasks above built.

- [x] 45. Write the new design and task list
  - Files: `.kiro/specs/foundation-auth/design.md`, `.kiro/specs/foundation-auth/tasks.md`
  - Tests: none; the requirements were changed before
  - _Requirements: none of its own_

- [x] 46. Lock an ID number after 20 failures
  - The key order becomes phone + ID, phone, ID, IP.
  - Files: `src/lib/auth/rate-limit.ts`, `tests/integration/rate-limit.test.ts`
  - Tests: the 20th failure with different phones locks the ID number, and the right phone is then refused too; other ID numbers are free; 40 parallel requests check at most 20; mixed parallel requests do not deadlock; the audit entry has neither the ID number nor its HMAC
  - _Requirements: 11.6, 11.7, 11.8, 11.9, 11.13, 14.15_

- [x] 47. Log in with the phone number and ID number only
  - Remove passwords, activation, login reset and one-time codes from the code, pages, texts and tests, and the package `@node-rs/argon2`.
  - The user is found and locked in one statement, so an account that admin changes at the same moment is refused.
  - Files: `src/lib/auth/`, `src/lib/accounts/`, `src/lib/db/queries/`, `src/app/actions/`, `src/app/login/page.tsx`, `src/components/`, `src/lib/i18n/messages/ar.ts`, `package.json`, `package-lock.json`, `tests/`
  - Tests: the first login of all three roles; right phone with wrong ID, wrong phone with right ID and two unknown numbers give the same answer; a shared phone; Arabic and Persian digits; a deactivated account; `/activate` gives the normal 404; no ID number or HMAC in a response, log, audit entry or URL
  - _Requirements: 4.2, 4.5, 6.3, 10.1, 10.2, 10.3, 10.4, 10.5, 10.7, 10.9, 10.15, 11.3, 11.8, 11.9, 11.11, 13.3, 14.11, 14.15_

- [x] 48. Drop the columns and the table of passwords and codes
  - One new migration. The older ones do not change.
  - Files: `prisma/schema.prisma`, `prisma/migrations/<timestamp>_login_without_password/migration.sql`, `tests/integration/login-migration.test.ts`, `tests/integration/schema.test.ts`
  - Tests, on a database with only the older migrations and with users, sessions, codes, attempts, locks and audit entries: users, sessions, attempts, locks and audit entries stay the same, also `password_set` and `password_reset`; the audit triggers still work; the new index exists
  - _Requirements: 2.1, 2.4, 2.6, 2.9, 2.12, 2.13_

- [x] 49. End the sessions when admin changes the phone or ID number
  - Files: `src/lib/accounts/edit-account.ts`, `src/lib/auth/session.ts`, `src/lib/db/queries/sessions.ts`, `src/app/actions/account-management.ts`, `tests/integration/account-edit.test.ts`
  - Tests: a change of the phone, the ID or both ends the session of another user at once; a change of only the name, or of nothing, keeps it; an admin who changes their own numbers stays logged in; a login with the old numbers at the same moment leaves no session, in both orders
  - _Requirements: 7.5, 7.6_

- [x] 50. Remove codes and passwords from the scripts and the documents
  - Files: `scripts/`, `prisma/seed.ts`, `docs/deployment.md`, `.kiro/steering/database.md`, `.kiro/steering/testing.md`, `.kiro/specs/academic-structure/`, `tests/integration/create-admin.test.ts`, `tests/integration/seed-prod.test.ts`, `tests/integration/seed-dev.test.ts`, `tests/e2e/`
  - Tests: the accounts made by each script can log in; `create-admin` and `seed:prod` print neither the phone number nor the ID number
  - _Requirements: 15.1, 16.2, 16.3_

- [x] 51. Fix what the security review of the new login found
  - Files: `src/lib/accounts/`, `src/app/actions/`, `src/components/accounts/EditAccountForm.tsx`, `src/lib/db/queries/sessions.ts`
  - Tests: in `account-edit.test.ts`, `account-create.test.ts`, `create-admin.test.ts` and `logout.test.ts`; each failed before the fix
  - _Requirements: 7.7, 7.8, 12.9, 13.8_

- [x] 52. Read pasted lines
  - Files: `src/lib/accounts/paste.ts`
  - Tests: `tests/unit/accounts/paste.test.ts`
  - _Requirements: 22.2, 22.3, 22.4, 22.5, 22.11_

- [x] 53. Create many accounts in one transaction
  - Files: `src/lib/accounts/create-many.ts`, `src/lib/accounts/create-account.ts`, `src/lib/db/queries/users.ts`, `src/app/actions/account-management.ts`
  - Tests: `tests/integration/account-create-many.test.ts`
  - _Requirements: 22.1, 22.7, 22.8, 22.10, 22.11, 22.12_

- [x] 54. The page, its texts and its part of the guide
  - Files: `src/app/admin/accounts/create-many/page.tsx`, `src/components/accounts/CreateManyForm.tsx`, `src/components/accounts/PastedLines.tsx`, `docs/user-guide/admin.md`
  - Tests: `tests/unit/components/create-many-form.test.tsx`, `tests/e2e/create-many.spec.ts`
  - _Requirements: 22.1, 22.6, 22.9, 22.10, 22.12, 22.13_

- [x] 55. Numbers of another form: rules, login and database
  - Files: `src/lib/security/normalize.ts`, `hmac.ts`, `src/lib/auth/form-rules.ts`, `src/components/auth/`, `src/components/ui/`, `prisma/migrations/20261228220000_numbers_of_another_form/`
  - Tests: every number of the old rules keeps its form and HMAC; the other forms; login, locks and uniqueness with them; the database refuses another form
  - _Requirements: 23.2 to 23.7, 23.9 to 23.11_

- [x] 56. Numbers of another form: warnings for admin
  - Files: `src/lib/accounts/`, `src/app/actions/account-management.ts`, `src/components/accounts/`, `src/lib/academics/warnings.ts`
  - Tests: warning, confirmation and audit entry for a new account and for each changed number; wrong roles; the dialog
  - _Requirements: 23.1, 23.8_

- [x] 57. Many accounts with numbers of another form
  - Files: `src/lib/accounts/paste.ts`, `src/lib/accounts/create-many.ts`, `src/lib/accounts/create-account.ts`, `src/components/accounts/CreateManyForm.tsx`, `PastedLines.tsx`, `NumberWarnings.tsx`
  - Tests: lines whose first zero may be missing; one confirmation for all lines; the codes in each audit entry; wrong roles
  - _Requirements: 22.14, 22.15_

## Later work (2026-12-28)

Work on the whole site after the plan above, by branches that the project manager reviewed and merged. Each line names the criteria or the design section that describe it. No numbers, so a later task keeps its own.

- [x] `lane/desktop-ideas`, idea 7: the accounts are a table from 64rem. _Requirements: 19.9_
- [x] `lane/hosting-list`: Node.js 24.15 or newer, not 25. _Requirements: 1.1_
- [x] `lane/sec-input`: a name has no sign without a shape, and a search with `contains` goes through `queries/like.ts`. _Requirements: 13.8; `docs/security-plan.md`_
- [x] `lane/desktop-ideas`, idea 9: more links in the header from 64rem. _Requirements: 20.11_
- [x] `lane/look`, `lane/desktop-look`, `lane/small-ux`: one look for filters, status, ways back and dialogs, the pages at desktop width, a clean printed page, `confirmLabel`. _Design: "Shared UI Parts"_
- [x] `lane/a11y`: keyboard and screen reader on all pages. _Requirements: 3.13_
- [x] `lane/arabic-search`: the search of names in every spelling, migration `20261228100000_arabic_search`. _Requirements: 19.3_
- [x] `lane/failures`, `lane/speed-grades`: `SESSION_SETTINGS` with `statement_timeout` and `jit`, and a socket that ends after 35 seconds of silence. _Design: "Prisma Schema", the client; `security-operations` §4.4_
- [x] `lane/sec-audit`: the triggers on `users` against DELETE and TRUNCATE, migration `20261228110000_accounts_never_deleted`. _Requirements: 5.10_
- [x] `lane/empty-states`: `/403` with the status 403 and the navigation, the pages for an address without a page, `findVisitor()`, a title for every tab. _Requirements: 3.8, 17.4, 17.15_
- [x] `lane/slow-net`: the site on a slow or lost connection, and no page loaded in advance. _Requirements: 3.9 to 3.12_
- [x] `lane/second-admin`: an admin creates another admin in the form, with the warning W59; `create-admin` makes the first admin too and asks for the name of the database. _Requirements: 4.1, 4.6, 4.11, 4.12, 16.4 to 16.7_
- [x] `lane/arabic-words`: the words that the owner chose, `docs/arabic-wording-questions.md`, questions 21. _Requirements: 5.3, 10.7_

## Requirements Coverage

Each entry shows a requirement criterion and the tasks that build or test it. Task 42 checks all of them again and is not counted here.

| Requirement | Criterion → tasks |
|---|---|
| 1. Project Initialization | 1.1 → 1; 1.2 → 4, 6; 1.3 → 1, 2, 6, 38; 1.4 → 1, 2, 6; 1.5 → 3, 5; 1.6 → 1, 2; 1.7 → 9; 1.8 → 1 |
| 2. Database Schema Foundation | 2.1 → 6, 7, 48; 2.2 → 6, 7; 2.3 → 6, 7; 2.4 → 48; 2.5 → 6, 7, 19; 2.6 → 6, 7, 48; 2.7 → 6, 7; 2.8 → 6, 7; 2.9 → 6, 7, 48; 2.10 → 6, 7; 2.11 → 13; 2.12 → 8, 48; 2.13 → 6, 7, 48; 2.14 → 6, 7 |
| 3. Arabic RTL Layout Foundation | 3.1 → 9, 38, 41; 3.2 → 9, 11; 3.3 → 9, 38, 41; 3.4 → 9; 3.5 → 9, 38; 3.6 → 9; 3.7 → 10, 11 |
| 4. Admin Account Creation | 4.1 → 30, 39; 4.2 → 29, 39, 47; 4.3 → 29; 4.4 → 29; 4.5 → 30, 39, 47; 4.6 → 29; 4.7 → 12, 29; 4.8 → 12, 29; 4.9 → 12, 29; 4.10 → 7, 29; 4.11 → 29, 30 |
| 5. Account Deactivation | 5.1 → 32; 5.2 → 32; 5.3 → 25, 32; 5.4 → 32; 5.5 → 32; 5.6 → 28, 39; 5.7 → 32; 5.8 → 32; 5.9 → 32, 39 |
| 6. Account Reactivation | 6.1 → 32; 6.2 → 32; 6.3 → 32, 47; 6.4 → 32, 39 |
| 7. Account Editing | 7.1 → 31; 7.2 → 31; 7.3 → 31; 7.4 → 31; 7.5 → 39, 49; 7.6 → 49; 7.7 → 51; 7.8 → 51 |
| 8. Password Reset | removed on 2026-12-27 |
| 9. First Login and Password Setup | removed on 2026-12-27 |
| 10. User Authentication | 10.1 → 26, 38, 41, 47; 10.2 → 25, 47; 10.3 → 19, 25, 47; 10.4 → 19, 25, 47; 10.5 → 25, 47; 10.6 removed; 10.7 → 25, 47; 10.8 → 18, 25; 10.9 → 17, 25, 47; 10.10 → 25, 38; 10.11 → 19; 10.12 → 19; 10.13 → 19; 10.14 removed; 10.15 → 47 |
| 11. Login Rate Limiting | 11.1 → 17, 25, 38; 11.2 → 17; 11.3 → 18, 25, 47; 11.4 → 17; 11.5 → 17; 11.6 → 17, 46; 11.7 → 17, 18, 46; 11.8 → 25, 46, 47; 11.9 → 18, 25, 46, 47; 11.10 → 15, 17; 11.11 → 18, 25, 47; 11.12 → 15, 17; 11.13 → 46 |
| 12. Session Management | 12.1 → 19, 20; 12.2 → 20, 26, 38; 12.3 → 27, 38; 12.4 → 7, 19; 12.5 → 19, 25; 12.6 → 19; 12.7 → 27, 38; 12.8 → 19, 20; 12.9 → 51 |
| 13. ID Number Security | 13.1 → 28, 31, 40; 13.2 → 28, 40; 13.3 → 16, 25, 29, 31, 34, 47; 13.4 → 13; 13.5 → 13; 13.6 → 12, 25, 29; 13.7 → 13; 13.8 → 51 |
| 14. Audit Log Foundation | 14.1 → 16; 14.2 → 29; 14.3 → 32; 14.4 → 32; 14.5 → 31; 14.6 → 31; 14.7 → 31; 14.8 removed; 14.9 removed; 14.10 → 17; 14.11 → 17, 25, 47; 14.12 → 8; 14.13 → 15, 16; 14.14 → 16; 14.15 → 16, 46, 47; 14.16 → 16, 29, 31, 32 |
| 15. Database Seed Data | 15.1 → 35, 37, 50; 15.2 removed; 15.3 → 35; 15.4 → 35; 15.5 → 35; 15.6 → 36, 37; 15.7 → 36 |
| 16. Admin Creation Command | 16.1 → 34; 16.2 → 34, 50; 16.3 → 34, 50; 16.4 → 34; 16.5 → 29 |
| 17. Authorization Enforcement | 17.1 → 20; 17.2 → 20; 17.3 → 20, 40; 17.4 → 20, 40; 17.5 → 21, 40; 17.6 → 21, 29; 17.7 → 21; 17.8 → 43; 17.9 → 43; 17.10 → 43; 17.11 → 43; 17.12 → 43; 17.13 → 43; 17.14 → 43; 17.15 → 43, 44; 17.16 → 44 |
| 18. Environment Configuration | 18.1 → 3; 18.2 → 3, 5; 18.3 → 3, 5; 18.4 → 3, 35; 18.5 → 3; 18.6 → 3; 18.7 → 3; 18.8 → 6, 10; 18.9 → 3, 15 |
| 19. Account Listing and Search | 19.1 → 28; 19.2 → 28; 19.3 → 28, 39; 19.4 → 28, 39; 19.5 → 28, 39; 19.6 → 28, 40; 19.7 → 28; 19.8 → 28, 39 |
| 20. Role Dashboards | 20.1 → 25; 20.2 → 25; 20.3 → 25; 20.4 → 21, 27, 28; 20.5 → 21, 27; 20.6 → 21, 27; 20.7 → 21, 40 |
| 21. Phone Number Formats | 21.1 → 12; 21.2 → 12; 21.3 → 12; 21.4 → 12; 21.5 → 12 |
| 22. Creating Many Accounts | 22.1 → 53, 54; 22.2 → 52; 22.3 → 52; 22.4 → 52; 22.5 → 52; 22.6 → 54; 22.7 → 53; 22.8 → 53; 22.9 → 54; 22.10 → 53, 54; 22.11 → 52, 53; 22.12 → 53, 54; 22.13 → 54; 22.14 → 57; 22.15 → 57 |
| 23. Numbers of Another Form | 23.1 → 56; 23.2 → 55; 23.3 → 55; 23.4 → 55; 23.5 → 55; 23.6 → 55; 23.7 → 55; 23.8 → 56; 23.9 → 55; 23.10 → 55; 23.11 → 55 |

**Total:** 200 of 200 criteria in 21 requirements are covered by at least one task. Requirements 8 and 9 and the criteria 10.6, 10.14, 14.8, 14.9, 15.2 are removed.

Added on 2026-12-28, built by the work under "Later work" and not in the table: 3.8 to 3.13, 4.12, 5.10, 16.6, 16.7, 19.9 and 20.8 to 20.12. With them there are 215 criteria.
