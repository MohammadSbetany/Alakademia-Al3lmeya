# Coverage of foundation-auth

Task 42, 2026-12-27: for each of the 174 criteria, the code and the test were read. All have a proof. The criteria that are marked "removed" have no row, except 2.4: it still asks that the old tables are gone.
The files are in `tests/`, without their ending. `%s`, `%j` and `$...` stand for the cases of a table in the test.

Checked with this work: no fault in the code. The texts of 1.3, 2.10 and 20.4 to 20.6 were older than the later specs and are corrected. New tests: 1.1, 1.3 to 1.6, 1.8, 3.7, 5.5, 13.2 (without JavaScript) and 17.11.

Added on 2026-12-28, after this check: 3.8 to 3.13, 5.10, 19.9, 20.8 to 20.11 and Requirement 23, and more in 13.8, 17.4 and 17.15. Added later on the same day: Requirement 22, 4.12, 16.6 and 16.7, and new rows for 4.11 and 16.2 to 16.5 (215 criteria now). They describe work of that day that had tests but no criterion. Their rows name these tests; nobody ran them again for this table.

Proved here, and to be looked at again on the real hosting: 11.10 and 18.9 (the header of the real proxy), 17.11 (real HTTPS). With the owner: tasks 37 and 41 (the own admin account and the phones).
12.3 is proved for the server and the back button. What another open tab still shows after the logout is not part of this criterion: see 7.8 of books-library and branch `lane/books-final`.

| Criterion | Proof |
|---|---|
| 1.1 | `unit/config/project-files`: ask for Node.js 24 and exactly the chosen versions (1.1, 1.4); use strict TypeScript and the alias @/ (1.1, 1.6) |
| 1.2 | `unit/config/project-files`: ask for Node.js 24 and exactly the chosen versions (1.1, 1.4); `integration/schema`: connects in UTC, whatever the time zone of the server is |
| 1.3 | `unit/config/project-files`: are in the planned folders (1.3) |
| 1.4 | `unit/config/project-files`: ask for Node.js 24 and exactly the chosen versions (1.1, 1.4) |
| 1.5 | `unit/config/project-files`: have an example of the settings, without a secret (1.5) |
| 1.6 | `unit/config/project-files`: use strict TypeScript and the alias @/ (1.1, 1.6); `unit/setup`: imports a project file through the @/ alias |
| 1.7 | `unit/layout/root-layout`: uses logical properties, not left or right ones; `unit/components/ui`: use no left or right utility classes |
| 1.8 | `unit/config/project-files`: keep secrets, packages and build output out of Git (1.8) |
| 2.1 | `integration/schema`: has exactly the designed tables and columns; has exactly the designed enums, with their values in order |
| 2.2 | `integration/schema`: refuses a second user with the same ID number; has exactly the designed indexes, with their columns in order |
| 2.3 | `integration/schema`: has exactly the designed indexes, with their columns in order |
| 2.4 | `integration/schema`: has exactly the designed tables and columns; `integration/login-migration`: keeps users, sessions, attempts, locks and audit entries, and drops the rest |
| 2.5 | `integration/schema`: has exactly the designed tables and columns; refuses a second session for one user; refuses a session token that is already used |
| 2.6 | `integration/schema`: has exactly the designed tables and columns; `integration/rate-limit`: counts and locks IPv6 by its /64 network, and the audit log keeps the full address |
| 2.7 | `integration/schema`: has exactly the designed tables and columns; has exactly the designed foreign keys and delete rules |
| 2.8 | `integration/schema`: has exactly the designed indexes, with their columns in order |
| 2.9 | `integration/schema`: has exactly the designed indexes, with their columns in order |
| 2.10 | `integration/schema`: stores every moment as timestamptz(3), and only calendar days and lecture times without a time zone; stores the exact moment of a date |
| 2.11 | `unit/security/hmac`: matches the value of OpenSSL for %s; gives a different result with a different secret |
| 2.12 | `integration/audit-log`: refuses UPDATE; refuses DELETE; refuses TRUNCATE, also through the users table; `integration/operations/rights`: the %s: %s |
| 2.13 | `integration/schema`: has exactly the designed tables and columns; refuses a second lock with the same identifier |
| 2.14 | `integration/schema`: uses snake_case for every table and column |
| 3.1 | `unit/layout/root-layout`: is Arabic and right to left; `e2e/arabic-rtl`: the login page, also with its messages; a dashboard and the page for a role that is not allowed |
| 3.2 | `unit/layout/root-layout`: uses logical properties, not left or right ones; `unit/components/ui`: use no left or right utility classes |
| 3.3 | `unit/layout/root-layout`: serves the fonts from the project, with no outside address; `e2e/arabic-rtl`: the login page, also with its messages |
| 3.4 | `unit/layout/root-layout`: is Arabic and right to left; `e2e/arabic-rtl`: the login page, also with its messages; a dashboard and the page for a role that is not allowed |
| 3.5 | `unit/layout/root-layout`: uses a line height of 1.8 |
| 3.6 | `unit/layout/root-layout`: preloads the regular and bold fonts; preloads the font files the CSS uses, except the one for Quran signs, and all are woff2 files |
| 3.7 | `unit/i18n/messages`: is only in the messages file; %s matches the design exactly; has every quoted text, exactly |
| 3.8 | `integration/page-titles`: says on every page where the person is |
| 3.9 | `unit/config/project-files`: load no page in advance: links come from ui/Link, and a search form says so itself; `e2e/slow-connection`: no page is loaded in advance |
| 3.10 | `unit/components/patient-fetch`: a page > is asked for again until it is here; is asked for at once when the connection is back; is given up without an error when another page was asked for; `e2e/slow-connection`: a tap on a link shows a sign at once, a lost page is asked for again, and the open page stays; another link counts while the first page does not come |
| 3.11 | `unit/components/patient-fetch`: a Server Action > is sent once, and ends after 30 seconds without an answer; is never sent again by itself when the connection breaks; certainly did not run without a connection, so its answer is not lost; `unit/components/action-form`: keeps what was typed when there is no answer, says so, and can be sent again; `e2e/slow-connection`: a form of admin: a lost answer says that the change may be saved, and no answer ends after 30 seconds; login: a lost answer and no answer keep the numbers, and a double tap logs in once |
| 3.12 | `e2e/slow-connection`: until the code of the page is here, nothing can be tapped or typed in vain; the login works before the code of the page is here; code that never arrives: the page says so, and loads again |
| 3.13 | `e2e/accessibility`: contrast, size, names and keyboard on the pages of ${who}; login and logout with the keyboard only; `unit/components/skip-link`: moves the keyboard past the menu to the content, which is no stop of its own afterwards; `unit/components/announcer`: all tests; `unit/components/focus-mistake`: all tests; `unit/components/focus-return`: all tests; `unit/components/ui`: announces its error and links it to the input; keeps the keyboard at its links when "next" goes away on the last page |
| 4.1 | `unit/components/create-account-form`: offers teacher, student and, last, admin, with no role chosen at the start; `e2e/account-management`: admin creates a student, who logs in immediately, and no page shows the ID number again |
| 4.2 | `integration/account-create`: saves a %s, who can log in immediately; `e2e/account-management`: admin creates a student, who logs in immediately, and no page shows the ID number again |
| 4.3 | `integration/account-create`: refuses an ID number that is taken, also by a deactivated account; saves one account when requests with the same ID number arrive in parallel |
| 4.4 | `integration/account-create`: refuses the %s "%s" |
| 4.5 | `unit/components/create-account-form`: says in place of the form that the user can log in, without the numbers, and then gives an empty form; `e2e/account-management`: admin creates a student, who logs in immediately, and no page shows the ID number again |
| 4.6 | `integration/account-create`: saves a %s, who can log in immediately |
| 4.7 | `unit/security/normalize`: accepts %s; gives the same result when it runs twice on %s; `integration/account-create`: accepts Arabic digits and other phone formats, and keeps the zeros at the start |
| 4.8 | `unit/security/normalize`: converts every digit and keeps the rest; accepts %s in Arabic and Persian digits; `integration/account-create`: accepts Arabic digits and other phone formats, and keeps the zeros at the start; `integration/login`: accepts %s |
| 4.9 | `integration/account-create`: accepts Arabic digits and other phone formats, and keeps the zeros at the start; `integration/create-admin`: refuses a duplicate ID number, also in Arabic digits |
| 4.10 | `integration/account-create`: accepts a phone number that another account has; `integration/schema`: lets two users share a phone number |
| 4.11 | `integration/account-create`: saves the admin after it, who can log in, and the audit entry says who did it, without a number; saves nothing for an admin who %s while the request runs; with the confirmation in a forged request; an account that exists never becomes one, whatever the form for changes sends; `unit/accounts/who-creates-admins`: the usual rules for a new account refuse an admin, so only a page that asks for the others can create one; nothing else in the site uses the rules or the functions that allow an admin |
| 4.12 | `integration/account-create`: saves nothing without the confirmation, or with the one of another person or another warning; asks once for this and for numbers of another form, and one of them is not enough; `unit/components/create-account-form`: says what an admin can do, together with the other warnings, and the button names the action; `e2e/create-admin`: an admin creates another admin after the dialog, and this admin logs in and can create accounts |
| 5.1 | `integration/account-status`: ends the session at once, blocks the login, and gives the login back |
| 5.2 | `integration/account-status`: ends the session at once, blocks the login, and gives the login back |
| 5.3 | `integration/account-status`: ends the session at once, blocks the login, and gives the login back; `integration/login`: says that the account is inactive only when both numbers are right |
| 5.4 | `integration/account-status`: ends the session at once, blocks the login, and gives the login back |
| 5.5 | `integration/account-history`: a deactivated student and teacher keep classes, attendance, exams, grades and assignments (5.5) |
| 5.6 | `integration/account-list`: work alone and together; `e2e/account-management`: search by name and phone number, and the filters of role and status |
| 5.7 | `integration/account-status`: refuses the own account, also when the ID is written in another way; `unit/components/account-list`: offers the right change for each account, and not the deactivation of the own one |
| 5.8 | `integration/account-status`: stays active when two admins deactivate each other at the same time; stays active when many admins deactivate each other in a circle |
| 5.9 | `unit/components/account-list`: sends nothing before the confirmation, and nothing after going back; `integration/account-status`: changes nothing when pages are opened; `e2e/account-management`: deactivate and reactivate with the dialog, and a cancelled dialog changes nothing |
| 5.10 | `integration/schema`: has the two triggers on the users, switched on; refuses to delete a user who has audit log entries; `integration/operations/rights`: the cases `DELETE FROM users` and `TRUNCATE users CASCADE` of the app role |
| 6.1 | `integration/account-status`: ends the session at once, blocks the login, and gives the login back |
| 6.2 | `integration/account-status`: ends the session at once, blocks the login, and gives the login back |
| 6.3 | `integration/account-status`: ends the session at once, blocks the login, and gives the login back |
| 6.4 | `unit/components/account-list`: sends nothing before the confirmation, and nothing after going back; `integration/account-status`: changes nothing when pages are opened; `e2e/account-management`: deactivate and reactivate with the dialog, and a cancelled dialog changes nothing |
| 7.1 | `integration/account-edit`: saves a new name, with one audit entry |
| 7.2 | `integration/account-edit`: saves a new phone and ID number, which then work for the login, and the old ones do not; writes one entry for each changed field, and none when nothing changed |
| 7.3 | `integration/account-edit`: saves a new phone and ID number, which then work for the login, and the old ones do not; refuses the ID number of another account, and does not save the other fields; gives one ID number to one account when two are edited in parallel |
| 7.4 | `integration/account-edit`: ignores a role, an HMAC and a status that were added by hand |
| 7.5 | `integration/account-edit`: end at once when the %s number of another user changes; also end for another admin; stay for an admin who changes the own %s number; never belong to old numbers, whatever the order of logins and changes is; `e2e/account-management`: editing: a new name keeps the session, a new phone or ID number ends it |
| 7.6 | `integration/account-edit`: stay when %s; `e2e/account-management`: editing: a new name keeps the session, a new phone or ID number ends it |
| 7.7 | `integration/account-edit`: refuses an old page that would undo the change of another admin |
| 7.8 | `integration/account-edit`: cannot change anything when they end while the request waits; `integration/account-status`: can still deactivate others, and an admin who was just deactivated cannot; `integration/account-create`: refuses an admin who is deactivated while the request runs |
| 10.1 | `integration/permissions`: has only the phone number, the ID number and "remember me"; `unit/components/login-form`: has only the phone number, the ID number and "remember me" |
| 10.2 | `integration/login`: finds the right person when two share a phone; accepts %s |
| 10.3 | `integration/login`: lets the %s in immediately, also the first time; lasts %s |
| 10.4 | `integration/login`: lasts %s; `e2e/login-flow`: "remember me" keeps the session for 30 days |
| 10.5 | `integration/login`: gives the same answer and the same record when one number is right, or none; `e2e/login-flow`: a wrong ID number shows one message and keeps what was typed |
| 10.7 | `integration/account-status`: ends the session at once, blocks the login, and gives the login back; `integration/login`: says that the account is inactive only when both numbers are right |
| 10.8 | `integration/login`: lets the %s in immediately, also the first time |
| 10.9 | `integration/login`: gives the same answer and the same record when one number is right, or none; says that the account is inactive only when both numbers are right |
| 10.10 | `integration/login`: lets the %s in immediately, also the first time; `e2e/login-flow`: ${role} logs in, reaches the dashboard and logs out |
| 10.11 | `integration/session`: is HTTP-only and SameSite=Lax for %s; in %s has Secure: %s; `integration/built-server`: logs in with a new token, which is only in a safe cookie |
| 10.12 | `integration/session`: is saved with the IP address and only the hash of the token; for the hash from the database |
| 10.13 | `integration/session`: is after exactly %s, also when it is used; `integration/permissions`: redirects with the expired message after the session ends |
| 10.15 | `integration/permissions`: sends a %s who is logged in to their dashboard |
| 11.1 | `integration/rate-limit`: locks the phone + ID when the 5th failure is recorded; `integration/login`: is blocked after 5 failures, also with an active account and without an account; `e2e/login-flow`: the 6th try with the same wrong numbers is refused, and the right numbers still work |
| 11.2 | `integration/rate-limit`: end the lock exactly 15 minutes after the failure that created it; also work for the phone, the ID number and the IP |
| 11.3 | `integration/rate-limit`: happens after a success, only for that phone + ID; removes the lock of the phone + ID too; `integration/login`: clears the failures |
| 11.4 | `integration/rate-limit`: locks the phone when the 20th failure is recorded, with any ID and IP; `integration/login`: is blocked for a phone after 20 wrong ID numbers, and for an ID number after 20 wrong phones |
| 11.5 | `integration/rate-limit`: locks the IP when the 200th failure is recorded, with any phone and ID |
| 11.6 | `integration/rate-limit`: writes one audit entry for each lock, also when a slow check fails during the lock; does not record or count blocked requests |
| 11.7 | `integration/rate-limit`: count a failure until exactly 15 minutes after its attempt; counts attempts that are still being checked, without a lock or an audit entry; counts a result that comes after more than 1 minute like any other; does not record or count blocked requests |
| 11.8 | `integration/login`: gives the same answer and the same record when one number is right, or none; is blocked after 5 failures, also with an active account and without an account; is blocked for a phone after 20 wrong ID numbers, and for an ID number after 20 wrong phones |
| 11.9 | `integration/rate-limit`: check exactly %s, with one lock; `integration/login`: look for the account at most 5 times out of 20; look for an ID number at most 20 times out of 40, each with another phone |
| 11.10 | `integration/rate-limit`: skips only the IP limit when there is no trusted IP; `unit/security/ip`: logs one line a minute for any number of requests, and remembers the last one; refuses a header that arrives twice |
| 11.11 | `integration/login`: give the busy message, the same with and without an account; `integration/rate-limit`: keep no database connection while others wait for them; give busy for the phone and the IP too, also with some failures |
| 11.12 | `integration/rate-limit`: counts and locks IPv6 by its /64 network, and the audit log keeps the full address; `unit/security/ip`: keeps the IPv4 address %s; gives one network for every way to write an address |
| 11.13 | `integration/rate-limit`: locks the ID number when the 20th failure is recorded, with any phone and IP; leaves no secrets in audit entries or in the output; `integration/login`: is blocked for a phone after 20 wrong ID numbers, and for an ID number after 20 wrong phones |
| 12.1 | `integration/session`: is after exactly %s, also when it is used; `integration/permissions`: redirects with the expired message after the session ends |
| 12.2 | `integration/permissions`: redirects with the expired message for an unknown session; shows the expired message only when it is asked to; `e2e/login-flow`: a second login ends the first session, which then shows that it has expired |
| 12.3 | `integration/logout`: deletes the session, clears the cookie and goes to the login page; `e2e/login-flow`: ${role} logs in, reaches the dashboard and logs out; the Back button after logout does not show the dashboard again |
| 12.4 | `integration/schema`: refuses a second session for one user; `integration/session`: is kept when many logins arrive in parallel, and none of them fails |
| 12.5 | `integration/login`: ends the first session of the same user; `integration/session`: replaces every part of the old session |
| 12.6 | `integration/session`: is saved with the IP address and only the hash of the token |
| 12.7 | `integration/logout`: is on every page that needs a login, except the running exam (12.7); `e2e/login-flow`: the page for a role that is not allowed has a logout button too |
| 12.8 | `integration/permissions`: refuses a deactivated %s on the next request; `integration/session`: for a deactivated user, also while the session is still saved |
| 12.9 | `integration/logout`: forgets the searches for accounts and teachers, which can be a phone number; forgets the searches for students |
| 13.1 | `integration/account-list`: returns exactly the fields that the page shows; `integration/account-edit`: shows the name, the phone and only the masked ID number; `e2e/permissions`: admin sees the other account, only with a masked ID number |
| 13.2 | `integration/built-server`: show a private page without private data; `e2e/permissions`: what ${who} gets from every page; `e2e/account-management`: admin creates a student, who logs in immediately, and no page shows the ID number again; `e2e/login-flow`: without JavaScript the login works, and no form puts a number into an address |
| 13.3 | `integration/login`: leaves no secrets in audit entries, answers, addresses or the output; `integration/rate-limit`: leaves no secrets in audit entries or in the output; `integration/account-edit`: leaves no secrets in the output and the audit log; `integration/log-error`: the real error of Prisma for %s contains the value, but the log does not |
| 13.4 | `unit/security/hmac`: matches the value of OpenSSL for %s; gives a different result with a different secret |
| 13.5 | `integration/account-create`: saves a %s, who can log in immediately; `integration/account-edit`: saves a new phone and ID number, which then work for the login, and the old ones do not |
| 13.6 | `integration/account-create`: refuses the %s "%s"; `unit/components/login-form`: shows every mistake at its field, and sends nothing; `integration/login`: does not count a wrong format (%#) |
| 13.7 | `docs/deployment.md`, section "HMAC_SECRET: back it up and never change it", and the note in `.env.example`. A document, so no test |
| 13.8 | `integration/account-create`: refuses the %s "%s"; `integration/account-edit`: refuses the %s "%s" and changes nothing; `integration/create-admin`: refuses %s and saves nothing; `unit/security/normalize`: removes every sign without a shape, also inside a word and when Unicode calls it a letter; keeps the two joiners inside a word, which Persian words and some emoji need; `unit/security/hide-numbers`: hides the phone number %s; hides the passport number %s |
| 14.1 | `integration/audit-log`: accepts no user and no IP address; accepts a new entry, also without a user |
| 14.2 | `integration/account-create`: saves a %s, who can log in immediately |
| 14.3 | `integration/account-status`: ends the session at once, blocks the login, and gives the login back |
| 14.4 | `integration/account-status`: ends the session at once, blocks the login, and gives the login back |
| 14.5 | `integration/account-edit`: saves a new name, with one audit entry |
| 14.6 | `integration/account-edit`: saves a new phone and ID number, which then work for the login, and the old ones do not; writes one entry for each changed field, and none when nothing changed |
| 14.7 | `integration/account-edit`: saves a new phone and ID number, which then work for the login, and the old ones do not; writes one entry for each changed field, and none when nothing changed |
| 14.10 | `integration/rate-limit`: writes one audit entry for each lock, also when a slow check fails during the lock; does not record or count blocked requests |
| 14.11 | `integration/login`: gives the same answer and the same record when one number is right, or none; `integration/rate-limit`: saves the attempt before the check, and its result and audit entry after it |
| 14.12 | `integration/audit-log`: refuses UPDATE; refuses DELETE; refuses TRUNCATE, also through the users table; `integration/operations/rights`: the %s: %s |
| 14.13 | `integration/account-status`: ends the session at once, blocks the login, and gives the login back; `integration/audit-log`: accepts no user and no IP address; `integration/create-admin`: creates the first admin of an empty site, says so, prints neither number and writes system_initialized |
| 14.14 | `integration/audit-log`: accepts no user and no IP address; accepts a new entry, also without a user |
| 14.15 | `integration/login`: leaves no secrets in audit entries, answers, addresses or the output; `integration/rate-limit`: leaves no secrets in audit entries or in the output; `integration/account-edit`: leaves no secrets in the output and the audit log; `integration/log-error`: the real error of Prisma for %s contains the value, but the log does not |
| 14.16 | `integration/audit-log`: leaves no entry when the transaction is rolled back; undoes the change when the entry cannot be saved; `integration/account-status`: saves nothing for a %s when the audit entry fails |
| 15.1 | `integration/seed-prod`: creates one admin, who can log in, prints neither number and writes system_initialized |
| 15.3 | `integration/seed-prod`: saves nothing when %s is %j |
| 15.4 | `integration/seed-prod`: refuses when there is an %s admin; creates one first admin when many are asked for at the same moment |
| 15.5 | `integration/seed-prod`: creates one admin, who can log in, prints neither number and writes system_initialized |
| 15.6 | `integration/seed-dev`: creates one admin, two teachers and three students, and more students behind them; lets all six log in with the phone and ID number that it prints |
| 15.7 | `integration/seed-dev`: refuses production with the exact error, before it looks at the database; refuses a database on another computer (%#); refuses the local database %s |
| 16.1 | `integration/create-admin`: asks for the values, and saves nothing with %s; refuses an invalid %s from stdin without repeating it; reads %s from stdin and never shows the phone or ID number; does not wait for ever when stdin stays open |
| 16.2 | `integration/create-admin`: creates the first admin of an empty site, says so, prints neither number and writes system_initialized; creates another admin after that, also when the first is deactivated, says so and writes admin_created |
| 16.3 | `integration/create-admin`: creates the first admin of an empty site, says so, prints neither number and writes system_initialized |
| 16.4 | `integration/create-admin`: creates the first admin of an empty site, says so, prints neither number and writes system_initialized; creates another admin after that, also when the first is deactivated, says so and writes admin_created |
| 16.5 | `unit/accounts/who-creates-admins`: nothing else in the site uses the rules or the functions that allow an admin |
| 16.6 | `integration/create-admin`: stops at another name of the database, %s, before it asks for a number; asks for the values, and saves nothing with %s |
| 16.7 | `integration/create-admin`: creates one first admin when it runs twice at the same moment on an empty site; creates the first admin of an empty site, says so, prints neither number and writes system_initialized |
| 17.1 | `integration/permissions`: returns the user of the session, without private data; refuses a deactivated %s on the next request |
| 17.2 | `integration/permissions`: $role where $allowed may enter; uses the role from the database, also when it changes during the session |
| 17.3 | `integration/permissions`: redirects to the login page without a cookie; `e2e/login-flow`: a visitor is sent to the login page |
| 17.4 | `integration/permissions`: shows the message and a link to the dashboard of the %s; `e2e/permissions`: what ${who} gets from every page; `integration/built-server`: have the status 403 when something is not allowed, the same for every kind of ID |
| 17.5 | `unit/auth/authorization-coverage`: checks the login and the role, or is on the public list; `e2e/permissions`: what ${who} gets from every page |
| 17.6 | `unit/auth/authorization-coverage`: checks the login and the role, or is on the public list; refuses an action %s |
| 17.7 | `unit/auth/authorization-coverage`: checks the login and the role, or is on the public list; refuses a route %s; `e2e/permissions`: a route that changes data cannot be opened, needs a login, and refuses other sites and the wrong role |
| 17.8 | `integration/built-server`: are right for %s; are also sent with files, which may be cached |
| 17.9 | `integration/built-server`: have a new nonce for each request; do not take the policy or the nonce from the request; are right for %s |
| 17.10 | `integration/built-server`: are right for %s; are also sent with files, which may be cached |
| 17.11 | `integration/built-server`: are right for %s; `unit/config/next-config`: in %s is %j |
| 17.12 | `integration/built-server`: are right for %s; runs for the own site, and its answer is not cached; `e2e/permissions`: a route that changes data cannot be opened, needs a login, and refuses other sites and the wrong role |
| 17.13 | `integration/built-server`: does not run for the origin %s |
| 17.14 | `integration/built-server`: contain no secrets and no server code |
| 17.15 | `integration/built-server`: show an Arabic page for an address that does not exist; have the navigation there, for a person who is logged in; are Arabic also for an address that Next.js cannot read; `unit/components/error-page`: shows an Arabic text and a button to try again, and nothing about the error; shows the same without the layout, with a button that loads the page again |
| 17.16 | `integration/built-server`: has the name, the code, the place and the route of an error, but no details; `unit/security/log-error`: hides the details of every error that other code prints |
| 18.1 | `unit/config/env`: names every bad variable at once; never puts a value in the error |
| 18.2 | `unit/config/env`: refuses a missing DATABASE_URL (%j) |
| 18.3 | `unit/config/env`: refuses a missing HMAC_SECRET (%j); refuses an HMAC_SECRET of 31 characters |
| 18.4 | `unit/config/env`: accepts the app settings without any ADMIN_* variable; `integration/seed-prod`: saves nothing when %s is %j |
| 18.5 | `unit/config/env`: defaults NODE_ENV to development (%j) |
| 18.6 | `unit/config/env`: exits with code 1: %s |
| 18.7 | `unit/config/env`: names every bad variable at once; never puts a value in the error |
| 18.8 | `unit/i18n/format`: adds 2 hours in winter; adds 3 hours in summer; changes the date at Hebron midnight in summer; `integration/schema`: connects in UTC, whatever the time zone of the server is |
| 18.9 | `unit/security/ip`: reads only the configured header in %s; `integration/rate-limit`: skips only the IP limit when there is no trusted IP |
| 19.1 | `integration/account-list`: has 20 accounts per page, each account on one page; shows and marks the accounts, without secrets; `e2e/account-management`: 20 accounts on a page, with the previous, next and numbered pages |
| 19.2 | `integration/account-list`: shows admins, then teachers, then students, each group with the newest first; keeps a complete order when accounts are created at the same moment |
| 19.3 | `integration/account-list`: finds %s; saves the text in a cookie of this page, and puts only the filters in the URL; `e2e/account-management`: search by name and phone number, and the filters of role and status |
| 19.4 | `integration/account-list`: work alone and together; `e2e/account-management`: search by name and phone number, and the filters of role and status |
| 19.5 | `integration/account-list`: work alone and together; `e2e/account-management`: search by name and phone number, and the filters of role and status |
| 19.6 | `integration/account-list`: the page > access, the search form > access: refuses a %s; refuses a visitor; refuses a deactivated admin whose session was not deleted |
| 19.7 | `integration/account-list`: shows and marks the accounts, without secrets |
| 19.8 | `e2e/account-management`: 20 accounts on a page, with the previous, next and numbered pages; `unit/components/ui`: links the other pages and marks the open one |
| 19.9 | `unit/components/account-list`: the account list as cards and as table; has a head for every column, and the name as the head of its row; `e2e/accounts-table`: the accounts are a table on a computer and cards on a phone |
| 20.1 | `integration/login`: lets the %s in immediately, also the first time; `e2e/login-flow`: ${role} logs in, reaches the dashboard and logs out |
| 20.2 | `integration/login`: lets the %s in immediately, also the first time; `e2e/login-flow`: ${role} logs in, reaches the dashboard and logs out |
| 20.3 | `integration/login`: lets the %s in immediately, also the first time; `e2e/login-flow`: ${role} logs in, reaches the dashboard and logs out |
| 20.4 | `integration/permissions`: the page of the $owner for the $role; the page of the %s links to the questions, exams and practice exams; `unit/layout/navigation`: has the links of %s, at most five; `e2e/login-flow`: ${role} logs in, reaches the dashboard and logs out |
| 20.5 | `integration/permissions`: the page of the $owner for the $role; the page of the %s links to the questions, exams and practice exams; `unit/layout/navigation`: has the links of %s, at most five; `e2e/login-flow`: ${role} logs in, reaches the dashboard and logs out |
| 20.6 | `integration/permissions`: the page of the $owner for the $role; the page of the %s links to the questions, exams and practice exams; `unit/layout/navigation`: has the links of %s, at most five; `e2e/login-flow`: ${role} logs in, reaches the dashboard and logs out |
| 20.7 | `integration/permissions`: the page of the $owner for the $role; the page of the %s needs a valid session |
| 20.8 | `integration/dashboards/admin`: says that nothing waits, but not beside an alarm; shows only what has a number above zero, with a link to its list; has every section once in a group, each with an icon of its own; `e2e/journey-year`: the next year, the year results and the move |
| 20.9 | `integration/dashboards/teacher`: are the same as on the list of lectures; are the next one that takes place on a day without a lecture, or with cancelled ones only; has the drafts with a date from 7 days before their start, until they are published; shows today, then what waits, then the sections, and nothing of others; `integration/dashboards/teacher-activities`: the work of a teacher has the offerings where activities grades are missing, only after the final exam |
| 20.10 | `integration/dashboards/student`: are the same as on the list of exams, also for a student who left or was added by mistake; are those of today until they end, then the next one that takes place; shows the exam that is open, the next exam and the lecture before the sections; says nothing about a submitted exam and its result, before and after the release |
| 20.11 | `unit/layout/navigation`: has more links for %s on a computer, after those of the phone; for %s on %s marks only %s; `e2e/header-links`: the header of a computer has more links, and the bar of a phone is as before |
| 20.12 | `integration/empty-academy`: $path for the $role says why it is empty and what comes next; `integration/dashboards/teacher`: shows the note for a new teacher only without an offering; `integration/dashboards/student`: shows the note only without a current subject |
| 21.1 | `unit/security/normalize`: accepts %s; accepts %s with a space or dash after every character |
| 21.2 | `unit/security/normalize`: accepts %s; gives the same result when it runs twice on %s; `integration/account-create`: accepts Arabic digits and other phone formats, and keeps the zeros at the start |
| 21.3 | `unit/security/normalize`: converts every digit and keeps the rest; accepts %s in Arabic and Persian digits; `integration/account-create`: accepts Arabic digits and other phone formats, and keeps the zeros at the start; `integration/login`: accepts %s |
| 21.4 | `unit/security/normalize`: accepts %s; `integration/account-create`: refuses the %s "%s" |
| 21.5 | `integration/account-create`: refuses the %s "%s" |
| 23.1 | `integration/account-create`: warns about %s, and saves it after the confirmation with the codes in the audit entry; does not ask for a usual number, whatever the form confirms; asks again when the confirmation is for another warning, or is no fingerprint; `integration/account-edit`: warns about a new number of another form, and never about one that stays |
| 23.2 | `unit/security/normalize`: accepts %s of another country, always with the +; refuses %s |
| 23.3 | `unit/security/normalize`: changes %j to the one form %s; refuses %s |
| 23.4 | `integration/account-create`: refuses the %s "%s"; `unit/security/normalize`: refuses %s |
| 23.5 | `integration/login`: finds a person with a phone number of another country and a passport, in every way to type them; counts the failures of one number together, however it is typed; `integration/account-create`: refuses the same passport in another way to type it; the database refuses a number that no login can have; `integration/account-list`: finds a phone number of another country, whole or a part of it |
| 23.6 | `unit/security/hmac`: takes %s to %s, never more than it hides |
| 23.7 | `unit/security/normalize`: the numbers that were accepted before have the same form now; `unit/security/hmac`: matches the value of OpenSSL for %s |
| 23.8 | `integration/account-create`: warns about %s, and saves it after the confirmation with the codes in the audit entry; leaves no secrets in the output and the audit log |
| 23.9 | `unit/components/login-form`: asks once about an ID number of digits that are not 9, and then sends it; sends %s at once |
| 23.10 | `unit/components/login-form`: opens the number keyboard, and the one with letters only after the button; `e2e/other-numbers`: the button for letters is only on a phone |
| 23.11 | `integration/create-admin`: refuses %s and saves nothing |

Requirement 22 (many accounts at once, 2026-12-28):

| Criterion | Proof |
|---|---|
| 22.1 | `integration/account-create-many`: access: refuses a %s; the page: refuses a %s; refuses the role "%s"; `e2e/create-many`: admin pastes lines, corrects the wrong ones and creates all accounts |
| 22.2 | `unit/accounts/paste`: with %s; keeps a name with a comma or quotation marks; skips empty lines, and counts them |
| 22.3 | `unit/accounts/paste`: skips the names of the columns; never skips a person |
| 22.4 | `unit/accounts/paste`: gives the messages of the form for one account, all of them; without three columns is wrong |
| 22.5 | `unit/accounts/paste`: refuses every line with a repeated ID number; `unit/components/create-many-form`: names the other lines with the same number |
| 22.6 | `unit/components/create-many-form`: shows every line with its reasons, without sending anything; asks for a new preview after a change |
| 22.7 | `integration/account-create-many`: saves every %s with one audit entry each; saves nothing when the audit entries fail; refuses an admin who is deactivated while the request runs |
| 22.8 | `integration/account-create-many`: creates the right lines only, and says of the others nothing but that an ID number is taken; does not say that a phone number has an account |
| 22.9 | `unit/components/create-many-form`: keeps only the lines without an account, with their reasons; `e2e/create-many` |
| 22.10 | `integration/account-create-many`: creates nobody twice; works when two admins send the same people at once; looks again when another request took an ID number; `unit/components/create-many-form`: keeps the text without an answer |
| 22.11 | `unit/accounts/paste`: refuses an empty text and too many lines; `integration/account-create-many`: creates 300 at once, and refuses more |
| 22.12 | `integration/account-create-many`: leaves no secrets in the output, the answers and the audit log; `unit/components/create-many-form`: cannot put the text into an address; `e2e/create-many` checks every answer and address |
| 22.13 | `e2e/create-many`; `e2e/accessibility`: the preview of many accounts, with right and wrong lines |
| 22.14 | `unit/accounts/paste`: says where the first zero may be missing, and changes nothing; `unit/components/create-many-form`: marks the lines with a number of another form, and says where the first zero may be missing; `e2e/create-many` |
| 22.15 | `integration/account-create-many`: asks once for all lines and saves nothing before, then writes to each account only its own codes; asks again when the confirmation is for another warning, or is no fingerprint; does not ask about a line that is wrong anyway, and does not tell with a warning that an ID number is taken; `unit/components/create-many-form`: asks once for all lines, names them, and sends the same text again with the confirmation |
