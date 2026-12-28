# Deployment

How to put the site on a real server, keep it running and bring it back. When something bad happened, start with [incident-plan.md](incident-plan.md).

No host is chosen yet. Everything that depends on the host is in [one place](#what-depends-on-the-host).

**The two computers** in this guide:

- **Server**: where the real site runs. Run the commands as the user of the site (here `alakademia`), in the folder of the site (here `/srv/alakademia`). Only a command that starts with `sudo` is for your own user of the server: see [step 0](#0-prepare-the-server-server).
- **Own computer**: yours. It keeps the private backup key, which must **never** be on the server.

**The order of the first day:** read "What the host must offer" and "The secrets", then do the steps 0 to 10 in their order, then [before the first students log in](#before-the-first-students-log-in). When a command says only a code, look at [the codes](#when-a-command-says-only-a-code).

**Proved and not proved.** On 2026-12-28 the steps 1 to 9, a new version, a restore with its rehearsal, a real loss, ending sessions, a new secret, new database passwords and a database that is off were done once exactly as written here: on one computer (a Mac), in a fresh copy of the code, with an own PostgreSQL 16, folders as storage, and a small test proxy with an own certificate in the place of the real one. The cron line was run as a command, not by cron. **Not proved:** step 0, cron itself, a real S3 storage, a real host (the service file, nginx, a real certificate, the firewall, a restart of the server), and a connection pooler together with a real host.

## What the host must offer

| Point | Why |
| --- | --- |
| A server or container that keeps running (no functions, so not Vercel), Node.js 24.15 or newer (24 or 26, not 25), 2 GB of free memory or more **beside** the site and PostgreSQL, native programs allowed | Limits and timers need one lasting process. Splitting books needs memory. The PDF of the answers is made by a native program that may use up to 2 GB |
| Exactly **one** server | The limits are counted in its memory |
| A clock that is corrected all the time in small steps (`chrony` or `systemd-timesyncd`). Never set it by hand during an exam | The end of an exam is a time of the server. When its clock jumps forward by 10 minutes, every student loses 10 minutes |
| Answers of up to 60 minutes, bodies of 11 MB, no buffering of answers | Books and Word files |
| PostgreSQL 16 or newer, three roles, not open to the internet, `log_error_verbosity = terse` | [Database](#2-the-database-and-its-three-roles) |
| PostgreSQL built with ICU, and a database with the encoding UTF8. Check: `SELECT count(*) FROM pg_collation WHERE collname = 'ar-x-icu'` gives 1, and `SHOW server_encoding` gives `UTF8` ([step 2](#2-the-database-and-its-three-roles) does it). No extension is needed | Names in Arabic order, and the search in every spelling. The migrations fail without them |
| Encrypted connection with a checked certificate, when the database is on another computer | |
| A direct connection for migrations and backups. A pooler is allowed for the site | [A connection pooler](#a-connection-pooler) |
| A proxy with a certificate for https, that replaces one IP header, redirects http to https, passes on the host name | [Proxy](#the-proxy) |
| A domain name of its own, and a firewall that lets in only SSH, http and https | [Step 0](#0-prepare-the-server-server) |
| The server may reach the internet: for `npm ci`, the storages and the updates of the system | |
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

### 0. Prepare the server (server)

For a server that you set up yourself. The commands are for Debian or Ubuntu, and **not tested on a real server**. A host that does a part of this for you: look at each point in its panel.

1. **Two users.** Your own user logs in with an SSH key and may use `sudo`. The site gets a user of its own, without `sudo` and without a password:

   ```bash
   sudo adduser --disabled-password --gecos '' alakademia
   ```

   In this guide, a command with `sudo` is for your own user. Every other command on the server is for the user of the site: become it with `sudo -iu alakademia`, and go back with `exit`.

2. **SSH.** Only keys, no passwords, no login as root: the lines `PasswordAuthentication no` and `PermitRootLogin no` in `/etc/ssh/sshd_config`, then `sudo systemctl reload ssh`. Try a second login **before** you close the first one.

3. **Firewall.** From outside only SSH (22), http (80) and https (443). Never PostgreSQL (5432), and never the site itself (3000):

   ```bash
   sudo ufw allow OpenSSH
   sudo ufw allow 80,443/tcp
   sudo ufw enable
   ```

   Many hosts have one more firewall in their panel: open the same three ports there. Check from your own computer, after step 7: `curl -m 5 http://your-address:3000/` must fail.

4. **Programs.** Node.js 24.15 or newer (24 or 26, not 25) with npm, PostgreSQL 16 or newer with `psql` and `pg_dump`, `git`, a proxy (the examples here are for nginx), and `curl`, `openssl`, `perl` and `nano`. Check:

   ```bash
   node -v; npm -v; psql --version; pg_dump --version; git --version; nginx -v
   ```

   The Node.js of the system is often too old. Then install version 24 as nodejs.org says for your system.

5. **Clock.** `timedatectl` must say `System clock synchronized: yes`. The time zone of the server can stay as it is: the site always works with the clock of Hebron, whatever the server has.

6. **Updates of the system by themselves**, but only security updates and without a restart of the server (Debian and Ubuntu: the package `unattended-upgrades`). See [Updates of the server](#updates-of-the-server).

7. **The folder of the site**, and with `local` storage a folder for the books outside it:

   ```bash
   sudo mkdir -p /srv/alakademia /var/lib/alakademia/books
   sudo chown -R alakademia: /srv/alakademia /var/lib/alakademia
   sudo chmod 700 /var/lib/alakademia
   ```

8. **The code.** The repository is private, so the server needs a key that can only read it. As the user of the site:

   ```bash
   mkdir -p -m 700 ~/.ssh
   ssh-keygen -t ed25519 -N '' -f ~/.ssh/id_ed25519
   cat ~/.ssh/id_ed25519.pub
   ```

   The last command shows one line that starts with `ssh-ed25519`.

   Add this line to the repository at GitHub as a **deploy key** without write access (Settings, Deploy keys). Never copy your own key to the server. Then, with the SSH address that GitHub shows under "Code":

   ```bash
   git clone git@github.com:OWNER/REPOSITORY.git /srv/alakademia
   ```

   You should see `Cloning into '/srv/alakademia'...`, and at the end no error. The first time it asks whether you trust github.com: compare the fingerprint with the one that GitHub publishes, then type `yes`.

9. **The domain name** points to the address of the server (an `A` record at the seller of the name). Check on your own computer: `ping your-address` shows the address of the server.

### 1. Create the secrets (own computer)

In a terminal, in any folder:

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

The last command shows the public key (`age1…`) for `BACKUP_PUBLIC_KEY`. `age` must be version 1.3 or newer. Without the `age` program, run this **in the project folder** on your own computer (after `npm ci`) instead. It also writes the file into `~/alakademia-keys`, and shows nothing:

```bash
(umask 077; mkdir -p ~/alakademia-keys; node --input-type=module -e "import { generateIdentity, identityToRecipient } from 'age-encryption'; const key = await generateIdentity(); console.log('# public key: ' + await identityToRecipient(key) + '\n' + key)" > ~/alakademia-keys/backup-key.txt)
```

The public key is then in the first line of `~/alakademia-keys/backup-key.txt`, after `# public key: `. It is **one line of about 2,000 characters**: copy all of it, from `age1` to the end of the line. The file is never in the project folder: one `git add` would send it to GitHub. Save a copy of the whole file in two safe places. It never goes to the server.

### 2. The database and its three roles

On the server, connect as the database admin that the host gave you (not as a role of the site). It asks for the password of this admin:

```bash
psql -h localhost -U postgres -d postgres
```

A PostgreSQL that you installed yourself has no password for its admin. Then connect as your own user with `sudo -u postgres psql`.

You should see `postgres=#`. Type these lines one by one. The first two must answer `1` and `UTF8`: with another answer this PostgreSQL cannot hold the site (see [What the host must offer](#what-the-host-must-offer)), so stop here. Each `\password` asks twice for the password that you created, and shows nothing:

```text
SELECT count(*) FROM pg_collation WHERE collname = 'ar-x-icu';
SHOW server_encoding;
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

You should see `CREATE ROLE` three times, `ALTER SYSTEM` twice, and `t`. A PostgreSQL on the server of the site must not listen to the internet: `SHOW listen_addresses;` should say `localhost`. A server with 4 GB of memory or more: also type `ALTER SYSTEM SET shared_buffers = '1GB';` before `\q`, and then start PostgreSQL again (`sudo systemctl restart postgresql`). If `ALTER SYSTEM` is refused, set `log_error_verbosity` to `terse` and `log_parameter_max_length` to `0` in the panel of the host. Both keep the values of the statements (phone numbers and more) out of the log of the database. Never switch on `auto_explain` there: it writes the plan of each statement with its values into the log, also with these two settings. `npm run check:deployment` finds it. None of the three roles is a superuser.

Then create the database **as the owner role** (it asks for its password):

```bash
psql -h localhost -U alakademia_owner -d postgres -c 'CREATE DATABASE alakademia'
```

You should see `CREATE DATABASE`. `password authentication failed` means: a typing mistake at `\password`. Set it again as the database admin. The host has already made a database? It must belong to the owner role, and nothing in it to the app or the backup role, else step 5 refuses it. As the database admin: `ALTER DATABASE alakademia OWNER TO alakademia_owner;`

The three addresses are:

```text
postgresql://alakademia_owner:PASSWORD@localhost:5432/alakademia
postgresql://alakademia_app:PASSWORD@localhost:5432/alakademia
postgresql://alakademia_backup:PASSWORD@localhost:5432/alakademia
```

`5432` is the usual port of PostgreSQL. For a database on **another computer**, write its name in the place of `localhost`, and add `?sslmode=verify-full` to all three (and `&sslrootcert=/path/to/ca.pem` when the host gives such a file). Nothing else may stand after the `?` in the owner and backup address. Migrations and backups connect directly, not through a pooler.

### 3. The storage

Books: choose `STORAGE_DRIVER=s3` or `local`. Backups: `BACKUP_DRIVER=s3` or `local`, **never the same storage as the books**, and at another place than the server.

For S3 storage of the books:

- A private bucket: no public access, no CORS rule.
- The key of the site may use only this bucket.
- A lifecycle rule removes unfinished uploads after 2 days.

For a folder of the server (`local`, one single server only): a full path outside the folder of the app (a deployment replaces that folder), never inside `public/` or `.next/`. Step 0 made `/var/lib/alakademia/books` for it. Books in a folder are lost with the disk of the server, until the backup has copied them: one more reason for a backup storage at another place.

For the storage of the backups:

- The key of the server may **only add** files: no read, no delete.
- Turn on **versioning or object lock**, because a key that can add can also overwrite. With versioning, add a rule that removes old versions too.
- Rules by folder: delete `hourly/` after 3 days, `daily/` after 35, `monthly/` after 400, unfinished uploads after 2 days. **Never delete `books/`.**

### 4. The files with the settings (server)

The folder of the site has the code (step 0). As the user of the site, create `/srv/alakademia/.env`, readable only for this user:

```bash
cd /srv/alakademia
(umask 077; touch .env)
nano .env
```

In `nano`: paste with the right mouse button or Ctrl+Shift+V, save with Ctrl+O and Enter, leave with Ctrl+X. Afterwards `ls -l .env` must start with `-rw-------`.

Its lines (the names and their meaning are in `.env.example`). Put each value in single quotes, and never copy the `.env` of your own computer. Without `STORAGE_DRIVER` nothing starts: not the site, and also not `npm run create-admin`. It says `STORAGE_DRIVER is missing`.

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

With `local` storage write `STORAGE_DRIVER='local'` and `STORAGE_LOCAL_DIR='/var/lib/alakademia/books'` in place of the `S3_` lines. `TRUSTED_IP_HEADER` is the header that your proxy sets: with the nginx example of [The proxy](#the-proxy) it is `x-real-ip`. `NEXT_DEPLOYMENT_ID` stays empty here: step 7 fills it in. `PRACTICE_EXAMS_PER_DAY`, `LIMIT_SESSION_PER_MINUTE` and `LIMIT_VISITORS_PER_MINUTE` can stay away.

**Never write `OWNER_DATABASE_URL` into this file.** The running site must not know the owner. Then create the file of the backup. As your own user:

```bash
sudo mkdir -p /etc/alakademia
sudo install -m 600 -o alakademia /dev/null /etc/alakademia/backup.env
```

And as the user of the site:

```bash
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

The `STORAGE_` and `S3_` lines are the same as in `.env`, also with `local` storage. `BACKUP_PUBLIC_KEY` is the long line of step 1. With a local backup storage write `BACKUP_DRIVER='local'` and `BACKUP_LOCAL_DIR='/another/disk'` in place of the `BACKUP_S3_` lines. This file has no `HMAC_SECRET` and no `DATABASE_URL`.

### 5. Install, check the storage, prepare the database (server)

```bash
cd /srv/alakademia
npm ci --include=dev
npm run check:storage
```

`--include=dev` is needed: the build and the migration tool use these packages, and with `NODE_ENV=production` npm leaves them out. The installation also makes the database client (`postinstall`), so never use `--ignore-scripts`. It takes some minutes. You should see `added … packages`; lines with `npm warn` are normal. Then you should see `The storage works (…)`. When it fails, it names the step and a short code. Run it as the same user as the site, also after every change of the storage settings.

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

You should see the steps 1 to 6, under step 2 the names of all migrations, and `The database is ready.` When it says `Failed in step "…"`, it names the reason, sometimes only as [a code](#when-a-command-says-only-a-code). It also refuses roles that can do too much: an app role that owns the database, its schema or a table, and a backup role that can do more than read. Correct the role as the database admin. The command can run again. If a migration failed, read the log of PostgreSQL, and ask the developer.

### 6. The first admin (server)

Run this once, before anyone else has an admin account.

```bash
npm run create-admin
```

1. It shows the name of the database, and `This creates the FIRST admin: the site has no admin yet.` When it says `ANOTHER admin`, this database already has one: stop with Ctrl+C, and look at `DATABASE_URL`.
2. Type the name of the database, as it is shown.
3. Type your full name in Arabic, your phone number (like `0599123456`) and your ID number (9 digits). They are your own real numbers: you log in with them. The ID number is not shown while you type.

You should see `Admin account created. The admin can now log in with the phone number and ID number.`

No number is written into a file or shown in the answer. A number in a wrong form is refused, and nothing is saved: run the command again. Never write an ID number into `.env`, and never run `npm run seed:dev` on the server: its accounts can be read in the code.

### 7. Build and start (server)

Check once that `HMAC_SECRET` in `.env` is exactly your saved one. Then:

```bash
npx next telemetry disable
perl -pi -e "s/^NEXT_DEPLOYMENT_ID=.*/NEXT_DEPLOYMENT_ID='$(git rev-parse --short HEAD)'/" .env
npm run build
```

The first line is needed once: without it Next.js sends figures about its use, without names, to its maker at each build. You should see `You have opted-out`. The second line writes the name of this version into `.env` and shows nothing. The build takes some minutes and ends with a long list of the pages (`Route (app)` …), without the word `error`.

Then, in this order:

1. **The service.** Create it as in [What depends on the host](#what-depends-on-the-host), and start the site. With the systemd example: `sudo systemctl enable --now alakademia`. `systemctl status alakademia` should say `active (running)`, and the log (`sudo journalctl -u alakademia -n 30`) `✓ Ready` and `The check value of HMAC_SECRET is saved now`, and no line with `Configuration error`. A line `Invalid environment variables:` names what is wrong in `.env`.
2. **The proxy and its certificate.** Set it up as in [The proxy](#the-proxy). Before that nobody can reach the site, and this is right.
3. **The first login.** Open `https://your-address/login` and log in with the two numbers of step 6. The browser must show the lock of https, without a warning. The main page of admin shows a red line "يوجد تنبيه في حالة الموقع". This is right: there is no backup yet. It goes away within a minute after the first backup (step 8). If it stays, open "حالة الموقع": it says what else is wrong.

**Never test the site at `127.0.0.1:3000` directly**, except `curl http://127.0.0.1:3000/api/health` (it answers `ok`). Every other request that does not come through the proxy has no address of a visitor: the log says `Configuration error: the trusted IP header is missing`, and the alarm "إعدادات الخادم" stays for one hour.

### 8. Backups every hour (server)

First by hand:

```bash
(set -a; . /etc/alakademia/backup.env; set +a; cd /srv/alakademia && npm run backup)
```

You should see the steps 1 to 4 and `The backup is complete.` `pg_dump` must be on the server, in the version of the database or newer. The storage now has two files in each of `hourly/`, `daily/` and `monthly/`, and later one file in `books/` for each book.

Then the scheduler of the host. With cron: `crontab -e` **as the user of the site**, and these two lines at the end. The command was tried as written, but **not started by cron itself**. The `PATH` must contain `node` and `pg_dump` (`which node pg_dump` shows their folders):

```text
PATH=/usr/local/bin:/usr/bin:/bin
17 * * * * cd /srv/alakademia && (date; node --env-file=/etc/alakademia/backup.env --import ./scripts/register-ts.mjs scripts/backup.ts) >> "$HOME/backup.log" 2>&1
```

It runs at minute 17 of every hour. After one hour, look at the log (`tail -20 ~/backup.log`: a date, the four steps, `The backup is complete.`) and at the storage: a new file in `hourly/`. The log grows by about 3 MB in a year. A scheduler that does not work shows as the alarm "النسخ الاحتياطي" after 3 hours. A host without a scheduler: any computer that can reach the database can run the backup, but it must never hold the private key.

### 9. Check the whole deployment (server)

```bash
(set -a; . /etc/alakademia/backup.env; set +a; cd /srv/alakademia && npm run check:deployment -- https://your-address)
```

You should see 16 lines that start with `ok`, and `Everything is good.` A line with `WRONG` says what to do. The command makes one failed login on purpose. It needs the real certificate: `could not be checked: … CERT …` means that the certificate of the proxy is not valid for this name.

"Address of the visitor" shows the start of the address that the site saw. On the server itself this is the address of the server, and "private address" can be right there. To be sure, type one wrong login on your phone with mobile data, and read question 6 of [incident-plan.md](incident-plan.md): the address there must be the one of your phone (a page such as "what is my IP" shows it), not the one of the server or of the proxy.

"Migrations" is `WRONG` when the database and the code do not fit: `npm run db:deploy` was forgotten after a new version, or an old copy of the code was started.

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

The admins see the reason on the page "حالة الموقع" (`/admin/site-status`), and the log has `Alarm started: …`. Try the watch service once: stop the site for some minutes, and wait for its message.

### Before the first students log in

- [ ] `npm run check:deployment` says `Everything is good.`, and "حالة الموقع" shows no alarm.
- [ ] `HMAC_SECRET` and the private backup key are in two safe places each, and none of them is on the server or beside a backup.
- [ ] `.env` has no line that starts with `ADMIN_`, and `OWNER_DATABASE_URL` is in no file.
- [ ] `~/backup.log` has a backup for each of the last hours, and the storage has the files.
- [ ] The first [rehearsal of a restore](#rehearsal-before-going-live-and-every-3-months) worked, with a real backup.
- [ ] Restart the server once (`sudo reboot`): after two minutes the site answers again by itself, and `timedatectl` still says `System clock synchronized: yes`.
- [ ] The watch service sent its message when the site was stopped.
- [ ] From your own computer, `curl -m 5 http://your-address:3000/` fails, and the two `curl` lines of step 9 give 400 to 499.
- [ ] The table [What depends on the host](#what-depends-on-the-host) is filled in.
- [ ] [The speed of an exam](#the-speed-of-an-exam) and [of the grades](#the-speed-of-the-grades) are measured, at the latest **before the first real exam**.
- [ ] The site has a domain name of its own. With a name under a shared domain, the login cookie needs another name first: [security-plan.md](security-plan.md), "Before hosting".
- [ ] The other admins know: their ID number is their login, and the site never sends a message.

### What to look at later

| When | What |
| --- | --- |
| Every day, by the watch service | The two addresses of step 10 |
| Every week | "حالة الموقع"; `tail -20 ~/backup.log`; the free disk: `df -h` (under 20% free: see "The disk is full" in [incident-plan.md](incident-plan.md)) |
| Every month | [Updates of packages](#updates-of-packages) and [of the server](#updates-of-the-server); a look into the backup storage: `daily/` has a file of yesterday |
| Every 3 months | The [rehearsal of a restore](#rehearsal-before-going-live-and-every-3-months) |
| Each March and October | [The clock in Hebron](#the-clock-in-hebron) |
| Every year | The end of the domain name and of the certificate, if it does not renew itself; the keys of the storages and of the repository, if they have an end |

## A new version

Not during an exam. All on the server (Linux), in the folder of the site. The site is off for about 5 to 10 minutes: choose a quiet hour, and tell the teachers before.

```bash
npm run check:exams
git rev-parse --short HEAD
```

The second line shows the old version: write it down, for the way back.

`Do not stop the site now.` and lines with `WAIT`: wait. Lines with `NOTE` are only a warning (an open exam can be started at any moment).

```bash
(set -a; . /etc/alakademia/backup.env; set +a; npm run backup)
```

You should see `The backup is complete.` Stop the site (service of the host). Then:

```bash
git pull
npm ci --include=dev
perl -pi -e "s/^NEXT_DEPLOYMENT_ID=.*/NEXT_DEPLOYMENT_ID='$(git rev-parse --short HEAD)'/" .env
npm run build
read -rs OWNER_DATABASE_URL
```

`git pull` lists the changed files (`Already up to date.` means: there is no new version, start the site again). Paste the owner address (as in step 5), then:

```bash
export OWNER_DATABASE_URL
(set -a; . /etc/alakademia/backup.env; set +a; npm run db:deploy)
unset OWNER_DATABASE_URL
```

You should see `The database is ready.`, and under step 2 the new migrations or `nothing new`. Start the site, look into its log (`✓ Ready`, no `Configuration error`), run `npm run check:deployment` as in step 9, and log in once.

Keep `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` always the same, so a form that is open during the update still works. `NEXT_DEPLOYMENT_ID` changes with each version, so an open page loads the new version with the next click.

**The way back.** If the build fails: `git checkout OLD` with the old version that you wrote down, then `npm ci --include=dev`, the `perl` line and `npm run build` again, and start the site. Before `db:deploy` nothing in the database has changed. Before the next `git pull`, return to the branch with `git switch -`. After `db:deploy` has applied a new migration, the old code no longer fits the database (the alarm "إعدادات الخادم", and `WRONG` at "Migrations"): do not go back alone, ask the developer.

### Updates of packages

A critical security fix of Next.js: at once. Everything else: once a month, on your own computer, never on the server.

1. Look: `npm audit` shows known security problems, `npm outdated` shows newer versions. Take a newer version when it fixes a security problem or a fault that the site has, and read its release notes first. A new first number (for example Prisma 8) is a project of its own, not a monthly update.
2. Install one package at a time with its exact version, for example `npm install --save-exact next@16.5.4`. Packages that belong together go in one command with the same version: `prisma`, `@prisma/client` and `@prisma/adapter-pg`, or `react` and `react-dom`.
3. Write the new version into `tests/unit/config/project-files.test.ts`, if the package is there.
4. After an update of Prisma: take `overrides` out of `package.json`, run `npm install` and `npm audit`. No problem: leave it out. A problem: put it back, with versions that have the fix.
5. Check: `npm audit`, `npm audit signatures`, `npm run check` and `npm run test:e2e`.
6. Commit `package.json` and `package-lock.json` together, one commit for each package. Then follow "A new version".

`npm ci` installs exactly what `package-lock.json` says. It needs the internet for `registry.npmjs.org`, and for `binaries.prisma.sh`: from there Prisma loads the program that `npm run db:deploy` uses.

### Updates of the server

Never during an exam, and after each of them `npm run check:deployment`. Not tested on a real server.

- **The system.** Security updates install themselves (step 0). Once a month, at a quiet hour: `sudo apt update && sudo apt upgrade`. When the file `/var/run/reboot-required` exists afterwards, restart the server with `sudo reboot`. The site and PostgreSQL must come back by themselves: this is `sudo systemctl enable alakademia`, and the same for PostgreSQL and the proxy.
- **PostgreSQL.** An update inside one main version (16.4 to 16.5) comes with the system and restarts PostgreSQL for some seconds: the site waits and goes on by itself. A new main version (16 to 17) is a project of its own: with a backup, a rehearsal on your own computer, and the developer. `pg_dump` on the server and `pg_restore` on your computer must be in the version of the database or newer.
- **Node.js.** Stay in one main version (24), and take its updates with the system or as nodejs.org says. Afterwards start the site again. If "PDF of the answers" is then `WRONG`: stop the site, `npm ci --include=dev`, `npm run build`, start. A new main version only after `npm run check` passed with it on your own computer.
- **The proxy and its certificate.** With the system. The certificate must renew itself; this shows its last day: `curl -vI https://your-address 2>&1 | grep -i 'expire date'`.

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

### The weight of the pages

**After a larger change of the pages, and when students say that the site is slow on their phones.** The command opens every page of the three roles in a browser as wide as a phone, with a processor that is four times slower and a connection of 1.6 Mbps, once with an empty cache and once again. It takes about 15 minutes and needs the built site (`npm run build`) and the browser of the tests (`npx playwright install chromium`). The steps are those above, with this command in step 3:

```bash
export MEASURE_DATABASE_URL
npm run measure:pages
```

It prints one table, the heaviest page first. `npm run measure:pages -- --only=login,student/` measures only some pages, `--network=3g` uses 0.4 Mbps, and `--json=file` also saves the numbers to compare two runs.

| You see | What it means |
| --- | --- |
| `all` near 350 kB, `again` under 25 kB | Normal: the first visit loads the code and the fonts once, later visits only the page itself |
| `JS` over 215 kB on a page without a book | Something large is loaded on a page that does not need it. Ask the developer: `tests/integration/built-page-weight.test.ts` then fails too |
| `usable` much longer than on the day of the last measurement, with the same kB | The computer was busy (`NOTE: the computer was busy`). The kB are right, measure the times again later |
| `shift` over 0.1 | The page jumps while it loads. Ask the developer |
| `Not measured, because the page was not ready` | The page did not open in 90 seconds, or it has no title. Open it by hand |

It measures a browser on this computer, not a real phone: a real phone, its browser and the mobile network stay the test of the owner ([phone-test.md](phone-test.md)).

### Many students in one place

In a school or on the Wi-Fi of the academy, all students have one address. Measured with 500 students, one address and the normal limits, on a developer's computer: all could log in within 45 seconds, start, save and submit. The site counts a student who is logged in alone, not with the address. Two things can still stop them:

- **Wrong logins.** After 200 wrong logins from one address within 15 minutes, nobody there can log in for 15 minutes. With 225 wrong tries, 56 of 500 students stayed outside. Who is logged in already is not affected. So **let the students log in the day before**, with "تذكرني" (the login then lasts 30 days, otherwise 24 hours), and correct wrong numbers then.
- **The proxy.** Its limit of open requests for one address must be much higher than the number of students: see [The proxy](#the-proxy).

Leave `LIMIT_VISITORS_PER_MINUTE` away for up to about 900 students who log in within one minute (3 requests for each, 3,000 allowed). For more, let them log in earlier, or set 4 for each student.

## Backup and restore

`npm run backup` saves the whole database, encrypted with the public key, into `hourly/` (and the first one of a day or month also into `daily/` and `monthly/`), each with a `.json` file of row counts. It copies each new book file once into `books/`. The times in the file names are UTC.

### Own computer: what you need once

- A copy of the project **without a `.env` file**, so that no development setting is used by mistake: `git clone <repository> ~/alakademia-tools`, then `cd ~/alakademia-tools && npm ci`. Before each later use: `git pull && npm ci` there, so it has the version of the server.
- PostgreSQL 16 or newer with ICU (the one of [the README](../README.md) is right), and `pg_restore` and `psql` in the version of the server or newer.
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
2. On the server: stop the site, change the database name at the end of `DATABASE_URL` (`.env`) and of `BACKUP_DATABASE_URL` (`backup.env`). [Check the data](#check-the-data), then start the site.
3. Only if the **books** are lost too, follow the next part first.
4. Log in with your own phone number and ID number, and open one book. Everybody must log in again.
5. Run `npm run check:deployment` (step 9) and a backup (step 8). The next backup copies all books again.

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

`DATABASE_URL` is still set from the restore (the app role, the restored database). The first line names the database and the kind of storage: with a wrong one, stop with Ctrl+C. Each book should end with `restored` or `was complete`. It also makes the pages for the reader again. `NOT RESTORED` names the file ID. The command can run again. With a `local` storage: use `export STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$HOME/books-restored"`. The command makes a folder `books` in it. Copy this folder `books` into the folder that `STORAGE_LOCAL_DIR` names on the server (there it is then `/var/lib/alakademia/books/books`), and give it to the user of the site: `sudo chown -R alakademia: /var/lib/alakademia`.

### Rehearsal: before going live, and every 3 months

Do it on your own computer with its own PostgreSQL, with a **real** backup. Once, create the three roles there as in "The database and its three roles" (`psql -d postgres`, other passwords are fine).

1. Do steps 1 to 5 with the database name `alakademia_restored`.
2. Give the secret of the real site: `read -rs HMAC_SECRET` (and `read -rs HMAC_SECRET_EXTRA` if you have one), then `export HMAC_SECRET HMAC_SECRET_EXTRA`. [Check the data](#check-the-data) with `npm run check:data`. Bring back the books into a local folder: `export STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$HOME/alakademia-rehearsal-books"`, then `npm run restore:books -- ~/Downloads/restore/books ~/alakademia-keys/backup-key.txt`.
3. Run `npm run dev -- -H 127.0.0.1`, open `http://localhost:3000`, log in with your own account and open one book. Stop with Ctrl+C. With `-H 127.0.0.1` nobody else in your Wi-Fi can reach this copy of the real data.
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

In the site: **الحسابات**, **إنشاء حساب**, the role **مدير**. The site asks once more, because an admin can see and change everything.

When no admin can log in, on the server:

```bash
npm run create-admin
```

It says `This creates ANOTHER admin`, and asks for the name of the database, the full name, the phone number and the ID number. The ID number is not shown while you type. Never give an ID number as `--id` on the command line: the history and the list of processes can keep it. Run it in the folder of the running site: with the `HMAC_SECRET` of another database it refuses and saves nothing.

## When a command says only a code

The commands never show the message of the database or of the storage, because it can hold an address or a value. They show a code:

| Code | It mostly means | What to do |
| --- | --- | --- |
| `28P01` | A wrong password, or a wrong name of the role | Compare the address with your password manager. No space and no line end inside the quotes |
| `3D000` | The database name at the end of the address does not exist | Correct the name, or create the database (step 2) |
| `ECONNREFUSED` | PostgreSQL does not run, or the port is wrong | `sudo systemctl status postgresql` |
| `DatabaseNotReachable` | The name of the computer in the address is wrong, or nothing listens there | Correct the address |
| `NoAnswerInTime` | No answer within 10 seconds | A firewall is between, or the address is of another computer |
| `42501` | The role may not do this | `npm run db:deploy` sets the rights again. In `npm run db:deploy` itself: the database does not belong to the owner role (step 2) |
| `42P01` | A table is missing | `npm run db:deploy` |
| `P2028`, `57014` | The database was too slow, and the site gave up | Try again when nothing else runs |
| `53300` | Too many connections | Is a second copy of the site running? |
| It starts with `PUT_`, `GET_`, `HEAD_` or `DELETE_` | The storage. With `ECONNREFUSED` or `NETWORK`: its address does not answer. With `403`: the key is wrong, or may not use this bucket. With `404`: the name of the bucket is wrong | Correct the `S3_` or `BACKUP_S3_` lines |
| A code with `CERT` | A certificate is not valid: of the proxy, the storage or the database | Look at its name and its last day |

The site itself says why it does not start, in its log: `Invalid environment variables:` with the names of the wrong lines of `.env`, or `The site stops, because …`.

## The proxy

The proxy is the only door to the site. It holds the certificate, and the site believes what it says about the visitor: the header of `TRUSTED_IP_HEADER` and `X-Forwarded-Host` are believed from everybody who can reach port 3000. So the site listens only on `127.0.0.1`, the firewall keeps port 3000 closed, and only the proxy on the same server talks to the site. If the host has one more proxy or a load balancer in front, your proxy sees only the address of that one: ask the host which header has the real address, and believe it only from the addresses of the host (nginx: `set_real_ip_from` and `real_ip_header`).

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

An example for nginx (`/etc/nginx/sites-available/alakademia`, with a link to it in `sites-enabled/`), **not tested**. It does what the points above say. Write your domain name in the place of `your-address`, and the two files of your certificate:

```nginx
limit_conn_zone $binary_remote_addr zone=peraddress:10m;

server {
    listen 80;
    listen [::]:80;
    server_name your-address;
    return 308 https://$host$request_uri;
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name your-address;
    ssl_certificate     /path/to/fullchain.pem;
    ssl_certificate_key /path/to/privkey.pem;

    proxy_http_version 1.1;
    proxy_set_header Host              $host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $remote_addr;
    proxy_set_header X-Forwarded-Host  $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_buffering off;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
    client_body_timeout 30s;

    location / {
        client_max_body_size 1m;
        limit_conn peraddress 1000;
        proxy_pass http://127.0.0.1:3000;
    }

    location ~ ^/api/(books/uploads|subjects)/ {
        client_max_body_size 11m;
        limit_conn peraddress 20;
        proxy_pass http://127.0.0.1:3000;
    }
}
```

`sudo nginx -t` must say `syntax is ok` and `test is successful`. Then `sudo systemctl reload nginx`, and `npm run check:deployment` (step 9) tells whether the headers, the redirect and the address of the visitor are right.

**The certificate.** nginx does not start while one of the two files is missing, so get the certificate first. A free one comes by the ACME protocol, for example with the program `certbot`, which also renews it; some hosts do it in their panel. It can only be tried when the domain name points to the server.

Books pass through the site. 100 downloads of a book of 150 MB are 15 GB in each direction: check what the host charges. A book needs about twice its size in the storage, and one upload at most about 2.5 GB.

## A connection pooler

Leave it away when you can: the site keeps at most ten connections. When the host has one, only `DATABASE_URL` goes through it. `OWNER_DATABASE_URL` and `BACKUP_DATABASE_URL` connect directly.

- The site sends its time zone and time limits when it connects. The pooler may ignore them, because `npm run db:deploy` also saves them at the app role. It must not refuse them. PgBouncer needs `ignore_startup_parameters = options`.
- PgBouncer in transaction mode also needs `max_prepared_statements = 200`.
- After the first `npm run db:deploy`, and after each one that changes these settings, restart the pooler: its old connections keep the old settings.
- With another time zone the site stops at the start. A missing time limit is an alarm, and `WRONG` at "Database role" in `npm run check:deployment`.

Tried with PgBouncer 1.26 on one computer, not on a real host.

## The logs

For a server with systemd, Debian or Ubuntu. Not tested on a real server.

| Log | Where | Who cleans it |
| --- | --- | --- |
| The site | `sudo journalctl -u alakademia --since today` (`-f` shows new lines as they come) | The system: it keeps at most a tenth of the disk, and not more than 4 GB. Less: `SystemMaxUse=1G` in `/etc/systemd/journald.conf` |
| PostgreSQL | `/var/log/postgresql/` | `logrotate`, set up by the package |
| The proxy (nginx) | `/var/log/nginx/access.log` and `error.log` | `logrotate`, set up by the package: 14 days |
| The backups | `~/backup.log` of the user of the site | Nobody. About 3 MB in a year |
| Logins to the server | `sudo journalctl -u ssh` | The system |

The log of the site has no phone number, no ID number and no name. The log of the proxy has the address of every visitor with every path: it is personal data, so do not keep it longer and do not copy it elsewhere.

What to search in the log of the site: `Configuration error` (a setting, the role or a migration), `Alarm started` and `Alarm ended`, `The site stops`, `Login failed:` with a code (the database did not answer).

## What depends on the host

Fill this in after the host is chosen.

| Point | Your answer |
| --- | --- |
| How to **stop** the site | e.g. `sudo systemctl stop alakademia` |
| How to **start** the site | e.g. `sudo systemctl start alakademia` |
| Where the **log** of the site is | e.g. `journalctl -u alakademia` |
| Where the log of PostgreSQL is | e.g. `/var/log/postgresql/` |
| How to restart PostgreSQL | e.g. `sudo systemctl restart postgresql` |
| Where the log of the proxy is | e.g. `/var/log/nginx/` |
| How the certificate is renewed, and its last day | |
| How you get into the server when SSH does not work (the console of the host) | |
| How your computer reaches the database (never open it to the internet) | e.g. `ssh -L 5432:127.0.0.1:5432 user@server` (then stop your own PostgreSQL, or use another first number) |
| How to download files from the backup storage | |
| How to block an address | |
| How the clock of the server is corrected | e.g. `timedatectl` says `System clock synchronized: yes` |

An example of a service for a server with systemd, **not tested**. As your own user: `sudo nano /etc/systemd/system/alakademia.service`, with these lines (`which npm` shows the path for `ExecStart`):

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

`LimitCORE=0` matters: without it, a crash can write the memory of the site, with its secrets, into a file. Set the same in every other kind of service. `OOMPolicy=continue` matters too: when the server has no memory left, Linux stops the largest program, mostly the one that makes a PDF or checks a book. Without this line systemd then stops the whole site with it, also during an exam. With it, admin only sees "try again". The site listens on port 3000, and `-H 127.0.0.1` lets only this server reach it. After a change of the file: `sudo systemctl daemon-reload`. Start now and at every start of the server: `sudo systemctl enable --now alakademia`. `systemctl status alakademia` should say `active (running)`. When it says `failed` or `activating (auto-restart)`, the site stopped by itself: its log says why. Let the host restart the site only by `/api/health`, never by `/api/health/alarms`.
