# Deployment

How to put the site on a real server, keep it running and bring it back. When something bad happened, start with [incident-plan.md](incident-plan.md).

No host is chosen yet. Everything that depends on the host is in [one place](#what-depends-on-the-host).

**The two computers** in this guide:

- **Server**: where the real site runs. Run the commands as the user of the site, in the folder of the site (here `/srv/alakademia`).
- **Own computer**: yours. It keeps the private backup key, which must **never** be on the server.

**Proved and not proved.** The steps for the database roles, backup, restore, a new secret and ending sessions were run once exactly as written, on a temporary PostgreSQL 16 on one computer, with folders as storage. **Not proved:** the cron line, a real S3 storage, a real host (service file, proxy, HTTPS, `npm run check:deployment` against it), and a connection pooler together with a real host.

## What the host must offer

| Point | Why |
| --- | --- |
| A server or container that keeps running (no functions, so not Vercel), Node.js 24.15 or newer (24 or 26, not 25), 2 GB of free memory or more **beside** the site and PostgreSQL, native programs allowed | Limits and timers need one lasting process. Splitting books needs memory. The PDF of the answers is made by a native program that may use up to 2 GB |
| Exactly **one** server | The limits are counted in its memory |
| A clock that is corrected all the time in small steps (`chrony` or `systemd-timesyncd`). Never set it by hand during an exam | The end of an exam is a time of the server. When its clock jumps forward by 10 minutes, every student loses 10 minutes |
| Answers of up to 60 minutes, bodies of 11 MB, no buffering of answers | Books and Word files |
| PostgreSQL 16 or newer, three roles, not open to the internet, `log_error_verbosity = terse` | [Database](#2-the-database-and-its-three-roles) |
| PostgreSQL built with ICU, and a database with the encoding UTF8. Check: `SELECT count(*) FROM pg_collation WHERE collname = 'ar-x-icu'` gives 1, and `SHOW server_encoding` gives `UTF8`. No extension is needed | Names in Arabic order, and the search in every spelling. The migrations fail without them |
| Encrypted connection with a checked certificate, when the database is on another computer | |
| A direct connection for migrations and backups. A pooler is allowed for the site | [A connection pooler](#a-connection-pooler) |
| A proxy that replaces one IP header, redirects http to https, passes on the host name | [Proxy](#the-proxy) |
| A limit for floods in front of the site | The site alone can be filled with requests |
| Private storage for the books, and another one at another place for the backups, with a key that can only add files and deletion by age | |
| A scheduled command, with `pg_dump` | Backups |
| Secrets apart from the code, and separate ones for the build, the site and the backup | |

Everything here works without a paid service.

### Room for four years

Measured on 2026-12-28 with made-up data: 1,200 students' accounts (600 study at the same time), 40 classes, 5,600 lectures, 40,000 attempts of exams, 166,000 practice exams, 600,000 audit entries. All sizes grow evenly, about a quarter of them each year.

| What | After four years | What to do |
| --- | --- | --- |
| Database | About 2.2 GB | Give it 10 GB |
| One backup of the database | About 240 MB, 1 minute on a busy computer | Nothing. It runs every hour |
| All backups together, with the ages of [step 3](#3-the-storage) | **About 28 GB**, without the books. Every day 6 GB are sent | Look at the free amount of the storage. Too small: delete `hourly/` after 1 day, then about 17 GB |
| Memory of PostgreSQL | A page of grades reads 100 to 400 MB from the database. From memory that takes 1 second, from the disk 10 | `shared_buffers` of 1 GB when the server has 4 GB or more. PostgreSQL starts with only 128 MB |

## The secrets

Every secret of the real site is **new**. Never use one from your own development. Never put one in Git, a chat, an email or a screenshot.

| Secret | Protects | Copies | If it is lost | How to change it |
| --- | --- | --- | --- | --- |
| `HMAC_SECRET` | ID numbers (the login) | **Two safe places outside the host** (password manager, and paper in a locked drawer). Never beside a backup | Nobody can log in. Every ID number must be entered again by hand | Never change it. See [someone has seen it](#if-someone-has-seen-hmac_secret) |
| `HMAC_SECRET_EXTRA` | The same | The same two places | The same | Only add one more at the end |
| Private backup key | All backups | Two safe places, never on the server | **All backups are useless** | Make a new pair, put the new public key in `BACKUP_PUBLIC_KEY`. Keep the old key while old backups exist. Then [copy the books again](#a-new-backup-storage-or-a-new-backup-key) |
| Password of the owner role | Tables, the audit log | Password manager. **Not on the server** | Set a new one as the database admin | `\password alakademia_owner` |
| Password of the app role | Data of the site | Password manager, `.env` of the server | Set a new one | `\password alakademia_app`, change `DATABASE_URL`, restart the site |
| Password of the backup role | Reading all data | Password manager, `backup.env` | Set a new one | `\password alakademia_backup`, change `BACKUP_DATABASE_URL` in `backup.env` |
| Database admin, host account, SSH key | Everything | Password manager, two-step login | Ask the host | At the host |
| Key of the book storage | Books | `.env` and `backup.env` | Make a new one | Make a new key, change both files, `npm run check:storage`, restart, delete the old key |
| Key of the backup storage | Adding backups | `backup.env` | Make a new one | Make a new key, change `backup.env`, `npm run backup`, delete the old key |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | Forms of the site | Password manager, `.env` | Make a new one | Build again. Forms that are open fail once |

The public backup key (`BACKUP_PUBLIC_KEY`) is not secret. An ID number of an admin together with the phone number is a login: keep them private.

## First deployment

### 1. Create the secrets (own computer)

In the project folder:

```bash
openssl rand -hex 32
```

This is `HMAC_SECRET`. Save it **now** in both safe places. The first start of the site saves a check value of it in the database, and from then on the site starts only with this secret.

```bash
openssl rand -base64 32
openssl rand -hex 24
openssl rand -hex 24
openssl rand -hex 24
```

The first is `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`. The other three are the passwords of the three database roles. Hex passwords need no special writing in an address.

Make the pair of keys of the backups, in a folder outside the project:

```bash
mkdir -p ~/alakademia-keys && cd ~/alakademia-keys
(umask 077; age-keygen -pq -o backup-key.txt)
age-keygen -y backup-key.txt
```

The last command shows the public key (`age1…`) for `BACKUP_PUBLIC_KEY`. `age` must be version 1.3 or newer. Without the `age` program, run this **in the project folder** (after `npm ci`) instead. It also writes the file into `~/alakademia-keys`:

```bash
(umask 077; mkdir -p ~/alakademia-keys; node --input-type=module -e "import { generateIdentity, identityToRecipient } from 'age-encryption'; const key = await generateIdentity(); console.log('# public key: ' + await identityToRecipient(key) + '\n' + key)" > ~/alakademia-keys/backup-key.txt)
```

The public key is then in the first line of `~/alakademia-keys/backup-key.txt`. The file is never in the project folder: one `git add` would send it to GitHub. Save a copy of the whole file in two safe places. It never goes to the server.

### 2. The database and its three roles

On the server, connect as the database admin that the host gave you (not as a role of the site):

```bash
psql -h localhost -U postgres -d postgres
```

Type these lines one by one. Each `\password` asks twice for the password that you created, and shows nothing:

```text
CREATE ROLE alakademia_owner LOGIN CREATEDB;
\password alakademia_owner
CREATE ROLE alakademia_app LOGIN;
\password alakademia_app
CREATE ROLE alakademia_backup LOGIN;
\password alakademia_backup
ALTER SYSTEM SET log_error_verbosity = 'terse';
ALTER SYSTEM SET log_parameter_max_length = 0;
SELECT pg_reload_conf();
\q
```

You should see `CREATE ROLE` three times, `ALTER SYSTEM` twice, and `t`. If `ALTER SYSTEM` is refused, set `log_error_verbosity` to `terse` and `log_parameter_max_length` to `0` in the panel of the host. Both keep the values of the statements (phone numbers and more) out of the log of the database. Never switch on `auto_explain` there: it writes the plan of each statement with its values into the log, also with these two settings. `npm run check:deployment` finds it. None of the three roles is a superuser.

Then create the database **as the owner role** (it asks for its password):

```bash
psql -h localhost -U alakademia_owner -d postgres -c 'CREATE DATABASE alakademia'
```

You should see `CREATE DATABASE`. The host has already made a database? It must belong to the owner role, and nothing in it to the app or the backup role, else step 5 refuses it. As the database admin: `ALTER DATABASE alakademia OWNER TO alakademia_owner;`

The three addresses are:

```text
postgresql://alakademia_owner:PASSWORD@localhost:5432/alakademia
postgresql://alakademia_app:PASSWORD@localhost:5432/alakademia
postgresql://alakademia_backup:PASSWORD@localhost:5432/alakademia
```

For a database on **another computer**, add `?sslmode=verify-full` to all three (and `&sslrootcert=/path/to/ca.pem` when the host gives such a file). Nothing else may stand after the `?` in the owner and backup address. Migrations and backups connect directly, not through a pooler.

### 3. The storage

Books: choose `STORAGE_DRIVER=s3` or `local`. Backups: `BACKUP_DRIVER=s3` or `local`, **never the same storage as the books**, and at another place than the server.

For S3 storage of the books:

- A private bucket: no public access, no CORS rule.
- The key of the site may use only this bucket.
- A lifecycle rule removes unfinished uploads after 2 days.

For a folder of the server (`local`, one single server only): a full path outside the folder of the app (a deployment replaces that folder), never inside `public/` or `.next/`.

For the storage of the backups:

- The key of the server may **only add** files: no read, no delete.
- Turn on **versioning or object lock**, because a key that can add can also overwrite. With versioning, add a rule that removes old versions too.
- Rules by folder: delete `hourly/` after 3 days, `daily/` after 35, `monthly/` after 400, unfinished uploads after 2 days. **Never delete `books/`.**

### 4. The files with the settings (server)

The folder of the site has the code (`git clone`). Create `/srv/alakademia/.env`, readable only for the user of the site:

```bash
cd /srv/alakademia
(umask 077; touch .env)
nano .env
```

Its lines (the names and their meaning are in `.env.example`). Put each value in single quotes. Without `STORAGE_DRIVER` nothing starts: not the site, and also not `npm run create-admin` and `npm run seed:prod`. They say `STORAGE_DRIVER is missing`.

```text
NODE_ENV='production'
DATABASE_URL='postgresql://alakademia_app:…'
HMAC_SECRET='…'
TRUSTED_IP_HEADER='x-real-ip'
STORAGE_DRIVER='s3'
S3_ENDPOINT='https://…'
S3_REGION='…'
S3_BUCKET='…'
S3_ACCESS_KEY_ID='…'
S3_SECRET_ACCESS_KEY='…'
NEXT_SERVER_ACTIONS_ENCRYPTION_KEY='…'
NEXT_DEPLOYMENT_ID=''
```

With `local` storage write `STORAGE_DRIVER='local'` and `STORAGE_LOCAL_DIR='/full/path'` in place of the `S3_` lines. `TRUSTED_IP_HEADER` is the header that your proxy sets. `PRACTICE_EXAMS_PER_DAY`, `LIMIT_SESSION_PER_MINUTE` and `LIMIT_VISITORS_PER_MINUTE` can stay away.

**Never write `OWNER_DATABASE_URL` into this file.** The running site must not know the owner. Then create the file of the backup:

```bash
sudo mkdir -p /etc/alakademia
sudo install -m 600 -o "$USER" /dev/null /etc/alakademia/backup.env
nano /etc/alakademia/backup.env
```

```text
BACKUP_DATABASE_URL='postgresql://alakademia_backup:…'
BACKUP_PUBLIC_KEY='age1…'
BACKUP_DRIVER='s3'
BACKUP_S3_ENDPOINT='https://…'
BACKUP_S3_REGION='…'
BACKUP_S3_BUCKET='…'
BACKUP_S3_ACCESS_KEY_ID='…'
BACKUP_S3_SECRET_ACCESS_KEY='…'
STORAGE_DRIVER='s3'
S3_ENDPOINT='https://…'
S3_REGION='…'
S3_BUCKET='…'
S3_ACCESS_KEY_ID='…'
S3_SECRET_ACCESS_KEY='…'
```

The `STORAGE_` and `S3_` lines are the same as in `.env`. With a local backup storage write `BACKUP_DRIVER='local'` and `BACKUP_LOCAL_DIR='/another/disk'`. This file has no `HMAC_SECRET` and no `DATABASE_URL`.

### 5. Install, check the storage, prepare the database (server)

```bash
cd /srv/alakademia
npm ci --include=dev
npm run check:storage
```

`--include=dev` is needed: the build and the migration tool use these packages, and with `NODE_ENV=production` npm leaves them out. The installation also makes the database client (`postinstall`), so never use `--ignore-scripts`. You should see `The storage works (…)`. When it fails, it names the step and a short code. Run it as the same user as the site, also after every change of the storage settings.

Now the database. The owner address is typed hidden, so it is not saved in the history of the terminal. **Copy the `read` line alone**, press Enter, paste the address, press Enter:

```bash
read -rs OWNER_DATABASE_URL
```

Then:

```bash
export OWNER_DATABASE_URL
(set -a; . /etc/alakademia/backup.env; set +a; npm run db:deploy)
unset OWNER_DATABASE_URL
```

You should see the steps 1 to 6 and `The database is ready.` When it says `Failed in step "…"`, it names the reason. It also refuses roles that can do too much: an app role that owns the database, its schema or a table, and a backup role that can do more than read. Correct the role as the database admin. The command can run again. If a migration failed, read the log of PostgreSQL, and ask the developer.

### 6. The first admin (server)

Run this once, before anyone else has an admin account.

1. Add three lines to `.env` with `nano .env`: `ADMIN_NAME='…'`, `ADMIN_PHONE='…'`, `ADMIN_ID_NUMBER='…'`.
2. Run `npm run seed:prod`
3. **Delete the three `ADMIN_` lines** from `.env`. The site does not need them.

The command does not show the phone number or ID number. It does nothing when an admin already exists, also a deactivated one. Never run `npm run seed:dev` on the server: its accounts can be read in the code.

### 7. Build and start (server)

Check once that `HMAC_SECRET` in `.env` is exactly your saved one. Then:

```bash
perl -pi -e "s/^NEXT_DEPLOYMENT_ID=.*/NEXT_DEPLOYMENT_ID='$(git rev-parse --short HEAD)'/" .env
npm run build
```

Then start the site with the service of the host (see below). The log of the site should say `The check value of HMAC_SECRET is saved now`, and no line with `Configuration error`. Open `https://your-address/login` and log in. The main page of admin shows a red line "يوجد تنبيه في حالة الموقع". This is right: there is no backup yet. It goes away within a minute after the first backup (step 8). If it stays, open "حالة الموقع": it says what else is wrong.

### 8. Backups every hour (server)

First by hand:

```bash
(set -a; . /etc/alakademia/backup.env; set +a; cd /srv/alakademia && npm run backup)
```

You should see the steps and `The backup is complete.` `pg_dump` must be on the server, in the version of the database or newer.

Then the scheduler of the host. With cron (`crontab -e`), **not tested as a cron line**. The `PATH` must contain `node` and `pg_dump` (`which node pg_dump` shows their folders):

```text
PATH=/usr/local/bin:/usr/bin:/bin
17 * * * * cd /srv/alakademia && node --env-file=/etc/alakademia/backup.env --import ./scripts/register-ts.mjs scripts/backup.ts >> "$HOME/backup.log" 2>&1
```

After one hour, look at `~/backup.log` and at the storage: a new file in `hourly/`. A scheduler that does not work shows as the alarm "النسخ الاحتياطي" after 3 hours. A host without a scheduler: any computer that can reach the database can run the backup, but it must never hold the private key.

### 9. Check the whole deployment (server)

```bash
(set -a; . /etc/alakademia/backup.env; set +a; cd /srv/alakademia && npm run check:deployment -- https://your-address)
```

You should see 15 lines that start with `ok`, and `Everything is good.` A line with `WRONG` says what to do. The command makes one failed login on purpose. If the address line says "private address", run the command from another place too.

"PDF of the answers" makes a small file with the same program as the site, and looks at the free memory. `WRONG` means: admin cannot share the answers of an exam, or the server is too small for a large exam. Run the command as the user of the site. A limit that is set only in the service of the site (for example of its memory) is not seen.

"Clock changes" shows the days on which the site changes the clock in Hebron. Compare them with the days of the authorities: see [the clock in Hebron](#the-clock-in-hebron).

"Storage of the backups" is `WRONG` when the key can delete files. It cannot show whether the key can **replace** a file: look yourself that versioning or object lock is on. With a folder it is `ok`, but who gets into that computer can delete the backups.

The command does not check that the proxy refuses `TRACE` and the path `*`. Check it by hand:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X TRACE https://your-address/
curl -s -o /dev/null -w '%{http_code}\n' --request-target '*' https://your-address
```

Any number from 400 to 499 is right. `500` means that the request reached the site: see [the proxy](#the-proxy).

### 10. A watch service

The site sends no message by itself. Create a free account at a watch service, and let it open these addresses every few minutes, with a message to you when the status is not 200:

- `https://your-address/api/health/alarms`: `ok` (200), or `alarm` (503). It gives no reason.
- `https://your-address/api/health`: the site runs.

The admins see the reason on the page "حالة الموقع" (`/admin/site-status`), and the log has `Alarm started: …`.

Then make the first [rehearsal of a restore](#rehearsal-before-going-live-and-every-3-months) **before students use the site**, and measure [the speed of an exam](#the-speed-of-an-exam) and [of the grades](#the-speed-of-the-grades) **before the first real exam**.

## A new version

Not during an exam. All on the server (Linux), in the folder of the site.

```bash
npm run check:exams
```

`Do not stop the site now.` and lines with `WAIT`: wait. Lines with `NOTE` are only a warning (an open exam can be started at any moment).

```bash
(set -a; . /etc/alakademia/backup.env; set +a; npm run backup)
```

Stop the site (service of the host). Then:

```bash
git pull
npm ci --include=dev
perl -pi -e "s/^NEXT_DEPLOYMENT_ID=.*/NEXT_DEPLOYMENT_ID='$(git rev-parse --short HEAD)'/" .env
npm run build
read -rs OWNER_DATABASE_URL
```

Paste the owner address (as in step 5), then:

```bash
export OWNER_DATABASE_URL
(set -a; . /etc/alakademia/backup.env; set +a; npm run db:deploy)
unset OWNER_DATABASE_URL
```

Start the site, and run `npm run check:deployment` as in step 9.

Keep `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` always the same, so a form that is open during the update still works. `NEXT_DEPLOYMENT_ID` changes with each version, so an open page loads the new version with the next click. If the build fails, go back with `git checkout` of the old version and build again (before `db:deploy` nothing in the database has changed).

### Updates of packages

A critical security fix of Next.js: at once. Everything else: once a month, on your own computer, never on the server.

1. Look: `npm audit` shows known security problems, `npm outdated` shows newer versions. Take a newer version when it fixes a security problem or a fault that the site has, and read its release notes first. A new first number (for example Prisma 8) is a project of its own, not a monthly update.
2. Install one package at a time with its exact version, for example `npm install --save-exact next@16.5.4`. Packages that belong together go in one command with the same version: `prisma`, `@prisma/client` and `@prisma/adapter-pg`, or `react` and `react-dom`.
3. Write the new version into `tests/unit/config/project-files.test.ts`, if the package is there.
4. After an update of Prisma: take `overrides` out of `package.json`, run `npm install` and `npm audit`. No problem: leave it out. A problem: put it back, with versions that have the fix.
5. Check: `npm audit`, `npm audit signatures`, `npm run check` and `npm run test:e2e`.
6. Commit `package.json` and `package-lock.json` together, one commit for each package. Then follow "A new version".

`npm ci` installs exactly what `package-lock.json` says. It needs the internet for `registry.npmjs.org`, and for `binaries.prisma.sh`: from there Prisma loads the program that `npm run db:deploy` uses.

### The clock in Hebron

The authorities decide each year when the clock changes, sometimes only days before. Node.js and PostgreSQL each have their own list of these days. With an old list, every exam and lecture between the old and the new day would be one hour wrong.

- Each March and October, and when the authorities say a new day: run `npm run check:deployment` and compare the line "Clock changes" with the official days.
- Another day: update Node.js on the server (its list is inside the program) and the time zone data of the PostgreSQL server (on Linux often the package `tzdata`; then start PostgreSQL again). Then start the site again.
- Exams that were planned before the update keep their moment, so their time on the clock can move by one hour. Admin looks at every exam between the old and the new day, and corrects its start and end. Lectures keep their time on the clock.
- Old phones and computers can have an old list too. The student sees the remaining time from the server, so it is right.

## The speed of an exam

**Before the first real exam, and after a change of the host.** The command plays 500 students who take an exam at the same time, and says whether the server is fast enough. It takes about 6 minutes. It never uses the real database: it needs an own one whose name starts with `alakademia_test_`, and refuses every other name.

Run it on the server, in the folder of the site, when nobody uses the site (it needs the whole processor). The real site can go on running.

1. Create the empty database (it asks for the password of the owner role):

   ```bash
   psql -h localhost -U alakademia_owner -d postgres -c 'CREATE DATABASE alakademia_test_speed'
   ```

2. **Copy the `read` line alone**, press Enter, paste the **owner** address with the name `alakademia_test_speed` at the end, press Enter. Nothing is shown.

   ```bash
   read -rs MEASURE_DATABASE_URL
   ```

3. Measure:

   ```bash
   export MEASURE_DATABASE_URL
   npm run measure:exam
   ```

4. Delete the database, also after a failure. For another try start again with step 1:

   ```bash
   unset MEASURE_DATABASE_URL
   psql -h localhost -U alakademia_owner -d postgres -c 'DROP DATABASE alakademia_test_speed'
   ```

**How to read it.** Each line starts with `ok` or `WRONG`. "95% in 1.80 s" means: 95 of 100 students waited 1.80 seconds or less. At the end you should see `Everything is good.` Part 1 has students at home, each with an own address. Part 2 has all of them in one school, with one address.

| You see | What to do |
| --- | --- |
| `NOTE: the computer was busy` | Something else was running. Measure again later |
| `WRONG` only at "all at the same moment" | It is the hardest moment, and rare: real students need some seconds to press the button. Who gets "حاول مرة أخرى" presses again. Better: a server with a faster processor. One fast core helps more than many slow ones, because the site uses one core |
| `WRONG` at "Save an answer" | Do not hold an exam with so many students on this server. Try fewer: `npm run measure:exam -- --students=200` |
| `failed: … auth.busy` or `the site was too busy` | The server is too slow for so many at once: the same two answers |
| `failed: … refused by the request limit` | Look at `LIMIT_SESSION_PER_MINUTE` and `LIMIT_VISITORS_PER_MINUTE` in `.env`: leave them away |
| `WRONG` at "In the database" or "A correction" | Ask the developer. No exam before it is clear |

It does not measure the internet, the proxy or the phones of the students.

### The speed of the grades

**Before the academy uses the grades, and after a change of the host.** The command makes an academy with 1,000 students and four years of grades, opens the pages, releases grades, and moves students to the next year. It takes about 2 minutes and 1 GB of disk. The steps are those above, with this command in step 3:

```bash
export MEASURE_DATABASE_URL
npm run measure:grades
```

Each line starts with `ok` or `WRONG`, with the time that half of the tries needed. The allowed times come from a fast developer's computer, so a server can be slower without a problem:

| You see | What to do |
| --- | --- |
| `NOTE: the computer was busy` | Something else was running. Measure again later |
| `WRONG` at a page, a list or a dialog, but under 1 second | Nothing |
| `WRONG` at a page, a list or a dialog, over 3 seconds | The server is too slow. A faster processor, or more memory for the database |
| `WRONG` at "pass mark of a year", "percentages", "activities" or "results by hand", over 5 seconds | The site stops such a change after 10 seconds and saves nothing. Do not wait for that: a faster server |
| `stopped after …`, then `Failed: P2028` | The site itself ended a page or a change that took too long. The computer was very busy, or the server is much too slow |
| `WRONG` at a "release" | The grades are saved first, so nothing is lost: admin only waits longer. Over 20 seconds: release fewer offerings at once |

### Many students in one place

In a school or on the Wi-Fi of the academy, all students have one address. Measured with 500 students, one address and the normal limits, on a developer's computer: all could log in within 45 seconds, start, save and submit. The site counts a student who is logged in alone, not with the address. Two things can still stop them:

- **Wrong logins.** After 200 wrong logins from one address within 15 minutes, nobody there can log in for 15 minutes. With 225 wrong tries, 56 of 500 students stayed outside. Who is logged in already is not affected. So **let the students log in the day before**, with "تذكرني" (the login then lasts 30 days, otherwise 24 hours), and correct wrong numbers then.
- **The proxy.** Its limit of open requests for one address must be much higher than the number of students: see [The proxy](#the-proxy).

Leave `LIMIT_VISITORS_PER_MINUTE` away for up to about 900 students who log in within one minute (3 requests for each, 3,000 allowed). For more, let them log in earlier, or set 4 for each student.

## Backup and restore

`npm run backup` saves the whole database, encrypted with the public key, into `hourly/` (and the first one of a day or month also into `daily/` and `monthly/`), each with a `.json` file of row counts. It copies each new book file once into `books/`. The times in the file names are UTC.

### Own computer: what you need once

- A copy of the project **without a `.env` file**, so that no development setting is used by mistake: `git clone <repository> ~/alakademia-tools`, then `cd ~/alakademia-tools && npm ci`.
- `pg_restore` and `psql` in the version of the server or newer.
- The private key file `~/alakademia-keys/backup-key.txt`.

The commands there say `.env not found. Continuing without it.` This is right.

### Restore into a new empty database (own computer)

1. Choose a backup in the storage and download the `.dump.age` file **and its `.json` file** into one folder. **After a break-in** choose a backup from before it, by the time that the **storage** shows, not by the name: a thief with the public key can make a false backup.
2. Create a new empty database as the owner role (see "Real loss" below for where):

   ```bash
   psql -h localhost -U alakademia_owner -d postgres -c 'CREATE DATABASE alakademia_restored'
   ```

3. Give the three addresses, all with the **new** database name. The owner role must be a plain role as in "The database and its three roles". The command refuses a superuser, and a role that may use files or programs of the database server: a false backup could take over the whole server with it. Copy each `read` line **alone**, press Enter, paste the address, press Enter. Nothing is shown.

   ```bash
   cd ~/alakademia-tools
   read -rs OWNER_DATABASE_URL
   ```

   ```bash
   read -rs DATABASE_URL
   ```

   ```bash
   read -rs BACKUP_DATABASE_URL
   ```

4. Restore. Use the real file name of your backup:

   ```bash
   export OWNER_DATABASE_URL DATABASE_URL BACKUP_DATABASE_URL
   npm run restore -- ~/Downloads/restore/BACKUP.dump.age ~/alakademia-keys/backup-key.txt
   ```

   It asks `Type the name of the database…`: type `alakademia_restored`. At the end: `The database is restored. Next: npm run db:deploy`. It lists what was saved after the backup as lost: exams, attendance, grades.

   - `Not restored. …`: nothing was changed. Read the reason (wrong key, damaged file, database not empty).
   - `… tables have another number of rows`: the database is restored, but compare the list above.
   - `HMAC_SECRET is not the one of this backup`: the database is restored, but this terminal has the secret of another database. Correct it before the next commands.

5. Set the rights and the newest migrations:

   ```bash
   npm run db:deploy
   unset OWNER_DATABASE_URL
   ```

   You should see `The database is ready.`

The official `age` program can also open a backup, without this project: `age -d -i ~/alakademia-keys/backup-key.txt -o backup.dump BACKUP.dump.age`. The result has personal data: delete it after use.

### Real loss: bring the site back

The new database is on the database server of the site. Your computer reaches it only through a protected way (see "What depends on the host"), and `localhost:5432` in the lines above becomes that way. Then:

1. Do steps 1 to 5 above. Do not delete the old database.
2. On the server: stop the site, change the database name in `DATABASE_URL` (`.env`) and in `BACKUP_DATABASE_URL` (`backup.env`). [Check the data](#check-the-data), then start the site.
3. Only if the **books** are lost too, follow the next part first.
4. Log in with your own phone number and ID number. Everybody must log in again.

The site must have **the same `HMAC_SECRET`** (and `HMAC_SECRET_EXTRA`) as when the backup was made, else it stops at the start. A backup from before `npm run add-secret` needs the old `HMAC_SECRET_EXTRA` without the newest secret; after the restore [add the secret again](#if-someone-has-seen-hmac_secret).

### Bring back the books (own computer)

Download the folder `books/` of the backup storage. In the same terminal as the restore, give the settings of the site: the secret of the restored database, and the storage by its name. Without them the command refuses and changes nothing. Each `read` line alone:

```bash
read -rs HMAC_SECRET
```

If the site has a `HMAC_SECRET_EXTRA`, also this one:

```bash
read -rs HMAC_SECRET_EXTRA
```

```bash
read -rs S3_SECRET_ACCESS_KEY
```

```bash
export HMAC_SECRET HMAC_SECRET_EXTRA S3_SECRET_ACCESS_KEY
export STORAGE_DRIVER=s3 S3_ENDPOINT='https://…' S3_REGION='…' S3_BUCKET='…' S3_ACCESS_KEY_ID='…'
npm run restore:books -- ~/Downloads/restore/books ~/alakademia-keys/backup-key.txt
```

`DATABASE_URL` is still set from the restore (the app role, the restored database). The first line names the database and the kind of storage: with a wrong one, stop with Ctrl+C. Each book should end with `restored` or `was complete`. It also makes the pages for the reader again. `NOT RESTORED` names the file ID. The command can run again. With a `local` storage: use `export STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$HOME/books-restored"`, then copy that folder to the folder of the server, for the user of the site.

### Rehearsal: before going live, and every 3 months

Do it on your own computer with its own PostgreSQL, with a **real** backup. Once, create the three roles there as in "The database and its three roles" (`psql -d postgres`, other passwords are fine).

1. Do steps 1 to 5 with the database name `alakademia_restored`.
2. Give the secret of the real site: `read -rs HMAC_SECRET` (and `read -rs HMAC_SECRET_EXTRA` if you have one), then `export HMAC_SECRET HMAC_SECRET_EXTRA`. [Check the data](#check-the-data) with `npm run check:data`. Bring back the books into a local folder: `export STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$HOME/alakademia-rehearsal-books"`, then `npm run restore:books -- ~/Downloads/restore/books ~/alakademia-keys/backup-key.txt`.
3. Run `npm run dev`, open `http://localhost:3000`, log in with your own account and open one book. Stop with Ctrl+C.
4. Delete everything, because it is real personal data: `psql -h localhost -U alakademia_owner -d postgres -c 'DROP DATABASE alakademia_restored'`, `rm -rf ~/alakademia-rehearsal-books ~/Downloads/restore`, close the terminal.
5. Write the date and the result here:

| Date | Backup of | Result (restore, data, login, one book) |
| --- | --- | --- |
| | | |

### Check the data

After every restore, after an incident, on the first day of each month, and before a new school year. On the server, in the folder of the site. It only reads, and the site can go on:

```bash
npm run check:data
```

Each line is one thing that must always be true, for example "The questions of an attempt are of its exam". At the end you should see `Everything is right.` A line with `WRONG` names the first rows by their ID, never a person. Then change nothing by hand: do part D of [incident-plan.md](incident-plan.md), and send the lines to the developer. `WRONG` in the first line means that somebody removed a rule of the database, for example during a repair.

### A new backup storage, or a new backup key

The books are copied only once. After a new storage or a new key, copy them again. As the **owner** role, on the database of the site:

```bash
psql -h localhost -U alakademia_owner -d alakademia -c "DELETE FROM backup_notes WHERE name LIKE 'book:%'"
```

The next backup copies all books again. One key file can hold the old and the new private key, one line each, and then opens old and new files.

## Keys and sessions

### End all sessions (server)

Everybody must log in again. The site can go on running. In a running exam the answers stay, but the time goes on.

```bash
npm run end-sessions
npm run end-sessions -- --role=STUDENT
```

One of the two, not both (roles: `STUDENT`, `TEACHER`, `ADMIN`). Keep the first `--`. It shows the name of the database and asks you to type it. You should see `… sessions are ended.`

### If someone has seen `HMAC_SECRET`

`HMAC_SECRET` itself never changes. A second secret is put around it, without typing any ID number. This protects a database that is stolen **later**. It does not protect a copy of the database that the thief already has (see [incident-plan.md](incident-plan.md)).

1. Stop the site. Run a backup: `(set -a; . /etc/alakademia/backup.env; set +a; npm run backup)`
2. `openssl rand -hex 32`, then `nano .env`: add `HMAC_SECRET_EXTRA='…'` with the new secret. If the line exists, add a comma and the new secret **at the end**. Change nothing else.
3. `npm run add-secret`, and type the name of the database. You should see `… accounts use the new secret now. All sessions are ended.`
4. Save `HMAC_SECRET_EXTRA` in the same two safe places as `HMAC_SECRET`. Start the site.

If it fails or the connection breaks, run `npm run add-secret` again: it says whether the change was saved (`The database already uses this secret. Start the site`). From now on the site starts only with exactly this list.

## Login without a password

The phone number and the ID number are the whole login, for every role. Whoever knows both numbers of a person can log in as that person.

- Admins keep their ID number private.
- If someone else uses an account, change the phone number in the account list. This ends the session at once.
- `TRUSTED_IP_HEADER` must be set. Without it, the limit of 200 failures for one address does not work.

### A database that still has passwords

Only for a database from before 2026-12-27. The migration `login_without_password` deletes the passwords and activation codes. In the old version first deactivate the accounts that nobody should use, make a backup and stop the site. Then run `npm ci --include=dev` and `npm run db:deploy` as in "A new version". Backups from before still have the password hashes: delete them when you no longer need them.

## Add another admin

Admins are never created on the website. On the server:

```bash
npm run create-admin
```

It asks for the full name, the phone number and the ID number. The ID number is not shown while you type. Never give an ID number as `--id` on the command line: the history and the list of processes can keep it. Run it in the folder of the running site: with the `HMAC_SECRET` of another database it refuses and saves nothing (`npm run seed:prod` too).

## The proxy

- It **replaces** the header of `TRUSTED_IP_HEADER` with the real address of the visitor. It does not add to it and does not pass on the one of the visitor. A host that only adds to `X-Forwarded-For` needs an own small proxy in front.
- It passes on the public host name, and replaces `X-Forwarded-Host`. The site answers 403 to every form whose `Origin` is not this name. If **nobody** can log in and the log says `A form was refused: its Origin header is not the address of the site`, the proxy passes on a wrong name.
- It answers http only with a redirect (301, 307 or 308) to https and the same host.
- It passes on the headers of the site as they are, and caches no answer.
- It refuses the method `TRACE` and the path `*` (nginx should do both by itself: check it as in step 9). The site answers them with an error 500 before its own limit, so they are not counted, and each one costs work.
- A path with a slash at the end, two slashes or a backslash (`/login/`, `//login`, `/\login`) gets a redirect 308 from Next.js itself, before the code of the site: it has no headers of the site and is not counted by the limit. It always leads to a path inside the site (`tests/integration/built-server.test.ts`), and costs little work. The limit of the proxy for each address covers a flood of them.
- It accepts bodies of 11 MB, collects no answer before it sends it, and ends no answer before 60 minutes.
- It protects the memory of the site: the site keeps up to 11 MB of every unfinished request, and 100 of them used about 700 MB. So the proxy collects the whole request first (nginx: leave `proxy_request_buffering on`), refuses bodies over 11 MB (`client_max_body_size 11m`), and ends a request that sends nothing for 30 seconds (`client_body_timeout 30s`).
- It limits the open requests of one address (`limit_conn`), but **a whole school can share one address**, and 500 students who start an exam together have 500 requests open at the same moment. So **not tested, set it with the host**: 1000 for each address, with bodies of at most 1 MB (`client_max_body_size 1m`). Only the two paths for large files, `/api/books/uploads/` and `/api/subjects/`, get 11 MB, and there 20 open requests for each address are enough. A limit of 20 for everything would refuse most students of a school.
- The site itself listens only on the server (`127.0.0.1`), so nobody can go around the proxy.

Books pass through the site. 100 downloads of a book of 150 MB are 15 GB in each direction: check what the host charges. A book needs about twice its size in the storage, and one upload at most about 2.5 GB.

## A connection pooler

Leave it away when you can: the site keeps at most ten connections. When the host has one, only `DATABASE_URL` goes through it. `OWNER_DATABASE_URL` and `BACKUP_DATABASE_URL` connect directly.

- The site sends its time zone and time limits when it connects. The pooler may ignore them, because `npm run db:deploy` also saves them at the app role. It must not refuse them. PgBouncer needs `ignore_startup_parameters = options`.
- PgBouncer in transaction mode also needs `max_prepared_statements = 200`.
- After the first `npm run db:deploy`, and after each one that changes these settings, restart the pooler: its old connections keep the old settings.
- With another time zone the site stops at the start. A missing time limit is an alarm, and `WRONG` at "Database role" in `npm run check:deployment`.

Tried with PgBouncer 1.26 on one computer, not on a real host.

## What depends on the host

Fill this in after the host is chosen.

| Point | Your answer |
| --- | --- |
| How to **stop** the site | e.g. `sudo systemctl stop alakademia` |
| How to **start** the site | e.g. `sudo systemctl start alakademia` |
| Where the **log** of the site is | e.g. `journalctl -u alakademia` |
| Where the log of PostgreSQL is | |
| How your computer reaches the database (never open it to the internet) | e.g. `ssh -L 5432:127.0.0.1:5432 user@server` (then stop your own PostgreSQL, or use another first number) |
| How to download files from the backup storage | |
| How to block an address | |
| How the clock of the server is corrected | e.g. `timedatectl` says `System clock synchronized: yes` |

An example of a service for a server with systemd (`/etc/systemd/system/alakademia.service`), **not tested**:

```ini
[Unit]
Description=Alakademia
After=network.target postgresql.service

[Service]
User=alakademia
WorkingDirectory=/srv/alakademia
ExecStart=/usr/bin/npm start -- -H 127.0.0.1
Restart=always
LimitCORE=0
OOMPolicy=continue

[Install]
WantedBy=multi-user.target
```

`LimitCORE=0` matters: without it, a crash can write the memory of the site, with its secrets, into a file. Set the same in every other kind of service. `OOMPolicy=continue` matters too: when the server has no memory left, Linux stops the largest program, mostly the one that makes a PDF or checks a book. Without this line systemd then stops the whole site with it, also during an exam. With it, admin only sees "try again". The site listens on port 3000. Start at boot with `sudo systemctl enable alakademia`. Let the host restart the site only by `/api/health`, never by `/api/health/alarms`.
