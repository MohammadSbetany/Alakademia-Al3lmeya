# Design Document

**Status:** written 2026-12-27, approved by the project manager 2026-12-27. Requirements: [requirements.md](requirements.md) (85 criteria since 2026-12-28). Builds on [foundation-auth](../foundation-auth/design.md) (FA), [academic-structure](../academic-structure/design.md) (AS), [books-library](../books-library/design.md) (BL) and [exam-taking](../exam-taking/design.md) (ET).

Numbers such as 3.7 are criteria of the requirements. "§3" is a section of this document. §11 says what was tested, §12 what was not, and [coverage.md](coverage.md) the proof of each criterion. The first code and the scripts that measured it were deleted with task 26; Git keeps them.

## 1. Overview and key decisions

| # | Decision | Reason |
|---|----------|--------|
| D1 | One limit in `src/proxy.ts`, counted in the memory of the server | Every page, action and route passes there before any work. It protects the database, so it must not need it |
| D2 | The site recognizes its own session token by a mark inside the token | 500 students share one address, so logged-in users must not be counted by address. The proxy knows them without the database, also after a restart. The first try shared a list with the pages through `globalThis`; the Next.js guide of `proxy` warns against this |
| D3 | Two windows for a session: a minute, and 10 seconds | A limit for a minute alone still lets 600 requests arrive at once |
| D4 | Pages loaded in advance stop at half of the limit | They are most of the requests (64 of 65 on the largest page), and nobody notices when one is missing |
| D5 | The rights of the database are a function `set_site_rights()` in a migration | The list changes together with the tables, and the restore calls the same function |
| D6 | The site stops only for two mistakes: another time zone, and another `HMAC_SECRET` | Both would save wrong data. Everything else is an alarm, because a stopped site is worse during an exam |
| D7 | The site sends no alarms. It answers an address that a free service watches | No account, no cost, no chosen host, and it also notices a dead server |
| D8 | Backups are encrypted for a public key, in the `age` format | Who breaks into the server can read no old backup. A backup opens without our code |
| D9 | A new secret goes around the old one | ID numbers are not saved, so they cannot be hashed again. This way nobody types 500 ID numbers |
| D10 | One server | The limits and the counter of errors are in its memory. With two servers each has its own, and the real limit is up to twice as high |

```
src/proxy.ts                         # limit, then the headers as before
src/lib/security/request-limit.ts    # counters
src/lib/security/session-token.ts    # newToken, isOwnToken
src/lib/security/busy-answer.ts      # the answer 429
src/lib/operations/                  # index.ts, cleanup.ts, alarms.ts, start-checks.ts, secret-check.ts, error-count.ts
src/lib/db/queries/operations.ts     # all queries of this spec
src/lib/backup/                      # env.ts, postgres.ts, upload.ts, save.ts, restore.ts, books.ts; only for the commands
src/lib/db/queries/backup.ts         # the queries of the backup and the restore
src/app/api/health/route.ts, src/app/api/health/alarms/route.ts
src/app/admin/site-status/page.tsx
scripts/                             # deploy-database, backup, restore, restore-books, add-secret, end-sessions, check-deployment, check-exams
docs/deployment.md, docs/incident-plan.md
```

## 2. The limit

### 2.1 Who is counted

| Request | Counted for | Limits | Setting |
|---------|-------------|--------|---------|
| Token with a right mark, `/api/attempts/…` or `/api/exams/<id>/attempt` | Session, own counter `exam:` | 240 a minute | - |
| Token with a right mark, everything else | Session | 120 in 10 seconds and 600 a minute; half for `next-router-prefetch` | `LIMIT_SESSION_PER_MINUTE`, at least 300 |
| Everything else | Address, by `getIpNetwork()` | 3,000 a minute | `LIMIT_VISITORS_PER_MINUTE`, at least 1,500 |

Not counted: what the matcher of the proxy already leaves out (`_next/static`, `fonts`, `images`, `pdfjs`), and exactly `/icon.svg`, `/apple-icon.png`, `/manifest.webmanifest` and `/api/health`. These four are a list in the function, only for GET and HEAD, because a Server Action can be sent to any address. The matcher stays as it is, because a mistake there gives pages without a security policy.

Two ways around the limit were found in task 24. A missing file in `fonts`, `images` or `pdfjs` drew the whole 404 page: `next.config.ts` now sends it to a missing file of `/_next/static`, which costs almost nothing. `/_next/image` asked the site itself without an address, and so started the alarm "configuration": it is off (`images.unoptimized`), because no page uses it.

**`skipProxyUrlNormalize: true` in `next.config.ts` is needed.** Without it, Next.js removes `next-router-prefetch` before the proxy sees the request, so pages loaded in advance would count like clicks (found in task 3). With it, Next.js builds the address from the Host header. A header such as `x/icon.svg?` would then hide the real path, so the path counts only when the Host header is a plain host name.

Counters are kept by the hash of the token, never the token. FA allows one session for each user, so a session is a user. Someone who logs in again and again collects several right tokens and gets the limit for each one. Each login costs 3 visitor requests and leaves a record, and the page still finds no session. The host must stop a real flood (§9).

### 2.2 The token

It stays 64 hex characters, so the cookie, the hash in the database and the old tests do not change: 32 random (128 bits), and 32 of `HMAC(key, random)`. The key is `HMAC(HMAC_SECRET, 'session token')`, or made from the last extra secret (§7.2), so it is never the key of the ID numbers. The comparison takes the same time for every value. **The mark decides only who is counted.** `requireAuth()` still asks the database.

Sessions from before this change have no mark. Until their next login they count for their address.

### 2.3 The counter

`countRequest(key, max, now, windowMs)` returns false when `max` requests were already answered. A refused request is not counted, so pages loaded in advance cannot fill the other half. A window has a fixed start. At its end the whole map is replaced, so there is no job to clean it. At most 100,000 keys in each map; beyond this, new keys are answered without counting.

The check of the 10 seconds comes first. When it refuses, the minute is not counted.

### 2.4 The answer 429

`Retry-After` until the end of the window that refused, `Cache-Control: no-store`.

- **HTML** when `sec-fetch-mode` is `navigate` or `accept` contains `text/html`: a small page with `lang="ar" dir="rtl"`, the text `auth.busy` and a link to the same page. The address of the link is empty, so nothing of the request comes back in the answer. It has no script and no style, so it needs no nonce, and gets the policy header like every page.
- **JSON** `{ "success": false, "error": "auth.busy" }` for the rest.

What the browser then does, tried in Chromium on the built site at 360 px (`tests/e2e/limit.spec.ts`):

| Where | Result |
|-------|--------|
| A full load | The small page. Its link loads the same address |
| Click on a link | Next.js cannot use the answer, loads the page fully and shows the small page |
| Page loaded in advance | Nothing. The later click works, without a full load. Since 2026-12-28 the site loads no page in advance (`components/ui/Link.tsx`); the limit stays for other programs |
| Form with `useChange` or `send`, attendance, form of an account | A message. The form keeps its values |
| Search of students, teachers, accounts and questions, and the logout | `auth.busy` beside the form. The words and the chosen students stay |
| Login form | `auth.busy` in the form, which keeps what was typed. 1.7 also allows the error page; before the code of the page is loaded, that one still comes |
| Reader | "تعذّر تحميل الصفحة…" with "إعادة المحاولة" |
| Start of an exam | `auth.busy`. The answers before the exam stay |
| Exam page, practice exam | Any answer that is not 200 or 403 counts as lost: it keeps the choices and sends them later without a click (ET 5.4) |

Three things did not work before task 4:

- **A plain `<form action={serverAction}>`** gives a refused action to the error page, which removes the form and all other forms on the page. The five searches and the logout now use `ActionForm`, which catches it. A new form of this kind must use it too.
- **A refused start of an exam** loaded the page again. That request can be refused too, and then the browser leaves the page with all answers. After a 429 it is not loaded again.
- **Two running exams on one page** (dashboard, list of exams) loaded the page again without end, about 50 requests a second, because both boxes used the same time stamp for "the back button brought this page". It was there before the limit, but with the limit the student got the small page. Each box now has its own stamp.

### 2.5 No address

`getTrustedIpAddress()` returns null, the request is answered (1.12), and the configuration error is noted for the alarm. Today it writes a line for every request. It gets a limit of one line a minute.

## 3. Cleanup

One more entry in `JOBS` of `src/instrumentation-node.ts`. Four parts, each fails alone:

| Part | Rows |
|------|------|
| Attempts that failed or have no result | `successful IS DISTINCT FROM true` and older than 30 days |
| Successful attempts | Older than 12 months |
| Locks | `locked_until` more than one day ago |
| Sessions | `expires_at` in the past |

Each part deletes 5,000 rows with `FOR UPDATE SKIP LOCKED` in its own transaction, until fewer than 5,000 were found, at most 200 times in a run. Two servers then take different rows. A new index `login_attempts (attempted_at)` serves the cleanup and the alarm. When all parts succeeded, `site_state` gets `cleanup`; the later time stays when two servers save at once.

The login limits look 15 minutes back and the oldest deleted row is 30 days old, so they never meet.

## 4. The database

### 4.1 Roles

| Role | Used by | Rights |
|------|---------|--------|
| Owner | `db:deploy`, `restore`. Never on the running site | Owns everything. Not a superuser |
| App | The site, `create-admin`, `end-sessions`, `add-secret` | Below |
| Backup | `backup` | SELECT on all tables; INSERT and UPDATE on `backup_notes` |

The rule for the app, with the 50 tables of all specs (task 5):

- SELECT on all, also `_prisma_migrations` and `backup_notes`, where it is the only right.
- INSERT on the other 48.
- UPDATE on 35. Not where a trigger refuses every UPDATE: the function finds these by the trigger.
- DELETE on 9, a list in the function: `sessions`, `login_attempts`, `rate_limit_locks`, `import_previews`, `book_uploads`, `exam_intro_questions`, and `academic_years`, `classes`, `subjects` for empty ones that were created by mistake (`academic-structure` §7.10): a trigger refuses while any row points to them. Parts of an upload go with their upload by the foreign key, which needs no right.

The first version took the DELETE right only from tables with a trigger. The app could then delete rows of `users` and `reading_positions`, which no code does. So the list says what is allowed, not what is forbidden. Since the migration `accounts_never_deleted`, `users` has the triggers `refuse_delete` and `refuse_truncate` too: the owner of the tables could delete an account without history, and its sessions and reading positions went with it.

`FOR UPDATE` and `FOR SHARE` need the right to UPDATE. A table that never changes must therefore never be locked by a row; its parent is locked instead. No code does it today.

Two more things that task 5 found:

- **Temporary tables.** Every role may create them by default, and a temporary table comes before a real one with the same name. The triggers `refuse_late_answer` and `refuse_late_practice_answer` look into another table with the rights of the caller, so a false `exam_attempts` made the database accept an answer after the deadline. Now these two functions have a fixed `search_path` with `pg_temp` at the end, and the function for the rights also takes away TEMPORARY and CREATE on the database and CREATE on the schema, from everybody. A new trigger function that reads a table needs the fixed `search_path` too.
- **The owner of the tables may not own the database** on some hosts. Then PostgreSQL answers the REVOKE on the database only with a warning, and everything else works.

A later migration that adds a table where rows are removed replaces the function with a longer list. The test of 3.12 has the exact list, so a new table fails it until somebody decides.

**Tests as the app role:** `npm run test:app-role -- <files>` runs integration tests in an own PostgreSQL with the three roles. `db` is then the app role. `ownerDb` of the test setup is the owner, for what the site must not be able to do. The run fails when the log of PostgreSQL has a refused statement of the app role, also when every test passed. A guard process stops the cluster and deletes its folder in every case, also after a kill.

### 4.2 New tables

`site_state` (`name`, `value`, `updated_at`) has `secret_check` and `cleanup`. `backup_notes` (`name`, `bytes`, `saved_at`) has `database`, `daily:<day>`, `monthly:<month>` and `book:<file id>`. They are two tables, so that the backup role cannot change the check value of the secret.

### 4.3 `npm run db:deploy`

1. Read `OWNER_DATABASE_URL`, `DATABASE_URL` (only its role and name) and `BACKUP_DATABASE_URL` (only its role). Refuse when two roles are equal or the databases differ.
2. `prisma migrate deploy` with the owner address in the environment of this one process.
3. `SELECT set_site_rights($app, $backup)` as the owner. One transaction: all rights or the old ones.
4. As the app role: `ALTER ROLE CURRENT_USER SET` for `TimeZone`, `lock_timeout`, `idle_in_transaction_session_timeout`, `statement_timeout` and `jit`. A role may do this for itself; the owner of the tables may not do it for another role.
5. The same checks as at the start of the site (§4.4).

Each step prints its name. An error says the step and the code, never the message, because a message can contain an address.

What task 8 found:

- **Prisma 7 saves each statement of a migration for itself.** When one fails, the ones before it stay. A migration with several statements needs its own `BEGIN;` and `COMMIT;`. Then all of it is undone, and `prisma migrate resolve --rolled-back <name>` is enough before the next try. Prisma then names only the migration, and the log of PostgreSQL has the reason.
- Step 1 also connects as the owner and as the app. So a wrong password, two servers with a database of the same name, or a role with another name in the database are found before anything changes.
- **Who owns the database can drop everything in it** (task 24): it also owns the schema `public`, and with it every table and trigger, also those of another role. Many hosts make a database together with its first role. So the check looks at the owner of the database, the schema and each function too. Step 6 looks at the backup role in the same way, because its password is on the same server.
- Step 5 looks at the settings that are saved at the role, because a pooler can still have an older connection. A setting for "this role in this database" wins over the one of the role, so it is checked too.

The three roles are created once, by the steps in the deployment guide, because each host has its own way.

**The pooler.** Tried with the built site behind PgBouncer 1.26.2 in transaction mode, with `max_prepared_statements = 200`. It refuses `lock_timeout` in the startup options. With `ignore_startup_parameters = options` it accepts the connection, keeps the time zone, and **silently loses both time limits**. With the settings at the role, all cases are right. So the pooler no longer has to accept the options, it may also ignore them. Migrations and backups connect directly, not through a pooler.

### 4.4 Checks at the start

`checkDatabase()` runs in `register()` in production, after `validateEnvOrExit()`:

| Check | When wrong |
|-------|------------|
| `SHOW TimeZone` is UTC | Stop |
| Check value of the secret (§7.1) | Stop |
| Not superuser and nothing that leads to it (making roles, replication, files or programs of the server), owns nothing (database, schema, tables, functions), cannot UPDATE or DELETE `audit_logs` | Alarm |
| All three time limits are above 0 | Alarm |
| The migrations in the folder `prisma/migrations` and in the database are the same: none is missing (`db:deploy` was forgotten), and none is unknown (an old copy of the site was started) | Alarm |

Only the built site checks. On the computer of a developer the site owns the tables, and nothing is checked there.

A stop is an exit with code 1 and one line in the log, before the first request is answered. Next.js may already have written "Ready" then. The order is: time zone, then the secret, so a wrong connection never saves the check value. The names of the other problems go into the log at the start, and the alarm (§6.2) looks at the database again each time, so it ends by itself.

When the database does not answer, or says nothing for 10 seconds, the site starts and asks again every minute until it does. PostgreSQL was stopped and started again in the lab: pages failed at once with 500, the login page still worked, and everything worked again without a restart of the site.

**A connection that is lost without a word** (3.13, added later): when the way to another computer is cut, or this computer loses its power, nobody ends the connection. The site then waited forever, and after ten such connections nothing worked until a restart. Now the site ends a connection after 35 seconds without one byte (`MAX_SILENCE_MS`), with the change in it, and PostgreSQL ends a query after 30 seconds (`statement_timeout`). The `query_timeout` of the driver is no way: it gives the connection back to the others in the middle of the old change (`tests/integration/operations/lost-connections.test.ts`).

## 5. Proxy of the host and HTTPS

The site already sends the headers (FA). This spec proves them at the real address with `npm run check:deployment -- https://…`, which runs on the server:

| Point | How |
|-------|-----|
| IP header (4.1) | One login with a phone number and a random ID number, with the false address 192.0.2.66 in the trusted header, `X-Forwarded-For`, `X-Real-IP` and `Forwarded`. Then read `login_attempts`. The false address saved: "a visitor chooses the address". Nothing saved: "no address, no limit for it". Another one: good, and it is printed as "your address starts with …" |
| http (4.3) | Status 301, 307 or 308, and `Location` with https and the same host |
| Headers (4.4) | Two requests to `/login`: all six headers, two different nonces |
| Origin (4.5) | A POST to `/api/exams/<random id>/attempt` without a session, once with the own origin and once with another one. Both change nothing; only the first may reach the login check |
| Cache | A second request has no `Age` header |

The other lines of 8.1: the checks of §4.4; `pg_stat_ssl` for a database on another computer; `SHOW log_error_verbosity`, and `auto_explain.log_min_duration`, which must be missing or -1 (8.6); a test file in the book storage, written, read and removed; a test file in the backup storage, which may stay there; the last backup; the six ID numbers of the development seed, compared by their HMAC. Each line is "good", or what to do. One wrong line gives exit code 1.

Built in task 20, now with 16 lines, `ok` or `WRONG`. What was decided or found:

- (Added on 2026-12-28, after the first walk through the deployment guide:) the line "Migrations" compares the database with the folder `prisma/migrations` of the version that is installed, like the alarm of the site. Before, a new version that was started without `npm run db:deploy` got "Everything is good".
- (Added later:) the PDF of the answers is made once with a made-up question, by the same program as in the site. On Linux at least 2 GB of memory must be free, as much as this program may use: with less, the system can stop the site or PostgreSQL. A limit of the service of the site is not seen from the terminal.
- All 18 accounts of the development seed are searched, not only the first six.
- The origin has a third request: another origin together with the same false `X-Forwarded-Host`. It shows whether a visitor can choose the host name.
- The phone number of the wrong login is a new one each time and starts with 05000, the ID number with 000, so no real person gets a failure and no lock grows.
- A database on another computer also needs `sslmode=verify-full` in `DATABASE_URL`. Without it a later version of `pg` may not check the certificate.
- The test file for the backups goes into `hourly/`, which the storage empties by itself. The command does not read it, because the key may only add. It tries to delete it: a key of S3 that can is `WRONG` (requirement 6.4). Whether the key can replace a file cannot be seen from outside.
- A private address is "good" with a note: on the server itself it can be right. Then the command should run once from another place too.
- The secret is only compared. When the database has no check value yet, the line says to start the site once.

With a pooler, `pg_stat_ssl` shows only the way from the pooler to PostgreSQL. The command says so, and the guide asks for `sslmode=verify-full` in both addresses.

## 6. Health, alarms, backups

### 6.1 Health

`GET /api/health` answers 200 `ok` and does nothing else. The host uses it to see that the site runs. It does not ask the database: during a rush the ten connections can be busy for seconds, and the host would restart the site in the middle of an exam.

`GET /api/health/alarms` answers `ok` with 200 or `alarm` with 503. The answer is kept for 30 seconds, also a failure, and one question runs at a time. A database that says nothing gives 503 after 5 seconds, and no second question starts before the first one ended. It is counted like every visitor request. The word `alarm` without a reason tells an attacker little.

### 6.2 Alarms

`currentAlarms()` returns six entries `{ name, since }` (`since` null: not active), or null when they cannot be read. They come from the database (one query for the facts and one for the role) and the memory of the server. The address and the dashboard share the answer of 30 seconds, the page always asks (`fresh`):

- **Many failed logins:** 300 rows of `login_attempts` with `successful = false` in the last hour, or a lock whose name starts with `ip:` and that ended less than 45 minutes ago or is still active. A lock lasts 15 minutes, so this is "made in the last hour".
- **Attack on an admin:** the same time for a lock `phone:<phone>` or `id:<hmac>` of an active admin. The lock for phone + ID (5 failures) does not count, because an admin who mistypes makes one too. The comparison is inside the database; only true or false leaves it.
- **Server errors:** `onRequestError` and `logUnexpectedError` note the time, and `error-count.ts` keeps the last ten. The alarm is active while the oldest of them is less than 15 minutes old. So there is nothing to clean, and the limit is exact. A request made by hand is no error of the server, and ten of them must not start this alarm: `src/proxy.ts` refuses a POST to a page with a foreign, broken or `null` Origin with 403 (Next.js would answer 500); `onRequestError` does not count a POST whose error has no place outside Next.js and Node.js (`isInsideNext`: a broken text or form, an unknown action, too much data; the status stays the one of Next.js, mostly 500); and actions that take a form read any other value as an empty form (`asForm`). The log gets one line a minute for each kind. `TRACE` and the path `*` fail before `src/proxy.ts` (500, uncounted, the same one line), so the server in front should refuse them.
- **Backup** and **cleanup:** from `backup_notes` and `site_state`. Both only outside of development.
- **Configuration:** the checks of §4.4 without the secret, asked again each time, so the alarm ends when somebody corrected the role; `OWNER_DATABASE_URL` in the environment of the running site (3.7); and the last time without an address (§2.5). The first two only in production: a developer owns the tables.

An active alarm keeps the time of its start in the memory of the server. After a restart it is what the database can prove: the 300th failure of the last hour, the first lock, three hours after the last backup or cleanup. When there was never a backup, it is the start of the server.

After every check that finds a change, one line goes into the log: `Alarm started: backup`. The check runs with each question, and in production once in 5 minutes with a timer, so the log is also right without a watch service. When the alarms cannot be read, one line says so, and one when they can again.

**A new admin is no alarm** (2026-12-28, when admins could create admins in the site). An alarm has no name (5.7) and must end when its reason is over; this one would last for days, set `/api/health/alarms` to 503 all that time, and so hide a missing backup from the watch service. Who created the admin is only in the audit log, which no page reads. A notice of its own would need the creator in `users`.

**The page** `/admin/site-status`, "حالة الموقع": `requireAuth()`, `requireRole(['ADMIN'])`, `Navigation`, a list of six cards. Each has a name, and "سليم" or "تنبيه منذ [time]" as text and not only as a color. An active one also says what to do; on a good one this sentence would sound like a problem. The dashboard shows the text of 5.5 in its own `Suspense`, and nothing when `readAlarms()` fails. It also gets a card with an icon, like every section. (Changed later:) with `npm run dev`, a missing backup and a missing cleanup are no alarm: nobody makes a backup there, and after a night without the site the last cleanup is always too old. A red line that nobody can end teaches people to ignore it. In production both stay, also on the first day of an empty site, until the first backup.

### 6.3 `npm run backup`

1. As the backup role: `REPEATABLE READ READ ONLY`, `pg_export_snapshot()`, count the rows of each table.
2. `pg_dump --format=custom --no-owner --no-privileges --snapshot=…`. The connection goes through environment variables of this process, never as an argument, which others could see in the list of processes. `--no-large-objects`: the site has none, and the app role could make one that the backup role cannot read, which would stop every backup.
3. Encrypt the stream with `age-encryption` for `BACKUP_PUBLIC_KEY`.
4. Upload in parts of 5 MB with the storage code of BL (`startUpload`, `putPart`, `finishUpload`). An upload that was not finished is not visible as a file. After `pg_dump` ended with 0, `<name>.json` with the row counts is saved, and then `finishUpload` gives the file its name; else `abortUpload`. So a backup that can be seen always has its counts. A `.json` alone is what a failure at the last moment leaves.
5. The first backup of a day (UTC) also goes to `daily/`, the first of a month to `monthly/`: the same bytes, sent to each folder. Then the notes `daily:<day>` and `monthly:<month>`. The storage deletes by folder: `hourly/` after 3 days, `daily/` after 35, `monthly/` after 400.
6. New book files: each `book_files` row without a note `book:<id>` is encrypted and uploaded to `books/<id>.age`, then noted. On the way its bytes are compared with `content_hash`, so a file that was damaged in the storage never becomes the only copy. Only one backup at a time copies books: the first copy of many books can take longer than an hour. The next backup then saves only the database.
7. The note `database` in `backup_notes`, with the time at which the backup started. **It comes last, and not when a book failed**, because 6.8 calls this a failed backup: the alarm must tell admin. The file of the database is safe all the same. A saved time that is more than 5 minutes in the future comes from a wrong clock: it counts as no backup, and the next backup replaces it.

The counting of step 1 holds a lock on every table until the dump ends. A migration that waits for a table then lets `pg_dump` wait too, and nobody would ever end. So `pg_dump` waits at most 30 seconds for a table (`--lock-wait-timeout`), and the backup fails.

**The address** may have only `sslmode=verify-full` (or `disable`) and `sslrootcert` after the `?`. `require` and `prefer` do not check the certificate in `pg_dump`, and mean something else in Node.js.

The backup has its own settings (`src/lib/backup/env.ts`): `BACKUP_DATABASE_URL`, `BACKUP_PUBLIC_KEY`, `BACKUP_DRIVER` (`local` or `s3`), `BACKUP_LOCAL_DIR`, `BACKUP_S3_ENDPOINT`, `_REGION`, `_BUCKET`, `_ACCESS_KEY_ID`, `_SECRET_ACCESS_KEY`. The site does not need them and does not get them. The command reads the settings of the book storage too, but needs neither `DATABASE_URL` nor `HMAC_SECRET`. It refuses a storage that is the same as the one of the books.

**New package:** `age-encryption` 0.4.0, BSD-3-Clause, by the author of age. It needs five small packages of `@noble` and `@scure`, `npm audit` found nothing. Not `openssl cms`: it needs certificates, and gives out data before it has checked it. `age` 1.4.0, the official program, opened our file (6.15).

**`pg_dump`** must be on the computer that runs the backup, in the version of the server or newer. The scheduler of the host starts the command every hour. A host without one: any other computer that may connect to the database can run it.

### 6.4 `npm run restore`

`npm run restore -- <file.dump.age> <file with the private key>`, on the computer of the operator, because the private key is never on the server. `OWNER_DATABASE_URL` names the new empty database. From `DATABASE_URL` and `BACKUP_DATABASE_URL` it takes only the roles, so in a rehearsal they can still name the real site.

1. Check the settings and the roles. The owner role may not be a superuser or use files and programs of the database server: a false backup contains SQL, which runs with its rights. Read the whole file once and decrypt it, without using it: a wrong key, a damaged or a cut file is refused before anything else happens. `pg_restore` alone would notice a missing end only after most of the work.
2. Refuse when `public` has a table, a view or a sequence. Show the name of the database, ask to type it, and look again.
3. Decrypt again and send to `pg_restore --single-transaction --exit-on-error --no-owner --no-privileges`. The address goes through the environment, as in §6.3. When something fails, `pg_restore` is stopped before it saves, so nothing is left.
4. Compare the row counts with `<name>.json`. In one transaction: `set_site_rights()`, delete all sessions, save the audit entry `database_restored` with the name of the backup and the number of tables that differ.
5. Say what differs, and that work after the time of the backup is lost: submitted exams, attendance, grades. A difference, or a missing `.json`, gives exit code 1, but the database is restored.
6. The guide then runs `npm run db:deploy`: it applies newer migrations and saves the settings of the app role, which belong to the server and not to the database.

Sessions end because the backup may contain a session that was ended after it, for example of a deactivated user.

**What it cannot know:** the public key is on the server, so a thief of the server can make a false backup that opens. After a break-in, the operator uses a backup from before it, by the time that the storage shows and not by the name of the file.

`npm run restore:books -- <folder with the .age files> <file with the private key>` runs after it, with the settings of the site and a downloaded copy of the folder `books/`. For each row of `book_files`:

- An original that is already in the book storage with the right `content_hash` stays. Else it is decrypted, compared with `content_hash` before it gets its name, and saved.
- The page files are made again from the first missing one, with `makePageFiles()`, the same step that `checkUpload()` uses. After a wrong original, all of them.
- A file that is missing, damaged or another one is named by its ID, and the others go on. The command can run again and does only what is missing.

Until this is done, the reader shows its message for a storage problem, and everything else works.

### 6.5 Size

500 students with one exam and few answers: 14 MB in the database, 0.6 MB encrypted. With 200,000 login attempts more: 13 MB. A full year with 300,000 answers is estimated, not measured, at 20 MB for each backup, so about 72 + 35 + 13 files or 2.4 GB. Book files come on top, each once.

(Measured later, 2026-12-28, `lane/big-data`:) four years of made-up data with 1,200 accounts of students, 40,000 attempts, 166,000 practice exams and 600,000 audit entries give about 240 MB for one backup, so all backups together need about 28 GB, far more than the estimate above. The table and what to do are in the deployment guide, "Room for four years".

## 7. Keys and incidents

### 7.1 Check value

`secret_check` is `HMAC(secrets, 'check value')`, made by the same function as the value of an ID number. No ID number has letters, so it can never be the value of a person. It does not help to find a secret of 32 random bytes. The first start with a reachable database saves it when it is missing, and writes a line in the log. If two servers start together, the first one wins and the second compares.

Commands read `.env` too, which can be the one of a developer (task 24). So `create-admin`, `seed:prod`, `seed:dev` and `restore:books` compare first (`scripts/same-secret.ts`) and refuse another secret; `add-secret` and `check:deployment` had their own comparison. They never save the value: before the first start there is none, and then they work. `restore` does not need the secret, so it only says at the end when it is not the one of the backup. `restore:books` also needs the storage by name, like the site in production, and prints the name of the database and the kind of the storage.

### 7.2 A new secret

`HMAC_SECRET` never changes. `HMAC_SECRET_EXTRA` is empty, or a list with commas. The value of an ID number is `HMAC(HMAC_SECRET, id)`, then `HMAC(extra, value)` for each entry. So `npm run add-secret` can change the saved values without any ID number:

1. The site is stopped. The command refuses when another connection of the app role is open.
2. The new secret is already the last entry of `HMAC_SECRET_EXTRA`. The check value must fit the list without it.
3. One transaction as the app role: lock `users`, `login_attempts`, `rate_limit_locks`, `sessions` and `site_state`, write the new values into `users` and `login_attempts`, delete locks and sessions, save the check value and the audit entry `login_secret_changed`.

| Lab | Result |
|-----|--------|
| 502 accounts and 200,000 attempts | 9 s |
| Connection cut before the end | Nothing changed |
| Login with both secrets | Works |
| Login with only the old one | Refused |

What task 18 found:

- **An idle site has no connection.** The pool closes each one after 10 seconds, so the check of step 1 can miss a site that runs but is not used. The command therefore also says that the site must be stopped. If somebody forgets it, no data becomes wrong: all sessions are ended and nobody can log in with the old secrets, so nobody can add an account.
- The check runs after the locks. A site that starts in the middle waits at `site_state` and then finds the new check value.
- The command never needs the text of the check value: the saved one with the new secret around it must be the one of the whole list.
- When the connection breaks, the command cannot always know whether the change was saved. A second run says so and changes nothing.
- 200,000 attempts take about half a minute on a busy computer.

**When it helps:** somebody saw the secret, but not the database. Then a later theft of the database is harmless again. **When it does not help:** somebody has the old secret and an old copy of the database. That person can find the ID numbers, whatever is changed later. Then the phone numbers of the admins are changed first, because login needs both numbers. The incident plan says this.

### 7.3 Ending sessions

`npm run end-sessions`, or `-- --role=STUDENT`. One transaction with the audit entry `all_sessions_ended` and `{ role, count }`. A student in a running exam must log in again; the answers and the time of the attempt stay (ET). The site can go on running. The command first locks `sessions` against new rows, so a login that is not saved yet is ended too, and the next one works. Without the first `--`, npm keeps `--role` for itself; the command sees this and refuses, instead of ending all sessions.

### 7.4 Documents

`docs/deployment.md` gets: the table of all secrets, the roles, first deployment, new version, backup and restore, the rehearsal with a table for date and result, the watch service, updates, and the table of §9. `docs/incident-plan.md`, at most two pages:

| Incident | Steps |
|----------|-------|
| Somebody uses the login of another person | Change the phone number, which ends the session. Read the audit entries of the account |
| Many failed logins | Look at the page. The locks work by themselves. Block the address at the host if it goes on |
| The server or a key was seen | Stop, new passwords of the three roles, new keys of both storages, `add-secret`, `end-sessions`, start |
| Data was changed or is gone | Stop, keep a copy of the broken database, restore into a new one, compare, start |
| Data was stolen | As "a key was seen", and inform the academy: which data, since when, what they should do |

It has the SQL to read the audit log by time, by user and by action, for a role that only reads.

## 8. New versions

- **`NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` is always needed, also with one server.** Without it each build gives the actions other names. In the lab an open login form then ended on the error page after a new version. With one constant key it logged in.
- **`NEXT_DEPLOYMENT_ID`** is the short Git commit at the build and the start. The next click on an old page then loads the new version with one full load.
- `npm run check:exams` (8.3) asks for attempts that are not submitted and whose time is not over, and for midterm, final and additional exams that start within 60 minutes. Exams can stay open for days, so an open exam alone is only a warning.
  Built in task 21: `WAIT` ends with exit code 1, `NOTE` with 0. A running attempt counts for every type, also a demo exam, because the site stops for a moment. Makeup exams count like exams; cancelled exams and withdrawn makeup exams do not. Practice exams do not count.
- Both settings may be empty: the site then builds and runs as before, without this protection. A test with two builds (about 50 s) proves the open form and the open page; with another key for the second build it fails.
- Order: `check:exams`, `backup`, build, stop, `db:deploy`, start, `check:deployment`.

## 9. What the host must offer

| Point | Why |
|-------|-----|
| A server or container that keeps running, Node.js 24.15 or newer, 2 GB of free memory for the site or more, native programs allowed | Counters, timers and the splitting of books need one lasting process. Not functions. The PDF of the answers (spec 9) needs the memory and a native package, and the folder `src/lib/ready-results` on the server |
| Answers of up to 60 minutes, bodies of 11 MB, no buffering | Books and Word files (BL, QE). So not Vercel |
| Exactly one server | D10 |
| PostgreSQL 16 or newer with three roles, not open to the internet, encrypted, `log_error_verbosity = terse` | §4 |
| A direct connection for migrations and backups; a pooler is allowed for the site | §4.3 |
| A proxy that replaces one IP header, redirects http, passes on the host name | §5. A host that only adds to `X-Forwarded-For` needs an own small proxy in front |
| A limit for floods and for slow or unfinished requests in front of the site, which also refuses `TRACE` and the path `*` | A refusal costs 0.5 ms of the processor, so about 2,000 a second fill one core. The limit of the site sees neither unfinished requests nor these two |
| No core dumps (`LimitCORE=0` or the same of the host) | A dump of the memory has the secrets |
| Private storage for books, and another one at another place for backups, with keys that only add and deletion by age | §6.3 |
| A scheduled command with `pg_dump` | §6.3 |
| Secrets apart from the code, and separate ones for the build, the site and the backup | 3.7, 6.7 |

All points exist for free or on an own computer. Which host fits is a question for the owner.

## 10. Permissions, messages, audit

| What | Visitor | Student, teacher | Admin |
|------|---------|------------------|-------|
| `/api/health`, `/api/health/alarms` | Yes, no details | Yes, no details | Yes, no details |
| `/admin/site-status` | AS 20.3 | AS 20.4 | Yes |
| The line on the dashboard | - | - | Yes |
| All commands | Only in a terminal with the secrets | | |

New texts, `messages.siteStatus`: the title "حالة الموقع"; "سليم"; "تنبيه منذ [time]"; "يوجد تنبيه في حالة الموقع"; "تعذّرت قراءة حالة الموقع"; six names: "محاولات دخول فاشلة كثيرة", "محاولات على حساب مدير", "أخطاء في الموقع", "النسخ الاحتياطي", "حذف السجلات القديمة", "إعدادات الخادم"; and one sentence for each about what to do, shown while it is active. The text of 1.6 is `auth.busy`.

New audit actions: `login_secret_changed`, `all_sessions_ended`, `database_restored`. Without a user and an address, because they come from a terminal.

## 11. Proved

On PostgreSQL 16.16, Next.js 16.5.3 (`next start`) and Chromium, on a shared and busy computer.

| Part | Result |
|------|--------|
| 500 students behind one address log in and start an exam within 45 s, final limits | 500 of 500 at each step, 1,500 saves, no 429, no error |
| 500 logged-in students, answers every 8 s, and 1,000 flood requests a second for 45 s from the same address | 39,000 of 45,000 flood requests refused, no student. 65 of 4,000 saves got no connection from the busy computer; the exam page sends such a save again |
| The same without a flood, 20,000 saves with one each second for each student | All saved |
| 1,500 requests at once from one student: how long another student waits | Without a limit up to 3.2 s. With the limit at most 0.9 s, 120 answered and 1,380 refused |
| The same on the final code, load of the computer 10 to 17 (10 cores), best of up to three tries | Page 0.6 to 1.8 s, Server Action 0.4 to 1.2 s, exam route 0.5 to 1.3 s. The first flood of the exam route twice took 2.1 and 3.0 s, because 240 are answered at once. With a load above 20: 1.7 to 7.7 s, and up to 90 of the answered ones got no connection to the database. The number of refusals was always right |
| 500 students behind one address on the final code, one run of 62 s, load 37 to 40 | No 429. The busy computer had no connection to the database for many: 195 logins, 193 starts and 1,929 of 1,930 saves worked |
| Memory of the counters | Two full lists of 100,000 keys: 11 MB |
| Processor time of one request | Refusal 0.5 ms, login page 4 ms, dashboard 6 to 9 ms |
| Requests of real pages | Login page 1; login and dashboard 11; largest admin page 65, of them 64 in advance; 40 book pages in 1.4 s 41 |
| Rights | Final code, all 50 tables: 47 test files of all specs pass as the app role, and PostgreSQL refused no statement of the site |
| Migration of the rights | On 1,000,000 login attempts 2.5 s for the whole command. Logins wait only while the index is made |
| Backup and restore | 40 tables, 8,206 rows, 72 triggers equal, 0.3 s each. Wrong key, half a file, 20 bytes missing, one changed byte, `pg_dump` stopped: refused, database empty |
| Backup and restore on the final code | With the storage code, 50 tables: every row, constraint, trigger, index, function and right equal. Refused with an empty database: half a file, 20 bytes or one byte missing, only whole parts of 64 KB, one byte more, a changed byte, another key, and a file that breaks after the check. The commands in the order of the guide, after the database and the books were deleted: a login works and a book opens |
| Official `age` 1.4.0 | Its keys work with both commands, and it opens our backup |
| A storage key that only adds (test server of S3) | The backup works, also when GET, HEAD and DELETE are refused |
| A book of 300 MB | 20 MB more memory, 2 s to a local folder |
| After the restore | The audit log refuses DELETE for the app (no right) and for the owner (trigger). Login works with the same secret and not with another one |
| Cleanup | Final code, 1,000,000 attempts: 149 rounds in 7 s, the longest 0.3 s. A run with nothing to delete takes 0.08 s. In the lab, on a busy computer: 62 s |
| Security policy | The reader, the fonts and the pages of admin work in the built site without a policy error |
| IP check | Finds all four ways of a proxy: replaces, passes on, adds, removes |
| Memory of the alarms | On the built site, `globalThis` is the same for `register()`, the proxy, pages, actions, routes and the route of the Pages Router. Nine errors, one of each kind, are nine, and one more starts the alarm |
| The page and the line | In Chromium at 360 and 1280 px, with two and with all six alarms, without scrolling to the side; contrast, sizes, names and keyboard by the test of all admin pages |
| Checks at the start | On the built site: another time zone and another secret stop it before the first answer. Without a database, and with one that says nothing, it starts, and stops within 65 s after a database with another secret answers |
| Pooler, new secret, new version | §4.3, §7.2, §8 |

**How the load was made,** to measure it again on the real host. Each of 500 students, all with one address, starts at a random moment of the first 20 s: login page, login, dashboard, page of the exam, start, the open exam, and then saves. The flood comes from the same address over up to 100 connections: half of it asks for the login page, half for the dashboard with a false cookie. It ran on an own PostgreSQL with the three roles, never on the database of a developer.

**What repeats it now:** `built-limit` (1,500 at once, an address over its limit), `e2e/limit` (the 429 in the browser), `backup`, `restore`, `add-secret`, `built-new-version`, `cleanup`, `check-deployment`, and `start-checks` with a small proxy that drops the startup options like the pooler. Only the load of 500 students, PgBouncer and the official `age` program were tried by hand.

## 12. Not proved

- **The code in its final form.** The limit and the token are built and proved (Phase 1). The database part is built and proved too (Phase 2), except behind a real pooler and on a real host. The checks at the start, the health addresses, the alarms and the page are built and proved (Phase 3), and backup and restore (Phase 4) and the commands for keys, sessions and deployments (Phases 5 and 6) too. Not proved: `check:deployment` against a real host.
- **A real S3 storage for backups:** a key that only adds, deletion by age, and that nobody can replace a file. Only the small test server of S3 was used.
- **A real host:** its proxy, HTTPS, limits for floods, scheduler, and a certificate that is checked.
- **The size of a full year,** and a backup during a rush of 500 students.

**Known after the attack (task 24), and left so:** the app role can change its own password and hold the lock of the book copies (it can only stop work with it, not change history; the backup then says that another one copies the books). A backup on a folder that is killed leaves an encrypted `.upload` file. With 100,000 keys in the counters, new visitors are not counted until the next minute, and somebody with many IPv6 networks of /64 gets a limit for each: both need a flood, which the host must stop.

**The final review, part 4 (audit log and logs):** `npm run test:audit-probe` runs the integration tests while triggers in a schema `probe` note what each transaction of the site changes (`tests/integration/setup/audit-probe.ts`): a change of a table with history without an audit entry in the same transaction fails the test file, and so does an entry alone. `tests/integration/built-clean-records.test.ts` runs work of the three roles on the built site, on a cluster that logs every statement, and searches the output of the site, the log of PostgreSQL and the audit table for the ID numbers, HMAC values, phone numbers, answers and question texts of its data. With `terse`, a logged statement has `$1` and no values, and the lines with a duplicate key or a failing row are hidden. `auto_explain` is not covered by `terse`: its plan repeats the values, also with `auto_explain.log_parameter_max_length = 0`, so the check of 8.1 refuses it. Found and fixed: this check, and an ID number in groups (`123 456 789`) in a reason.

**Known after part 4, and left so:** the first line of an error can repeat a value that could not be cast (`invalid input syntax for type uuid`): the site casts only checked IDs, dates and numbers, and sends every value as a parameter. The app role can insert an audit entry with any time and user: the restore needs it. One `login_rate_limited` entry for each lock, and no entry for the attempts that the lock refuses. `seed:dev`, `seed:phone` and the measuring scripts insert their accounts without audit entries; they refuse a database that is not local.

## 13. Requirements coverage

| Requirement | Criterion → section |
|---|---|
| 1. Limit | 1.1 to 1.5 → 2.1; 1.6 to 1.7 → 2.4; 1.8 to 1.10 → 11; 1.11 → 2.2; 1.12 → 2.5; 1.13 → 2.2; 1.14 → 2.3; 1.15 → 2.1 |
| 2. Cleanup | 2.1 to 2.8 → 3 |
| 3. Rights | 3.1 to 3.5 → 4.1; 3.6 to 3.8 → 4.3; 3.9 to 3.11 → 4.4; 3.12 → 4.1 |
| 4. Proxy | 4.1 to 4.5 → 5; 4.6 → 5, 9; 4.7 → 5 |
| 5. Alarms | 5.1, 5.2, 5.8 → 6.1; 5.3 to 5.5, 5.7, 5.10 → 6.2; 5.6 → 10; 5.9 → 7.4 |
| 6. Backups | 6.1 to 6.8, 6.15 → 6.3; 6.9 to 6.13 → 6.4; 6.14 → 7.4 |
| 7. Keys | 7.1, 7.2, 7.9 → 7.4; 7.3 → 7.1; 7.4 → 7.2; 7.5 → 7.3; 7.6 → 7.2, 7.3; 7.7, 7.8 → 4.3, 6.4, 7.2 |
| 8. Deployment | 8.1, 8.2 → 5; 8.3, 8.4 → 8; 8.5, 8.6 → 9; 8.7 → 7.4; 8.8 → 9 |

## 14. Risks

| Risk | Answer |
|------|--------|
| A new version of Next.js runs the proxy in another process | The counters are only in the proxy, so the limit still works. A test on the built server proves it |
| Students at a school cannot log in during a flood from the same network | Named in the requirements. Known sessions are not affected; the host must stop a flood |
| A limit is too low for something nobody measured | Two settings of the server, without a new version |
| The private backup key is lost | All backups are useless. Two copies, and the rehearsal every 3 months uses one of them |
| Nobody looks at the alarms | The dashboard shows them to each admin; the guide asks for a watch service before the site goes live |
| `age-encryption` stops being maintained | The format is open, and the official program reads the files |

## 15. Changes to other specs

- **FA:** `createSession()` uses `newToken()`; `computeIdNumberHmac()` uses the extra secrets; `ip.ts` logs once a minute; three audit actions; the scan tests accept two routes without a login.
- **ET:** `mayAsk()` stays. The proxy adds its own, higher limit in front of it. `StartExam` does not load the page again after a 429, and two running exams on one page no longer load it without end (§2.4).
- **Browser tests:** the site now connects to the database when it starts, so the setup of the browser tests ends open connections before it makes the database new.
- **FA, AS, accounts and question bank:** the searches and the logout use `ActionForm` (§2.4). The browser test that opens every page logs in again every 6 pages, because one session makes more than 120 requests in 10 seconds there.
- **BL:** the loop that splits a book becomes a function that `restore:books` can call. BL 12.10 is done by §6.3.
- **`docs/security-plan.md`** (project manager): `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` is needed with one server too, and the pooler may ignore the startup options.

## 16. Decisions

| # | Point | Decision |
|---|-------|----------|
| 1 | Tables of a new spec that nobody decided on | The app can read, add and change them, but not delete. The test fails until the list is right |
| 2 | Is the alarm address secret? | No. It says one word, and many free services cannot send a secret |
| 3 | Encrypt the books in the backup? | Yes, the same way as the database, so there is only one way to restore |
| 4 | Should the site run the backup itself? | No. It would need the address of the backup role, the storage and `pg_dump` inside the site |

## 17. The weight of the pages

Most students and teachers use cheap phones on mobile data. `npm run measure:pages` (`scripts/measure-pages.ts`, how to run it: `docs/deployment.md`) opens every page of the three roles in a browser of 360 px with a processor that is four times slower and 1.6 Mbps, once with an empty cache and once again, and prints one table: the bytes as sent (HTML, JavaScript, CSS, fonts), the requests, the time until the page can be used (`data-loading` is gone, and the title, the first question or the page of the book is shown), the longest task and the layout shift. Its academy is the development seed, the class of the phone tests with 30 students, and a running exam with 50 long questions.

**Measured on 2026-12-28** (built site, 95 pages, one computer with 10 cores that other work used too; kB as sent with gzip, times with 1.6 Mbps):

| Page | First visit: HTML | JavaScript | Fonts | All | Requests | Usable after | Again: all | Usable after |
|------|------|------|------|------|------|------|------|------|
| Login | 5 kB | 190 kB | 147 kB | 352 kB | 17 | 2.2 s | 5 kB | 0.3 s |
| Main page of a student | 9 kB | 194 kB | 147 kB | 360 kB | 17 | 2.3 s | 9 kB | 0.3 s |
| Main page of a teacher | 9 kB | 185 kB | 147 kB | 350 kB | 16 | 2.2 s | 9 kB | 0.3 s |
| Main page of admin | 13 kB | 185 kB | 147 kB | 355 kB | 16 | 2.2 s | 13 kB | 0.3 s |
| Running exam, 50 questions | 5 kB | 201 kB | 147 kB | 364 kB | 18 | 2.5 s | 8 kB | 0.5 s |
| Book reader | 7 kB | 755 kB | 147 kB | 924 kB | 25 | 5.5 s | 12 kB | 0.5 s |
| Answers of an exam (admin) | 8 kB | 754 kB | 147 kB | 972 kB | 22 | 2.3 s | 61 kB | 0.4 s |
| Exam of admin, 50 questions | 22 kB | 210 kB | 147 kB | 390 kB | 19 | 2.5 s | 22 kB | 0.6 s |

The times are the middle of three runs and differed by less than 3%. With 0.4 Mbps and an answer after 400 ms (`--network=3g`): the login page can be used after 8.2 s on the first visit and 0.6 s later, the running exam after 8.8 s and 1.1 s, the book reader after 20.5 s and 1.1 s. On the first visit the text is readable after about 1.8 s, before the buttons work. The fonts and the code share the line: the last font arrives at 7.8 s, the last code at 8.0 s.

What the table says:

- **All pages weigh nearly the same.** 92 of the 95 pages need 347 to 390 kB on the first visit and 6 to 22 kB (one request, the HTML) on every later one. The first visit is 135 kB of Next.js and React, about 50 kB of the site (half of it is the file of the Arabic texts, 25 kB, which every page loads whole), 5 to 20 kB of the page, 8.5 kB of styles, and 147 kB of fonts: two files of IBM Plex Sans Arabic, both loaded before the text. The phone keeps all of them (built files and fonts for a year), so a later visit sends only the HTML.
- **Only the PDF reader is heavy:** 550 kB more (152 kB for pdf.js and 394 kB for its worker), on the page of a book, of one file of a book and of the answers of an exam. It is loaded only there, and only when the reader opens, and it is kept.
- **The processor has little to do:** the longest task is about 100 ms with the slow processor (290 ms on the exam page of admin with 50 questions).
- **The pages do not jump**, with two exceptions that stay: the sheets to print (0.13 on the first visit only, when the font arrives) and the main page of admin (0.065, when the list under "ما ينتظرك الآن" arrives). The page of a running exam of staff jumped by 113 px when the buttons of its link came (0.048); the server now keeps their place (0.001).

**Limits that a later change must keep** (`tests/integration/built-page-weight.test.ts`, from the files of the build, without a browser):

1. The JavaScript of the first visit of `/login`, `/student/dashboard` and `/exams/[id]/attempt` stays under 215 kB as sent (today 186, 191 and 196 kB without the headers).
2. No page names a file over 300 kB in its HTML. So pdf.js, and every large library after it, is loaded with `import()` where it is needed.
3. The styles are one file under 12 kB.

Not built, each with its gain:

| Idea | Gain | Why not now |
|------|------|-------------|
| Fonts with only the signs that the site uses | 31 to 52 kB of 147 kB, once for each phone | The licence allows a changed font only under another name ("Plex" is reserved), and it needs a tool outside the project. A decision of the owner |
| Each page loads only its own texts | up to 25 kB of 190 kB, once after each new version | `getMessage()` turns a key of the server into a text in the browser, so about 100 Client Components would need another way to get their texts |
| The server draws the pages of a book as pictures | 550 kB on the first visit of the reader | Another design of the reader (books-library §8) |
