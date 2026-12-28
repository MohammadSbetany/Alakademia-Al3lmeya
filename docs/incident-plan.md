# Incident plan

Find your case, follow the steps in order, write down times. Commands: [deployment.md](deployment.md). Stop, start and log of the site: its table "What depends on the host".

| What happened | Go to |
| --- | --- |
| Somebody uses the login of another person | A |
| Many failed logins (alarm, or a watch message) | B |
| Somebody got into the server, or saw a password or key | C |
| Data was changed or is gone | D |
| Data was stolen | E |
| Something under the site does not work (database, disk, memory, clock) | F |

For any other alarm: open `/admin/site-status` ("حالة الموقع"), each card says what to do.

## A. Somebody uses another person's login

1. In the site: **الحسابات** → the account → **تعديل** → new **رقم الهاتف** → **حفظ التغييرات**. This ends the session at once, and the old number no longer works. If you cannot get a new number now: **إلغاء التفعيل**.
2. An **admin** account: another admin does step 1. If there is no other admin, run `npm run create-admin` on the server, log in, and do step 1.
3. Read what was done with the account: SQL 2 and 5 below. An admin account: also SQL 3 and 4, and correct what was changed.
4. An **admin** account can create other admins. Open **الحسابات**, choose the role **مدير** (the newest is on top), and deactivate (**إلغاء التفعيل**) every admin that you do not know. SQL 3 shows who created whom.

## B. Many failed logins

1. Open "حالة الموقع". The site locks by itself. Wait.
2. Find the addresses: SQL 6. If it goes on for hours, block the address at the host. Careful: a whole school can share one address.
3. "محاولات على حساب مدير": change the phone number of that admin (A).

## C. The server, a password or a key was seen

A server that somebody else controlled is not repaired: make a new one, and set it up as in deployment.md, steps 0, 4, 5, 7 and 8, with the new values of the steps below. Not step 6: the admins are in the database.

1. **Stop the site.** Keep the old server switched off or cut from the internet (it is the evidence). Note the time.
2. **New database passwords**, all three, as the database admin: `\password alakademia_owner`, `\password alakademia_app`, `\password alakademia_backup`.
3. **New keys** at both storages (books and backups). Delete the old keys.
4. New `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` (`openssl rand -base64 32`), new SSH keys and host password, and a new deploy key for the code (delete the old one at GitHub). Write the new values into `.env` and `backup.env`. Take `BACKUP_PUBLIC_KEY` from **your own** key file (`age-keygen -y backup-key.txt`), never from the old server.
5. **`HMAC_SECRET` was on the server, so it was seen.** Add a second secret: `openssl rand -hex 32`, put it at the end of `HMAC_SECRET_EXTRA` in `.env`, then `npm run add-secret` (deployment.md, "If someone has seen `HMAC_SECRET`"). It ends all sessions.
   - Only a database password or a storage key was seen, never the server or `.env`: run `npm run end-sessions` instead.
6. **If the thief could also copy the database** (app or backup password, or the server): they can find the ID numbers from the old secret and that copy, **whatever you change now**. Login needs both numbers, so **change the phone numbers of all admins first**, then of teachers, then of students.
7. Look for what the thief added: SQL 1 (all admins) and 3. A thief with the app role can add accounts **without** an audit entry. Deactivate every account that you do not know. No account can be deleted, also not with SQL: the database refuses it.
8. Run `npm run build`, so the site uses the new key of the forms. Then run `npm run db:deploy` (deployment.md, step 5): it sets the rights and settings of the app and backup role again, and refuses when one of them can do too much. Was data changed too? Go to D before starting.
9. **Start the site**, run `npm run check:deployment -- https://your-address` (deployment.md, step 9). Watch "حالة الموقع" for some days. Then E, if data could be read.

## D. Data was changed or is gone

1. **Stop the site**, so nothing more changes.
2. **Keep the broken database.** Never drop it or restore over it.
3. Find **what** is wrong: `npm run check:data` on the server names the broken rows by their ID, and only reads ([deployment.md](deployment.md#check-the-data)). It cannot see a wrong value that is possible, like 80 in place of 90. Keep the output.
   Find **when** it happened: SQL 3 and 4. Ask the people who noticed it.
4. Choose a backup from **before** that time, by the time that the **storage** shows (a thief with the public key can make a false backup with any name).
5. Restore into a **new** database on your computer or the database server: deployment.md, "Restore into a new empty database", then `npm run db:deploy`. The owner role must not be a superuser: a false backup could take over the server.
6. Compare with the broken one, for the lost work: exams, attendance, grades after the time of the backup. Write it down, so teachers can enter it again.
7. Change the database name in `DATABASE_URL` and `BACKUP_DATABASE_URL`, run `npm run check:data` (`Everything is right.`), start the site. Check one login, one book, "حالة الموقع".
8. A backup from before `npm run add-secret` needs the old `HMAC_SECRET_EXTRA` without the newest secret; then run `npm run add-secret` again with the site stopped.
9. Tell the teachers and students what is lost.

## E. Data was stolen

1. Do **C**.
2. **Tell the academy the same day**, in writing:
   - **What data:** names, phone numbers, roles, the last 4 digits of ID numbers (the full numbers can be found if the secret was seen too), classes, attendance, exams, answers, grades, login times and addresses. Passwords: there are none.
   - **Since when**, and how you know it. Say also what you do not know.
   - **What people should do:** beware of calls and messages that use their data; never give their ID number to someone who calls; tell the academy a new phone number.
   - **What you did**, and whom to ask.
3. The academy decides whom else to inform, as the law requires.

## F. Something under the site does not work

Nothing is saved by half, and no saved answer of a student is lost. The page of an exam keeps new answers in the browser and sends them again, but **the time of the exam goes on**. Give a makeup exam to students who lost much time.

| What happened | What people see | What you do |
| --- | --- | --- |
| The database is off, or does not answer | "تعذّر فتح الصفحة", and at the login "الموقع مشغول الآن" | Start the database. The site works again by itself, without a restart. After a lost connection it can take 35 seconds |
| The database is very slow | The same, after 5 seconds of waiting | Look at the server of the database: disk, memory, another program |
| The site does not start | Nothing opens: the proxy answers with an error 502 | Read the log of the site. `Invalid environment variables:` names the wrong lines of `.env`. `The site stops, because …` says what to do. `EADDRINUSE`: a copy is running already |
| The server was restarted, by the host or after a loss of power | Nothing opens for a minute or two | The site, PostgreSQL and the proxy must start by themselves: `systemctl is-enabled alakademia postgresql nginx` says `enabled` three times. Then look at "حالة الموقع", and at the row below |
| The certificate has ended | The browser warns that the connection is not safe | Renew it (deployment.md, "The proxy"). Never tell people to go on in spite of the warning |
| The site was stopped in the middle of work | The connection is lost | Start it. An exam whose time ended meanwhile is ended correctly. After a release of grades look at "طلاب بانتظار قرار الإدارة" and the waiting list: students whose result or move is missing have "إعادة المحاولة" |
| The disk is full | Pages still work. An upload of a book waits and tries again | `df -h` shows it. Make room: old lines of the log (`sudo journalctl --vacuum-size=500M`), and with a folder as backup storage the files in `hourly/` that are older than 3 days. Never delete files of PostgreSQL or of the books. Nothing must be repeated by hand. The log misses the lines of this time |
| The storage of the books is off, or a book file is lost | "تعذّر فتح الكتاب الآن" | Start the storage. A lost file: [Bring back the books](deployment.md#bring-back-the-books-own-computer). Until then such a file cannot be published |
| No memory left | "حاول مرة أخرى" at a PDF or an upload | Try again. If it comes back, the server needs more memory |
| The clock jumped | Exams end too early or too late | Correct the clock, then give a makeup exam to everybody who lost time |
| The alarm "إعدادات الخادم" after a new version | Some pages can fail | The log says it with `Configuration error`, and `npm run check:deployment` at "Migrations". A missing migration: `npm run db:deploy`; the alarm ends within a minute, without a restart. A database that is newer than the site: an old copy was started, start the newest version |
| The alarm "إعدادات الخادم" with `the trusted IP header is missing` in the log | Nothing | A request came around the proxy, mostly your own test at port 3000. The alarm ends after one hour. If it was not you: port 3000 is open to the internet, close it in the firewall (deployment.md, step 0) |
| A second copy of the site was started | On the same port it stops by itself. On another port both work | Stop one: each copy counts the login limits and requests for itself |

## Read the audit log

Use the **backup** role: it can only read the data. On the server (or through your protected way to the database):

```bash
psql -h localhost -U alakademia_backup -d alakademia
```

Then, once:

```sql
SET TIME ZONE 'Asia/Hebron';
\pset pager off
```

Change the example times. Do not copy phone numbers into messages.

**1. All admins** (and the ID of each account; for one person use `WHERE full_name LIKE '%name%'`):

```sql
SELECT id, full_name, role, created_at, deactivated_at FROM users WHERE role = 'ADMIN' ORDER BY created_at;
```

**2. By user:** what this account did, and what was done to it. Type the first line once, then paste the `id` into the second:

```sql
\set log 'SELECT a.created_at, a.action, u.full_name AS done_by, a.ip_address, a.details FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id'
\set who '00000000-0000-0000-0000-000000000000'
:log WHERE a.user_id = :'who' OR a.details::text LIKE '%' || :'who' || '%' ORDER BY a.created_at DESC LIMIT 200;
```

**3. By action:** changes of accounts and keys (`system_initialized` is the first admin, and `admin_created` every later one: with a name in `done_by` it was created in the site, without one on the server):

```sql
:log WHERE a.action IN ('system_initialized', 'account_created', 'admin_created', 'account_phone_updated', 'account_id_updated',
  'account_reactivated', 'account_deactivated', 'teacher_assigned', 'login_secret_changed', 'all_sessions_ended', 'database_restored')
  ORDER BY a.created_at DESC LIMIT 200;
```

**4. By time:**

```sql
:log WHERE a.created_at >= '2026-12-27 08:00' AND a.created_at < '2026-12-27 12:00' ORDER BY a.created_at;
```

**5. Logins of one account** (uses `who` from 2):

```sql
SELECT l.attempted_at, l.successful, l.ip_address FROM login_attempts l
JOIN users u ON u.phone_number = l.phone_number AND u.id_number_hmac = l.id_number_hmac
WHERE u.id = :'who' ORDER BY l.attempted_at DESC LIMIT 50;
```

**6. Failed logins of the last day, by address:**

```sql
SELECT ip_address, count(*), min(attempted_at) AS first, max(attempted_at) AS last FROM login_attempts
WHERE successful = false AND attempted_at > now() - interval '1 day'
GROUP BY ip_address ORDER BY count(*) DESC LIMIT 20;
```

An empty result means there is nothing. An error: check the role and the database (`\c`). Leave with `\q`.
