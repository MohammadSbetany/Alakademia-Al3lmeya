# Security plan

The project owner wants excellent security: nobody breaks in, and no data leaks. This file says what we protect, how, and when it is tested. The rules for code are in `.kiro/steering/security.md`.

## What we protect

1. ID numbers and phone numbers (together they are the login) and sessions
2. Exam questions and correct answers before the results are released
3. Grades, attendance and other data of each student
4. The history and the audit log
5. Book files

## Threats and protection

| Threat | Protection | Spec |
|--------|------------|------|
| Guessing the phone or ID number | Rate limits per combination, phone, ID number and IP, same message for every failure | 1 |
| Someone knows both numbers of another person | The site cannot stop this: the owner decided on login without a password. Admin can change the phone number, which ends the session, or deactivate the account | 1 |
| Somebody with the login of an admin creates an admin for later | The owner knows and accepts this (2026-12-28). Only an active admin with a session can do it, checked in the transaction, after a confirmation (W59), and only in the form for one account. The audit entry `admin_created` says who, whom and when. The list of accounts has admins first, the newest on top, and the incident plan looks there first. The role of an account never changes | 1 |
| Stolen database | ID numbers only as HMAC; the key is outside the database | 1 |
| Stolen or fixed session | Secure cookies, new session at login, ended at logout, deactivation and a change of the phone or ID number | 1 |
| Script injection, clickjacking, wrong file types | Security headers with a content security policy, no raw HTML | 1, then all |
| Requests from another site (CSRF) | SameSite cookies, origin check of Server Actions and of every route handler | 1, then all |
| SQL injection | Prisma or parameters only; the "Unsafe" raw functions are forbidden | all |
| Changing an ID in a request to see other data | Permission check on the server in every page, action and route, tested with the IDs of others | all |
| Too much data in a response | Select only the needed fields; check the real response, not only the screen | all |
| Book links that are shared | Private storage without links for browsers: every address belongs to the site and checks the session and the permission on each request | 3 |
| Dangerous uploads | Check size, type and real content; limits for unpacked Word files; no external content | 3, 6 |
| Seeing answers early | Correct answers never leave the server before release | 6, 7, 9, 10 |
| Submitting late, changing time | Only server time counts | 5, 7 |
| Two requests at once | Locks and database constraints, tested in parallel | all |
| Leaks in logs, errors, URLs, caches | No personal data there; private pages are not cached | all |
| Unsafe packages | `npm audit` for each check, few packages, fixed versions | all |
| The site stops for everybody: a database that hangs, a lost connection, a flood of requests | Time limits for a lock, a query, a transaction and a silent connection (`SESSION_SETTINGS`, 35 seconds for a socket), one limit for all requests, alarms | 1, 11 |

## When it is tested

1. **During each spec:** the builder writes tests for wrong roles and the IDs of other people. The `permission-review` skill is used for each action.
2. **After each spec:** a separate security tester, who did not write the code, attacks it on a local server. Each problem gets a failing test, then a fix. The spec is not finished while a serious or medium problem is open.
3. **After all specs:** a full attack test as visitor, student, teacher and deactivated user: see data of other students, see answers early, submit after the deadline, become admin, read private files, find secrets in responses, logs and browser code.
4. **Before hosting:** the list below.

## Rules from the reviews

- Never show the last 4 digits of an ID number to a teacher or student: together with the phone number they make guessing the login much easier. Only admin sees them.
- A change that waited for a lock checks again that the admin still has a session, so a thief who was logged out cannot finish a change (found and fixed on 2026-12-27 in the account pages; `runChange` gets the same).
- A form sends what it showed, and an old page is refused when it would bring back an old phone number or name.
- A text that can be a phone number is in a cookie, and logout deletes it.
- A text that a person types into a search with `contains` goes through `src/lib/db/queries/like.ts`: Prisma does not escape `%`, `_` and `\`, so each of them matched any text (found and fixed on 2026-12-28 in the book list of admin).
- A name has no sign without a shape (`normalizeName()`): an account could have an invisible name, and a hidden sign between the digits hid a phone number in a name (found and fixed on 2026-12-28). The two signs that Arabic and Persian names need inside a word stay.
- No key and no backup is ever in the project folder. `.gitignore` refuses them anyway (`backup-key*`, `*.env`, `*.age`, `*.dump`, `*.pem`, `*.key`): the guide wrote the private backup key there before 2026-12-28.
- An audit entry holds IDs, dates, numbers, fixed words, names and a reason: never an ID number, an HMAC, a phone number, an answer or the text of a question. A reason or name hides 7 digits in a row, and since 2026-12-28 also an ID number written in groups (`123 456 789`), a phone number of another country and a passport number (`hideNumbers()`). The name of an account with such a number is refused. `tests/integration/built-clean-records.test.ts` runs work of the three roles on the built site and then searches its output, the log of PostgreSQL and the whole audit table.
- Every change of history has its audit entry in the same transaction. `npm run test:audit-probe` proves it for every path that the integration tests run: the database itself notes what each transaction changes. Run it after a new operation that saves.
- Nobody deletes an account, also not the owner of the tables: a trigger refuses it since 2026-12-28. Before, the owner could delete an account without history, with its sessions.
- A page that is not allowed, and a wrong, foreign or malformed ID for a teacher or student, give the same answer: a redirect to `/403`, which has the status 403 since 2026-12-28. The pages for an address without a page read the session with `findVisitor()` and show only the navigation; never use it for a page with data.
- `users.search_name` and `subjects.search_name` are the name in another form: as personal as the name, so never selected for a page, logged or sent.
- Other pages that create accounts use `NEW_ACCOUNT_ROLES` and `checkNewAccount()`, which refuse the role ADMIN. A test has the list of files that may use the other rules (`tests/unit/accounts/who-creates-admins.test.ts`).
- No ID number stands in a file on the server, also not for a minute: `npm run create-admin` asks for the numbers of the first admin too, and does not show the ID number.
- One page shows a small part of the audit log: `/admin/continued-warnings`, only for admin, with the times an admin continued after a warning. Its query (`src/lib/db/queries/continued-warnings.ts`) returns no other entry, and never the address, a reason or old and new values. The operator reads the rest with SQL ([incident-plan.md](incident-plan.md)); a test refuses any other code in `src/` that reads it.
- Known, and left so: the first line of a database error can repeat a value that could not be cast (the site casts only checked IDs, dates and numbers). The app role can add an audit entry with any time and user, which the restore needs. During a login lock, refused attempts write no further entry. The development seeds add their accounts without audit entries, and refuse a database that is not local.
- Known, and left so: the site does not tell the other admins that a new admin was created. It is no alarm (`security-operations` §6.2). They see it in the list of accounts with the role «مدير», and on the page of the continued warnings (W59).
- Known, and left so: a path with a slash at the end, two slashes or a backslash gets a redirect from Next.js itself, without the headers of the site and without a count. A test holds that it always leads inside the site.

## Before hosting

- HTTPS only, with HSTS. The trusted IP header is replaced by the proxy
- The site listens only on `127.0.0.1`, and the firewall lets in only SSH, http and https: the site believes the IP header and `X-Forwarded-Host` from everybody who reaches its port. A request that comes around the proxy raises the alarm "إعدادات الخادم" for one hour
- The server: SSH with keys only, security updates by themselves, a user of the site without `sudo`, and a key that can only read the code. Next.js sends no figures of use from the server (`npx next telemetry disable`)
- The proxy also replaces `X-Forwarded-Host` with the real host name and never passes on the one of a visitor: `hasOwnOrigin()` trusts it
- New keys for production, never the ones from development; kept in the secret store of the host
- `HMAC_SECRET` has a separate safe backup: without it nobody can log in, and with it and the database someone could find ID numbers
- No development accounts on the real site, and no real data in test databases
- PostgreSQL runs with `log_error_verbosity = terse`. Otherwise a duplicate ID number writes its HMAC into the log of the database. It runs without `auto_explain`, which writes phone numbers and other values into this log also with `terse`, and with `log_parameter_max_length = 0` as a second protection. `npm run check:deployment` checks the first two
- The proxy in front of the site limits requests that are not finished: Next.js keeps up to 11 MB of each one in memory before the login check, and 100 requests from visitors used about 700 MB. The settings are in [deployment.md](deployment.md)
- The database is not open to the internet, the connection to it is encrypted, and the app uses a role that cannot change `audit_logs` or the tables
- Storage bucket is private
- Encrypted backups in another place, with a tested restore
- Alerts for many failed logins and for server errors
- Admins keep their ID number private and lock their phones. No second login step for admins: the owner decided on 2026-12-27 that admins enter immediately, like everyone else. Do not ask again
- A short plan for an incident: end all sessions, change the keys, read the audit log, restore, inform the academy
- Limits against floods of requests, also for logged-in users, and a cleanup of `login_attempts`
- `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` is always set, also with one server: without it an open form fails after each new version
- The three time limits of the database connection and the time zone are saved at the database role, because a connection pooler can silently drop the startup options
- How each of these points is built and checked: `.kiro/specs/security-operations/`
- The site has a domain name of its own, for example `academy.example` or one name under it where every other name belongs to the academy. The session cookie has no `__Host-` in its name, so another site under the same domain could give a visitor a session cookie of its own. If the host gives only a name under a shared domain, rename the cookie to `__Host-session` first (it then works only over HTTPS, so not in the phone tests over http)
- Critical security fixes of Next.js at once, other updates of packages every month

## 2026-12-28: the code that was merged on this day

Ten branches came in beside the final review. A separate tester attacked them on the built site, as student, teacher, admin and visitor, and read the changed code.

Found and fixed:

- **Medium: one search stopped the whole site.** `normalizeName()` needs quadratic time for a long row of joiners or of changing tashkeel. A teacher who sent 300 KB as a search stopped the server for 7 to 9 seconds, also for running exams, and a text of 600 KB took two minutes. A search is now cut before it, and a field of an account form has at most 1,000 signs. Rule: `normalize()` of a text from outside only after its length is limited.
- **Medium: a visitor took all database connections.** 600 logins at once from one address made the page of a student wait 5 seconds and then fail. At most four logins now use the database at the same moment (`src/lib/auth/login-queue.ts`), and the others wait up to 20 seconds for their turn. In the same attack the pages of the student all came.
- **Low: more ways to write a phone or ID number are hidden in the audit log**, for example `0599.123.456`, `(0599) 123 456` and `123.456.789`.
- **Low: "not saved" for a change that was saved.** When the connection broke in the middle of the answer of an action, or the server in front of the site gave up (504), the form said that nothing was saved. Now it says that the change may be saved.

Attacked without a result:

- The Arabic search: `%`, `_`, `\`, `％`, a zero byte, half characters, bytes that are no text, SQL, 100,000 signs, and cookies made by hand. A teacher finds only the present students of the own offering. A student who left or a student of another class looks the same as a name that does not exist, and `search_name` is in no answer.
- `/admin/grades/release/last`: only admin, also as data for a link. It has numbers and no names.
- The end of an attempt: the same answer with and without a makeup exam or a request of another student.
- A change that runs again (`runChange`): at most three times, with nothing saved by a lost try, so one audit entry and one side effect.
- The quick queries for many years: the same rows as the old ones in random data with students who left, mistakes, ended assignments and released grades.
- The pages of a teacher and a student, as HTML and as data: no phone number, HMAC or masked ID number, and no name of another class.
- Books: another role, another class, a hidden file, a part of a file and a file that is cut in the storage.
- A bad connection: a Server Action is never sent again by itself, so nothing is saved twice, and the same request sent again by the person is saved once (`tests/integration/races/`). Only pages are asked for again, with the login of that moment. No number that was typed gets into an address, the storage of the browser or a log.
- 400 phones that come back at the same moment: every page came within 5 seconds, and a page is asked for again only after 20.
- Pages for what does not exist or is not allowed: the ID of a thing of others gets the same answer as an ID that nobody has, on every page with an ID, for teacher, student and visitor. People who ask at the same moment never get the page of another.

How many logins at the same moment (built site, on a computer with other work):

| Logins | At most at once | Wait | Let in | Slowest login | Slowest page of a person inside |
|--------|-----------------|------|--------|---------------|---------------------------------|
| 100 in one moment | 4 | 5 s | 100 | 1.8 s | 0.2 s |
| 500 in one moment | 4 | 5 s | 390 | 6.2 s | 0.5 s |
| 500 in one moment | 4 | 20 s | 500 | 6.7 s | 0.5 s |
| 500 in one moment | 6 | 20 s | 500 | 7.5 s | 0.7 s |
| 500 in one moment | 8 | 20 s | 500 | 5.1 s | 0.3 s |
| 500 in one moment | no limit | none | 500 | 4.1 s | 1.4 s |
| 500 within 10 seconds | 4 | 20 s | 500 | 0.1 s | 0.1 s |

So four are enough, and the wait of 5 seconds was too short: on a busier computer only 101 of 500 came in with it. More places save the last student a second or two, and leave fewer connections for the pages and exams of the others.

`tests/integration/built-attacks.test.ts` keeps the attacks on the search, the pages, the last release, the end of an attempt and the IDs of others.

Known, and left so:

- A person with a login can send 120 requests in 10 seconds, and then the others wait a second or more on a busy computer, but their pages come. Admin can deactivate the account.
- An address that Next.js cannot read, such as `/admin/classes/%FF`, gets its page before the proxy, so without the content security policy. It has no data and repeats nothing from the address.
- When the connection breaks after the answer of an action and before the end of the new page, the person sees the error page with the button to try again. The change is saved then.
- During a flood of logins, other logins are slow or say that the site is busy. A flood from many addresses must be stopped by the server in front of the site.
- A number in words, in groups of one or two digits, or with letters between them stays in a reason. Only admin writes reasons, and only the operator reads the audit log.

### The features that the owner accepted on this evening

Many accounts at once, numbers of another form, deleting what is empty, and the new main pages, attacked on the built site as teacher, student, visitor, deactivated admin and from another site.

Found and fixed:

- **Low: a phone number right behind a colon stayed in the audit log**, for example `هاتف:02 292 1234` or `هاتف:00962 79 123 4567`: `hideNumbers()` took the colon for a time. Now only a colon behind a digit makes a time.

Attacked without a result:

- Many accounts: only an active admin on the site itself creates them, and never an admin account. Ten requests at once with 60,000 signs of tashkeel, joiners or right-to-left signs, with 119,000 empty lines or with 5 MB: the site answered others within 0.1 seconds, and its memory grew by less than 70 MB. A name such as `<script>` or `=HYPERLINK(` is only text: the site writes no spreadsheet.
- An ID number that exists: the answer tells it only for a line that would make an account otherwise, so each wrong guess makes an account with its audit entry. The warnings come before the look into the database.
- Numbers of another form: 106,000 random numbers in the forms that were accepted before have the same normal form as before, so the same login. Full-width digits and Latin letters of another alphabet are refused and never changed, and every form that is accepted counts for the same login limit.
- `hideNumbers()`, `normalizePhoneNumber()` and `normalizeIdNumber()`: 124 hostile texts of one MB, each in less than 0.25 seconds.
- Deleting: a foreign ID, a wrong kind of ID and something that is not empty delete nothing. The new right DELETE of the app role reaches only rows without any row that points to them: the trigger refuses everything else, also a cascade and raw SQL. In `src/`, only `academic-deletes.ts` deletes from the three tables. `npm run check:data` stays right after a deletion.
- The main pages, as HTML and as data: no draft, cancelled, past or foreign exam for a student, a makeup exam only for its own student, nothing for a student who left, and nothing of an offering for a teacher whose assignment ended.

Known, and left so:

- An ID number of 6 digits is weak. Who knows the phone number can try 20 numbers in 15 minutes, so 1,920 a day and all of them in about 520 days, and easy ones such as 123456 first. With 7 digits it is 14 years. For the account of an admin the alarm starts at the first lock, for a student only with 300 failures in an hour.
- 6 digits alone stay in a name or a reason, as in a class name, and so do 9 digits with commas or a long tatweel between them.

### An admin who creates another admin, and the print sheets

Found and fixed:

- **Low: `npm run create-admin` showed an ID number that was pasted together with the other answers** on the terminal, because it came before its question. And the usage text offered `--id` for scripts, although npm prints every option: now it names stdin.

Attacked without a result:

- Creating an admin as teacher, student, visitor, deactivated admin, with an ended session and from another site, each with the right confirmation. As admin without the confirmation, with the one for another name or another warning, with one too many, as a file or in capital letters, with the role sent twice, and with ten other ways to write the role: nothing is created before the right confirmation of W59.
- The page for many accounts with the role ADMIN, with two roles, with a fourth column ADMIN and with the confirmation of an admin: no admin. The form that changes an account ignores a role.
- After 35 such requests, no phone number, ID number or HMAC was in the output of the site or in the audit log.
- `npm run create-admin`: another database name, an input that ends early, and two runs at the same moment save nothing wrong.
- The print sheets: a foreign offering, another role and an ended assignment get `/403`. A forged kind or month, SQL and HTML in the address give the usual sheet. The sheet has names and no other data of a student.

Known, and left so:

- The confirmation of W59 belongs to the name, not to the numbers, and is no secret: it protects an admin from a mistake, not from somebody who uses the login of an admin.
- An admin can also get an ID number of 6 digits after the warning W58. See above how long guessing takes.

### Reports from the result of an exam, and the continued warnings

Nothing was found. Attacked without a result:

- Reporting a question of an exam in 14 states: before the release, within the 24 hours, without an attempt, with an undecided request, with an own makeup exam that is open or later, cancelled or a draft again after the release, and others. The action accepts exactly the questions that the own page shows with the points. A question of another exam, a removed one, the ID of the question in the bank, another role and another site are refused.
- Practice and exams: after five reports in practice, the page of the exam is the same as the one of a student without them, except the own IDs, times and random values, and each question can still be reported there. "Already reported" speaks only about the same place, also when the limit of the day is reached. The limit counts both places together, so it tells nothing about a question.
- `/admin/continued-warnings` as teacher, student, visitor and deactivated admin, as HTML and as data: nothing of the list. For admin: no address, reason, old or new value, phone or ID number, also when they stand inside a warning. An admin made by the command and an entry of a teacher are not in it. HTML in a name stays text. 17 forged addresses and broken entries give the usual page. With 400,000 entries in the log it needs 0.2 seconds.
- The unique index: of eight equal reports at the same moment, without the lock of the site, one is saved, in practice and in an exam. The trigger refuses to change the exam of a report.
