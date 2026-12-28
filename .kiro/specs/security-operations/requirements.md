# Requirements Document

**Status:** written 2026-12-27, approved by the project manager 2026-12-27. Open points: see "Decisions" at the end.

## Introduction

This specification covers what the site needs to run safely on the internet: one limit for all requests, the cleanup of login records, a database role with few rights, the check of the proxy, alarms, backups with a tested restore, the keys, a plan for an incident, and what the hosting must offer.

It is the last spec. It needs no paid service and no chosen host. Which host is used is a later question for the project owner.

**References:** "FA", "AS", "BL", "QE" and "ET" are `foundation-auth`, `academic-structure`, `books-library`, `question-bank-exams` and `exam-taking`, each with the criterion number. A number without letters is in this document.

**Not in this spec**

- Any change of the login. It stays phone number + ID number for every role, without another step. The login limits of FA 11 stay as they are.
- Any record, list or message about another login during an exam.
- Messages that the site sends itself (WhatsApp, Telegram, SMS, email).
- The choice of the host, the address of the site, and the first deployment.
- The user guides.

**What the system cannot prevent:** a flood that fills the internet line or the processor of the server must be stopped by the host in front of the site. While somebody floods the site from the network of a school, students of the same network who are not logged in yet may have to wait until the flood ends. Students who are logged in are not affected by the limit.

## Glossary

| Term | Definition |
|------|------------|
| Request | Everything the browser asks the server for: a page, a page loaded in advance, a Server Action, an API route |
| Page loaded in advance | A page that Next.js loads because its link is visible, before the user clicks |
| Session token | The secret value in the session cookie. The site can recognize a token that it made, without the database |
| Known request | A request with a session token that the site made |
| Visitor request | Every other request, also one with a false token |
| Address | The IP address of FA 11.12: a full IPv4 address, or the /64 network of an IPv6 address |
| Owner role | The database role that owns the tables. Only the deployment command and the restore use it |
| App role | The database role of the running site |
| Backup role | The database role that only reads, for the backup |
| Backup key | A pair of keys: the public one encrypts on the server, the private one opens a backup and is never on the server |
| Watch service | A free service outside the host that opens an address every few minutes and tells the owner when it fails |
| Operator | The person with access to the terminal of the server |

## Requirements

### Requirement 1: One Limit for All Requests

**User Story:** As the academy, we need one person or program to be unable to slow down the site for the others, also with a valid login.

#### Acceptance Criteria

1.1 THE system SHALL count every request to a page, a page loaded in advance, a Server Action and an API route before it does any work for it; it SHALL NOT count the built files, fonts, images, icons, the files of the PDF reader and the address of 5.1

1.2 THE system SHALL answer at most 600 known requests of one session in a minute, and at most 120 in 10 seconds

1.3 THE system SHALL answer at most 3,000 visitor requests of one address in a minute, and SHALL NOT count known requests for the address

1.4 WHEN a session has used half of a limit of 1.2, THE system SHALL refuse pages loaded in advance, so that a click still works

1.5 THE system SHALL count the exam requests of ET 5.8 of a session separately, at most 240 in a minute; they SHALL NOT use up 1.2, and other requests SHALL NOT use up their limit; the limit of ET 5.8 SHALL stay

1.6 WHEN a limit is reached, THE system SHALL answer with status 429, the header Retry-After with the seconds until the next minute or the next 10 seconds, no caching, and no data; a page SHALL show "الموقع مشغول الآن. حاول مرة أخرى بعد لحظات" in a small Arabic page, every other request SHALL get the same message as JSON

1.7 WHEN a Server Action or a save is refused by a limit, THE page SHALL keep what the user typed or chose, and show a message; only the login form MAY show the error page with "إعادة المحاولة" instead

1.8 WHEN 500 students behind one address log in, open their dashboard and start the same exam within one minute, THE system SHALL refuse none of them because of a limit

1.9 WHILE another device at the same address sends more visitor requests than 1.3 allows, THE system SHALL refuse no known request because of it

1.10 WHEN one logged-in user sends 1,500 requests at the same moment, to a page, a Server Action or a route, THE system SHALL still answer the dashboard of another user within 2 seconds, measured on the development computer

1.11 WHEN a request has a false, changed or made-up session token, THE system SHALL count it as a visitor request

1.12 WHEN a visitor request has no trusted address, THE system SHALL answer it without counting, and log the configuration error of FA at most once in a minute

1.13 THE limits SHALL decide only whether a request is answered; every page, action and route SHALL still check session, role and ownership itself

1.14 THE counting SHALL need no database, store no phone number, ID number, token or address outside the memory of the server, and use a bounded amount of memory

1.15 THE limits of 1.2 for a minute and of 1.3 SHALL be settings of the server; a value below 300 or 1,500 SHALL stop the start with a message, so that a mistake cannot lock out an exam

### Requirement 2: Cleanup of Login Records

**User Story:** As the academy, we need old login records to disappear so that the database stays small and keeps no more personal data than needed.

#### Acceptance Criteria

2.1 THE system SHALL delete failed and unfinished login attempts 30 days after the attempt

2.2 THE system SHALL keep successful login attempts for 12 months and then delete them, because they are the only record of who logged in from where

2.3 THE system SHALL delete a login lock one day after its end, and a session after its end

2.4 THE system SHALL run the cleanup every hour, in parts of at most 5,000 rows, and SHALL NOT make a login wait for a whole run

2.5 WHEN a part fails, THE system SHALL log the failure without personal data, go on with the other parts, and try again in the next run

2.6 WHEN two servers run the cleanup at the same time, both SHALL end without an error

2.7 THE cleanup SHALL never delete or change an entry of the audit log, a login attempt of the last 30 days, a lock that is still active, or a valid session

2.8 WHEN a run ends without a failure, THE system SHALL save its time for 5.3

### Requirement 3: Rights in the Database

**User Story:** As the academy, we need a thief who controls the running site to be unable to change the history or the audit log.

#### Acceptance Criteria

3.1 THE system SHALL work with three database roles: the owner role, the app role and the backup role; none of them SHALL need the rights of a superuser

3.2 THE app role SHALL own no table, and SHALL NOT be able to create, change, empty or drop a table, switch off a trigger, or create a role

3.3 THE app role SHALL be able to read and add entries of `audit_logs`, and SHALL NOT be able to change or delete them

3.4 THE app role SHALL NOT be able to change a row in a table whose trigger refuses every change, and SHALL be able to delete rows only in tables of an explicit list; `users` and every table with history SHALL NOT be on it. The only exceptions are `academic_years`, `classes` and `subjects`, where a trigger refuses to delete a row that anything points to (`academic-structure` 22.8)

3.5 THE backup role SHALL be able to read all tables and to save the time of the last backup, and nothing else

3.6 THE system SHALL have one command that applies the migrations as the owner role and then sets all rights again, so that a new table gets its rights in the same step; WHEN a part fails, THE command SHALL end with an error and name the part

3.7 THE running site SHALL NOT know the address or password of the owner role

3.8 THE command of 3.6 SHALL save the time zone UTC and the three time limits of the site as settings of the app role, so that they also hold behind a connection pooler that drops the startup options

3.9 WHEN the site starts in production and its connection does not use UTC, THE system SHALL stop with a message, because it would save wrong times

3.10 WHEN the app role can change `audit_logs`, owns a table or is a superuser, or a time limit is missing, or the database misses a migration of this version of the site or has one that this version does not know, THE system SHALL keep running, log the problem and raise the alarm of 5.3

3.11 WHEN the database cannot be reached at the start, THE system SHALL start, and check 3.9, 3.10 and 7.3 as soon as it can be reached

3.12 THE tests SHALL compare the rights of every table with an exact list, so that a new table without a decision fails

3.13 WHEN a connection to the database says nothing for 35 seconds, THE system SHALL end it together with the change in it, and PostgreSQL SHALL end a query after 30 seconds (the third time limit of 3.8), so that connections that are lost without a word never use up the connections of the site until a restart

### Requirement 4: Proxy, HTTPS and Headers

**User Story:** As a user, I need my numbers and answers to travel safely, and nobody to be able to pretend another address.

#### Acceptance Criteria

4.1 THE host SHALL replace the trusted IP header (FA 11) in every request with the real address of the visitor, not add to it or pass on the one of the visitor

4.2 THE system SHALL have a command that proves 4.1 through the public address: it sends one wrong login with a false header, reads which address was saved, and says "good" or what is wrong

4.3 THE host SHALL answer a request over http only with a redirect to https; THE command of 8.1 SHALL check it

4.4 THE command of 8.1 SHALL check at the public address the headers of FA: Content-Security-Policy with a new nonce for each request, Strict-Transport-Security, X-Content-Type-Options, Referrer-Policy, Permissions-Policy and `private, no-store` on a page

4.5 THE host SHALL pass on the public host name, and replace an `X-Forwarded-Host` of the visitor, so that the check of the origin accepts the own site and refuses every other one; THE command of 8.1 SHALL check both with a request that changes nothing

4.6 THE server of the site and the database SHALL NOT be reachable from the internet except through the proxy; the connection to a database on another computer SHALL be encrypted and check the certificate

4.7 Strict-Transport-Security SHALL NOT include subdomains, because other sites may use the same domain

### Requirement 5: Health and Alarms

**User Story:** As an admin, I need to learn about attacks, errors and missing backups before they do harm.

#### Acceptance Criteria

5.1 THE system SHALL answer `GET /api/health` with status 200 while the site runs, without asking the database, so that a slow database never makes the host restart the site during an exam

5.2 THE system SHALL answer `GET /api/health/alarms` with status 200 and `ok`, or status 503 and `alarm` WHILE an alarm of 5.3 is active or the database cannot be reached within 5 seconds; it SHALL give no reason, number or name

5.3 THE system SHALL raise these alarms, and end each one by itself when its reason is over:

| Alarm | Reason |
|-------|--------|
| Many failed logins | 300 failed logins within one hour, or a lock of an address |
| Attack on an admin | A lock for a phone number or ID number that belongs to an active admin, within the last hour |
| Server errors | 10 unexpected errors within 15 minutes |
| Backup | No finished backup in the last 3 hours, or none at all. Not in development, where nobody makes one |
| Cleanup | No finished run in the last 3 hours, or none since a start more than 3 hours ago. Not in development, where the site is often off |
| Configuration | A problem of 3.10, or a missing or wrong trusted IP header (1.12) in the last hour |

5.4 THE system SHALL show admin the page "حالة الموقع" with each alarm, active or not, in Arabic, with the time since when it is active and what to do

5.5 WHILE an alarm is active, THE dashboard of admin SHALL show "يوجد تنبيه في حالة الموقع" with a link to this page; WHEN the alarms cannot be read, THE dashboard SHALL still work

5.6 WHEN a teacher or student opens the page of 5.4, THE system SHALL apply AS 20.4, and to a visitor AS 20.3

5.7 THE system SHALL show and log no phone number, ID number, IP address or name in an alarm

5.8 WHEN many requests ask 5.2, THE system SHALL ask the database for it at most once in 30 seconds

5.9 THE system SHALL send no message itself; THE deployment guide SHALL say how the owner connects a free watch service to 5.2

5.10 WHEN an alarm starts or ends, THE system SHALL write one line in the log

### Requirement 6: Backups and Restore

**User Story:** As the academy, we need to get all data back after a broken server, a mistake or an attack.

#### Acceptance Criteria

6.1 THE system SHALL have a command that saves the whole database in one consistent state and encrypts it with the public backup key before it leaves the server

6.2 THE command SHALL run every hour, started by the host or another scheduler, so that at most one hour of work can be lost

6.3 THE backups SHALL be kept in a storage apart from the server and the database: the hourly ones 3 days, one of each day 35 days, one of each month 13 months

6.4 THE key of the server for this storage SHALL only be able to add files, not to change or delete them; the storage itself SHALL delete old ones by 6.3

6.5 WHEN the dump, the encryption or the upload fails or stops in the middle, THE command SHALL end with an error, SHALL NOT leave a file that looks like a finished backup, and SHALL NOT save a time for 5.3

6.6 THE system SHALL save with each backup the number of rows of each table, counted in the same state, without personal data

6.7 THE private backup key, `HMAC_SECRET` and the other secrets SHALL never be in a backup, in its storage or in Git; the private backup key SHALL never be on the server

6.8 THE system SHALL copy each original book file once to the backup storage, encrypted; WHEN a file is already there, it SHALL NOT copy it again; a failure SHALL count as a failed backup and SHALL NOT stop the backup of the database

6.9 THE system SHALL have a command that restores a backup into an empty database as one step: everything or nothing; WHEN the database already has a table, THE command SHALL change nothing and say so

6.10 WHEN a backup is damaged, cut off, changed, or was encrypted for another key, THE command SHALL leave the database empty and say that it was not restored

6.11 AFTER a restore, THE command SHALL compare the rows of each table with 6.6, set the rights of 3.6, end all sessions, record `database_restored` in the audit log, and say what differs

6.12 AFTER a restore, THE history and the audit log SHALL be protected as before, and a login SHALL work with the same `HMAC_SECRET`

6.13 THE system SHALL be able to restore the original book files, and to make the page files for the reader again

6.14 THE operator SHALL restore a real backup into another database before the site goes live and then every 3 months, and note the date and the result; THE deployment guide SHALL give the exact steps

6.15 A backup SHALL also open with the official `age` program, without the code of this site

### Requirement 7: Keys and Incidents

**User Story:** As the academy, we need to know what to do when a key was seen or somebody broke in.

#### Acceptance Criteria

7.1 THE deployment guide SHALL list every secret with: what it protects, where its copies are, what happens when it is lost, and how to change it; every secret of the real site SHALL be new, never one from development

7.2 `HMAC_SECRET` SHALL have two copies in two safe places outside the host, and they SHALL NOT be stored together with a backup

7.3 THE system SHALL save a check value of `HMAC_SECRET` in the database, from which the secret cannot be found; WHEN the site starts with another secret, THE system SHALL stop with a message, because no login would work and new accounts would be wrong

7.4 THE system SHALL have a command that adds a second secret around `HMAC_SECRET` while the site is stopped, in one step for all accounts, without typing an ID number again; it SHALL end all sessions, and WHEN a part fails, change nothing

7.5 THE system SHALL have a command that ends all sessions at once, or all sessions of one role

7.6 WHEN a command of 7.4 or 7.5 succeeds, THE system SHALL record `login_secret_changed` or `all_sessions_ended` in the audit log in the same transaction, without a secret

7.7 THE commands of 3.6, 6.9, 7.4 and 7.5 SHALL run only in the terminal of the server or the operator, never from a page; before a change, those of 6.9, 7.4 and 7.5, and `create-admin` (FA 16.6), SHALL show the name of the database and ask to type it

7.8 No command of this spec SHALL print or log a secret, a connection address, a phone number or an ID number, also not in an error

7.9 THE system SHALL have a short incident plan with exact steps: stop the site, end all sessions, change the keys, read the audit log, restore, start again, inform the academy; it SHALL say which step is for which kind of incident

### Requirement 8: Deployment and Host

**User Story:** As the operator, I need to know what the host must offer, and that a new version never disturbs an exam.

#### Acceptance Criteria

8.1 THE system SHALL have a command that checks a deployment and prints one line for each point, with "good" or what to do: the points of 3.10, 4.2 to 4.5, 7.3, the encrypted connection, the storage of the books and the backups, the PDF of the answers with its memory, the last backup, `log_error_verbosity`, that Node.js and PostgreSQL agree about the days on which the clock in Hebron changes, with these days, and that no account of the development seed exists; WHEN a point is wrong, it SHALL end with an error

8.2 THE command SHALL change nothing except its one failed login of 4.2, its test files, which it removes where it may, and the audit entry of this login

8.3 BEFORE a deployment, THE system SHALL be able to say whether a student is in a running attempt or an official exam starts within 60 minutes; WHEN one is true, THE command SHALL end with an error; WHEN only an exam is open without a running attempt, it SHALL warn

8.4 WHEN a page was opened before a deployment, THE next change of page SHALL load the new version, and a Server Action of an unchanged form SHALL still be accepted

8.5 THE deployment guide SHALL list what the host must offer, without naming one as required: a server that keeps running, with free memory and native programs for the PDF of the answers, answers of up to 60 minutes, bodies of 11 MB, no buffering, PostgreSQL 16 or newer with three roles, a replaced IP header, HTTPS, private storage, a scheduled command, secrets apart from the code, and one server

8.6 PostgreSQL SHALL run with `log_error_verbosity = terse`, because a duplicate ID number would write its HMAC into the log of the database, and without `auto_explain`, because its plans repeat the values of the statements also with `terse`. The check of 8.1 finds both

8.7 THE deployment guide SHALL say how updates are made: critical security fixes of Next.js at once, other packages every month, `npm audit` each time, and a backup before each migration

8.8 Everything in this spec SHALL work without a paid service, a paid account or a chosen host

## Decisions

Safe choices of the author, for the review. No question blocks the work.

| # | Point | Choice |
|---|-------|--------|
| 1 | How many requests? | 600 a minute and 120 in 10 seconds for a session, 3,000 a minute for visitors of one address. The largest admin page needs 65, a login 3 |
| 2 | How long do login records stay? | Failed 30 days, successful 12 months |
| 3 | Should the site send alarms? | No. A watch service outside opens an address. It also notices when the whole site is down |
| 4 | Is the host allowed to restart the site when the database is slow? | No (5.1). A restart does not help the database and disturbs an exam |
| 5 | How often a backup? | Every hour |

**For the owner, later, together with the question about the host:** which host, which free watch service, and where the two copies of `HMAC_SECRET` and the private backup key are kept.
