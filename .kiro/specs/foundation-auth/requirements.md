# Requirements Document

## Introduction

This specification covers the foundational setup for الأكاديمية العلمية للعلوم الشرعية web application. It establishes the project structure, database foundation, Arabic RTL layout system, role-based authentication, account management, login protection, audit logging infrastructure, and initial seed data.

The foundation enables admin to create and manage user accounts (admin, teacher, student), lets users log in with their phone number and ID number only, without a password or activation code, protects against brute-force attacks, tracks security-relevant events, and provides the base Arabic RTL layout that all future features will inherit.

All roles (admin, teacher, student) can read and download books, though the book library itself is built in a separate specification.

This spec excludes class management, exam systems, grade calculations, and book libraries, which will be built in subsequent specifications.

## Glossary

| Term | Definition |
|------|------------|
| Admin | User with full system access; creates accounts, corrects data, views everything, reads and downloads books |
| Teacher | User who manages assigned offerings (attendance, exams, grading), reads and downloads books |
| Student | User who reads and downloads books, takes exams, views own grades and attendance |
| Phone number | Mobile number used as part of login; not unique (can be shared); normalized format |
| ID number | National identification number; unique per person; used with the phone number to log in, so it is treated as a secret |
| Deactivated account | Account removed from active use; cannot log in, but history preserved |
| Audit log | Immutable record of security-relevant events with timestamp, user, and IP |
| Session | Authenticated user state maintained server-side; fixed expiry (24 hours or 30 days) |
| Rate limiting | Protection mechanism that locks login attempts after repeated failures |
| Lock | A RateLimitLock record that blocks a phone + ID combination, a phone number, an ID number or an IP address for 15 minutes |
| Seed data | Initial database records created at system setup |

## Requirements

### Requirement 1: Project Initialization

**User Story:** As a developer, I need the Next.js project initialized with all required dependencies and configurations so that development can begin with the correct foundation.

#### Acceptance Criteria

1.1 THE system SHALL initialize a Next.js 16.5.3 project with TypeScript in strict mode, and require Node.js 24.15 or newer, but not 25, in package.json

1.2 THE system SHALL configure Prisma ORM with PostgreSQL 16+ connection

1.3 THE system SHALL establish the folder structure: src/app/, src/lib/, src/components/, prisma/, tests/unit/, tests/integration/, tests/e2e/. Shared types stay beside the code of their domain in src/lib/, so there is no src/types/

1.4 THE system SHALL include package.json with core dependencies: Next.js 16.5.3, TypeScript 7.1.2, Prisma 7.10.1 (with @prisma/adapter-pg), Tailwind CSS 4.3.5, Zod 4.6.7, Vitest 5.1.2, Playwright 1.66.1

1.5 THE system SHALL provide .env.example template with required environment variables: DATABASE_URL, HMAC_SECRET, TRUSTED_IP_HEADER, NODE_ENV, ADMIN_NAME, ADMIN_PHONE, ADMIN_ID_NUMBER

1.6 THE system SHALL configure tsconfig.json with strict mode and path aliases (@/ pointing to src/)

1.7 THE system SHALL configure Tailwind CSS with RTL support using logical properties

1.8 THE system SHALL include .gitignore excluding node_modules/, .next/, .env, .env.*, and build artifacts, but keeping .env.example

### Requirement 2: Database Schema Foundation

**User Story:** As a developer, I need the core database schema defined so that user accounts, sessions, and audit logs can be stored securely.

#### Acceptance Criteria

2.1 THE system SHALL define a User table with fields: id (UUID), fullName (string), phoneNumber (string normalized), idNumberHmac (string for lookup), idNumberLast4 (string), role (enum: ADMIN, TEACHER, STUDENT), createdAt, updatedAt, deactivatedAt (nullable). It SHALL NOT have a password column

2.2 THE system SHALL enforce a unique constraint on User.idNumberHmac

2.3 THE system SHALL create a compound index on (phoneNumber, idNumberHmac) for login lookup

2.4 (removed on 2026-12-27: the site has no passwords and no activation codes) THE database SHALL NOT have a table of activation codes

2.5 THE system SHALL define a Session table with fields: id (UUID), userId (FK to User, unique), tokenHash (string, unique), ipAddress (string nullable), expiresAt (DateTime), createdAt, rememberMe (boolean)

2.6 THE system SHALL define a LoginAttempt table with fields: id (UUID), phoneNumber (string), idNumberHmac (string), ipAddress (string nullable, the /64 network for IPv6), attemptedAt (DateTime), successful (boolean nullable, null while the attempt is still being checked)

2.7 THE system SHALL define an AuditLog table with fields: id (UUID), userId (FK to User, nullable), action (string), details (JSON), ipAddress (string nullable), createdAt (DateTime)

2.8 THE system SHALL create indexes on AuditLog: (userId, createdAt) and (createdAt)

2.9 THE system SHALL create indexes on LoginAttempt: (phoneNumber, attemptedAt), (phoneNumber, idNumberHmac, attemptedAt), (idNumberHmac, attemptedAt), (ipAddress, attemptedAt)

2.10 THE system SHALL store every moment as timestamptz, in UTC. Only calendar days and the clock times of lectures, which came with later specs, have no time zone (`date` and `time`): they mean the day and the clock in Hebron

2.11 THE system SHALL compute idNumberHmac using HMAC-SHA256 with a secret key from HMAC_SECRET environment variable

2.12 THE system SHALL block UPDATE, DELETE and TRUNCATE operations on the AuditLog table using database triggers that raise an error

2.13 THE system SHALL define a RateLimitLock table with fields: id (UUID), identifier (string, unique; a phone + ID combination, a phone number, an ID number as HMAC, or an IPv4 address or IPv6 /64 network), lockedUntil (DateTime), createdAt

2.14 THE system SHALL name database tables and columns in snake_case, mapped from the Prisma names with @@map and @map

### Requirement 3: Arabic RTL Layout Foundation

**User Story:** As a user, I need the entire interface displayed in Arabic with right-to-left layout so that I can navigate the system naturally.

#### Acceptance Criteria

3.1 THE system SHALL set dir="rtl" and lang="ar" on the HTML root element

3.2 THE system SHALL configure Tailwind CSS to use logical properties (ms/me/ps/pe/start/end)

3.3 THE system SHALL load an Arabic font family (IBM Plex Sans Arabic or Noto Sans Arabic) with proper fallbacks

3.4 THE system SHALL create a RootLayout component that wraps all pages with RTL configuration

3.5 THE system SHALL set line-height to 1.8 for Arabic text rendering

3.6 THE system SHALL ensure font files are preloaded to avoid FOUT (Flash of Unstyled Text)

3.7 THE system SHALL keep all UI text and error messages in src/lib/i18n/messages/ar.ts; server code SHALL return message keys, and the UI SHALL display the matching Arabic text

3.8 THE system SHALL give every page its own Arabic title in the tab of the browser, different for all pages that one person can open

3.9 THE system SHALL load no page in advance: a page comes from the database at the tap, so every link of the site uses the shared link of `src/components/ui/Link.tsx`, never `next/link` directly

3.10 WHEN a person opens another page, THE system SHALL show a line at the top of the screen at once, and after 8 seconds "الاتصال بطيء أو مقطوع. ستُفتح الصفحة عند وصولها"; WHEN the page does not arrive, THE system SHALL ask for it again until it is there or another page is asked for, and SHALL keep the open page as it is, with what was typed

3.11 WHEN a Server Action gets no answer within 30 seconds, THE page SHALL end the wait, keep what was typed, and show "لم يصل رد من الموقع، وقد يكون التغيير محفوظًا. تحقق من الاتصال وحاول مرة أخرى" for an action that changes something, or else "لم يصل رد من الموقع. تحقق من الاتصال وحاول مرة أخرى"; THE system SHALL never send a Server Action again by itself, because it may have been saved

3.12 UNTIL the code of a page has loaded, THE page SHALL let nobody tap or fill what needs this code, and SHALL show after 20 seconds "تأخر تحميل الصفحة، والأزرار لا تعمل قبل اكتماله. إذا طال الانتظار، فتحقق من الاتصال وأعد التحميل" with the link "إعادة تحميل الصفحة"; a form that works without the code, such as the login, SHALL stay usable

3.13 THE system SHALL let a person use every page with the keyboard alone and with a screen reader: the first stop of Tab on a page with the menu is "الانتقال إلى محتوى الصفحة"; a save, the result of a search or filter, and another page of a list are announced; an error belongs to its field, and after a refused save the focus is on the first wrong field; links and buttons with the same words on one page have names of their own; and the focus stays near when a button goes away or a dialog closes

### Requirement 4: Admin Account Creation

**User Story:** As an admin, I need to create user accounts for teachers, students and other admins so that they can access the system.

#### Acceptance Criteria

4.1 WHEN admin is authenticated, THE system SHALL provide a form to create a new account with fields: full name (Arabic), phone number, ID number, role (TEACHER, STUDENT or ADMIN), without a role chosen at the start

4.2 WHEN admin submits the create account form with valid data, THE system SHALL create a User record, and the user SHALL be able to log in immediately with the phone number and ID number

4.3 WHEN admin submits the create account form with an ID number that already exists, THE system SHALL reject the request with error message "رقم الهوية مستخدم بالفعل"

4.4 WHEN admin submits the create account form with invalid phone number format, THE system SHALL reject the request with error message "صيغة رقم الهاتف غير صحيحة. الرقم من دولة أخرى يُكتب مع + ورمز الدولة"

4.5 WHEN admin creates an account, THE system SHALL show that the account was created and that the user logs in with the phone number and ID number, without showing the ID number

4.6 WHEN admin creates an account, THE system SHALL record an audit log entry with action "account_created", or "admin_created" for a new admin, including the acting admin, the internal account ID, name and role (excluding ID number and phone)

4.7 THE system SHALL normalize phone numbers to format 05XXXXXXXX before storing, and a number of another country to the format of 23.2

4.8 THE system SHALL accept Arabic digits (٠-٩) and Persian digits (۰-۹) in phone and ID inputs and convert to Western digits (0-9)

4.9 THE system SHALL preserve leading zeros in ID numbers

4.10 THE system SHALL allow multiple accounts with the same phone number

4.11 (changed by the owner on 2026-12-28; before, no page could create an admin) THE form for one account SHALL be the only place of the site that creates an account with role ADMIN: only an active admin with a session SHALL be able to do it, checked in the same transaction as the new row. Every other page or action that creates accounts SHALL refuse the role ADMIN

4.12 WHEN admin submits the form with role ADMIN, THE system SHALL save nothing and show the warning W59 in the dialog of 23.1, together with W57 and W58, and save only after admin confirms with the button "إنشاء حساب مدير". THE server SHALL ask for this confirmation too, and a confirmation for another name or without all shown warnings SHALL NOT count

| Code | Situation | Warning text |
|------|-----------|--------------|
| W59 | The new account is an admin | سيكون حساب «{name}» حساب مدير. يستطيع صاحبه أن يرى كل شيء في الموقع ويغيّره، ومنه الحسابات والعلامات. لا يمكن حذف الحساب أو تغيير دوره لاحقًا، بل إلغاء تفعيله فقط. |

### Requirement 5: Account Deactivation

**User Story:** As an admin, I need to deactivate user accounts so that former teachers or students cannot access the system while preserving their academic history.

#### Acceptance Criteria

5.1 WHEN admin selects a user and chooses deactivate, THE system SHALL set the deactivatedAt timestamp on the User record

5.2 WHEN admin deactivates an account, THE system SHALL immediately delete all active sessions for that user

5.3 WHEN a user with deactivatedAt set attempts to log in after all credentials are verified, THE system SHALL reject the login with error message "الحساب غير نشط. تواصل مع الإدارة"

5.4 WHEN admin deactivates an account, THE system SHALL record an audit log entry with action "account_deactivated"

5.5 THE system SHALL preserve all historical data (grades, attendance, enrollments) for deactivated accounts

5.6 THE system SHALL allow admin to view deactivated accounts in a separate list

5.7 THE system SHALL prevent admin from deactivating their own account

5.8 THE system SHALL prevent admin from deactivating the last remaining admin account, including when two admins deactivate each other at the same time

5.9 THE system SHALL deactivate an account only through a Server Action submitted from a confirmation dialog; opening a page SHALL never change data

5.10 THE database SHALL refuse DELETE and TRUNCATE on the table of the accounts with a trigger, also for the role that owns the tables: an account is only deactivated, never deleted

### Requirement 6: Account Reactivation

**User Story:** As an admin, I need to reactivate deactivated accounts so that returning users can access the system again.

#### Acceptance Criteria

6.1 WHEN admin selects a deactivated user and chooses reactivate, THE system SHALL set deactivatedAt to null

6.2 WHEN admin reactivates an account, THE system SHALL record an audit log entry with action "account_reactivated"

6.3 THE system SHALL allow the reactivated user to log in with the same phone number and ID number

6.4 THE system SHALL reactivate an account only through a Server Action submitted from a confirmation dialog; opening a page SHALL never change data

### Requirement 7: Account Editing

**User Story:** As an admin, I need to edit user account details so that I can correct mistakes and keep information current.

#### Acceptance Criteria

7.1 WHEN admin edits a user's full name, THE system SHALL update the name and record an audit log entry with action "account_name_updated"

7.2 WHEN admin edits a user's phone number with a valid format, THE system SHALL normalize and update it and record an audit log entry with action "account_phone_updated"

7.3 WHEN admin edits a user's ID number, THE system SHALL validate uniqueness (via HMAC), compute new HMAC and last4, update the record, and record an audit log entry with action "account_id_updated"

7.4 THE system SHALL prevent editing a user's role through the edit form

7.5 WHEN admin changes the phone number or ID number of another user, THE system SHALL immediately delete all active sessions of that user, because these two numbers are the login; an admin who changes their own numbers stays logged in

7.6 WHEN admin saves the edit form without changing the phone number or ID number, THE system SHALL keep the sessions

7.7 WHEN another admin changed the name or phone number after the edit page was opened, and saving would overwrite that change, THE system SHALL save nothing and show "تغيّرت بيانات الحساب. حدّث الصفحة وحاول مرة أخرى"

7.8 WHEN the sessions of an admin end because the admin was deactivated or the numbers were changed, THE system SHALL also refuse the account changes of that admin that are still waiting, with the message of an expired session

### Requirement 8: Password Reset (removed)

Removed on 2026-12-27 by the owner: the site has no passwords, so there is nothing to reset. The numbers 8.1 to 8.6 are not used again. A person whose phone number or ID number is wrong or misused gets help with Requirement 7.

### Requirement 9: First Login and Password Setup (removed)

Removed on 2026-12-27 by the owner: the first login is the same as every other login (Requirement 10). There is no activation page and no activation code. The numbers 9.1 to 9.13 are not used again.

### Requirement 10: User Authentication

**User Story:** As a user, I need to log in with only my phone number and ID number so that I can access the system.

#### Acceptance Criteria

10.1 WHEN a user visits the login page, THE system SHALL display a form with only these fields: phone number, ID number and the "تذكرني" (remember me) checkbox

10.2 WHEN a user submits phone + ID, THE system SHALL normalize phone, compute ID HMAC, and look up the user by (phoneNumber, idNumberHmac)

10.3 WHEN the phone + ID belong to an active account, THE system SHALL create a session with 24-hour fixed expiry and let the user in immediately, also the first time, without any other step

10.4 WHEN the phone + ID belong to an active account and "remember me" is checked, THE system SHALL create a session with 30-day fixed expiry

10.5 WHEN a user submits a phone + ID that do not match any account, also when only one of the two is right, THE system SHALL reject the login with error message "بيانات الدخول غير صحيحة"

10.6 (removed on 2026-12-27: the site has no passwords and no activation codes)

10.7 WHEN the phone + ID belong to an account but deactivatedAt is set, THE system SHALL reject the login with error message "الحساب غير نشط. تواصل مع الإدارة"

10.8 WHEN login succeeds, THE system SHALL record a LoginAttempt with successful=true

10.9 WHEN login fails for any reason, including a deactivated account, THE system SHALL record a LoginAttempt with successful=false and idNumberHmac (computed from submitted ID even if no account matches)

10.10 WHEN login succeeds, THE system SHALL redirect admin to /admin/dashboard, teacher to /teacher/dashboard, student to /student/dashboard

10.11 THE system SHALL store session tokens in HTTP-only cookies with Secure flag in production and SameSite=Lax

10.12 THE system SHALL hash session tokens before storing in the database

10.13 THE system SHALL validate session expiry on every authenticated request

10.14 (removed on 2026-12-27: the site has no passwords and no activation codes) Arabic and Persian digits in the phone number and ID number are covered by 4.8, also at login

10.15 WHEN a user with a valid session opens the login page, THE system SHALL redirect to the dashboard of their role

### Requirement 11: Login Rate Limiting

**User Story:** As the system, I need to protect accounts from brute-force attacks so that unauthorized users cannot guess phone numbers or ID numbers.

#### Acceptance Criteria

11.1 WHEN the fifth failed attempt within 15 minutes is recorded for a phone + ID combination, THE system SHALL create a lock that ends 15 minutes after that failure, and reject subsequent attempts with error message "بيانات الدخول غير صحيحة. حاول مرة أخرى بعد 15 دقيقة"

11.2 WHEN 15 minutes have passed since the failure that created a lock, THE system SHALL allow attempts to resume

11.3 WHEN a login succeeds, THE system SHALL clear all failed attempts and the lock for that phone + ID combination

11.4 WHEN the twentieth failed attempt within 15 minutes is recorded for a phone number (regardless of ID), THE system SHALL lock that phone for 15 minutes and reject subsequent attempts with the same lockout message as 11.1

11.5 WHEN the two hundredth failed attempt within 15 minutes is recorded for an IP address, THE system SHALL lock that IP for 15 minutes and reject subsequent attempts with the same lockout message as 11.1

11.6 WHEN a lock is created, THE system SHALL record one audit log entry with action "login_rate_limited"; requests blocked by an existing lock SHALL NOT add entries

11.7 THE system SHALL count only failed attempts from the last 15 minutes, and attempts still being checked that started in the last minute, for each rate limit type; blocked requests SHALL NOT be counted. WHEN an older attempt gets its result later, that result SHALL count like any other

11.8 THE system SHALL use one message for wrong credentials and one message for all four lock types, each the same whether or not the account exists, to prevent account enumeration

11.9 THE system SHALL check the locks and count each attempt in one atomic step before looking up the account, so that parallel requests cannot exceed a limit

11.10 WHEN the trusted IP address is missing or is not one valid IP address in production, THE system SHALL skip only the IP limit, keep the phone + ID, phone and ID number limits, and log a configuration error

11.11 WHEN no lock exists and the failed attempts are below every limit, but failed attempts and attempts still being checked together reach one, THE system SHALL wait up to 3 seconds for a free place, without holding a database connection, and then reject the attempt with error message "الموقع مشغول الآن. حاول مرة أخرى بعد لحظات", the same whether or not the account exists; the account SHALL NOT be looked up, and nothing SHALL be recorded

11.12 THE system SHALL count and lock IPv6 addresses by their /64 network, because one visitor owns a whole /64; IPv4 addresses, and IPv4 addresses written as IPv6, SHALL be counted one by one, and the audit log SHALL keep the full address

11.13 WHEN the twentieth failed attempt within 15 minutes is recorded for an ID number (regardless of phone), THE system SHALL lock that ID number for 15 minutes and reject subsequent attempts with the same lockout message as 11.1, so that someone who knows an ID number cannot try many phone numbers. The lock record and the audit log SHALL NOT contain the ID number; the audit log SHALL NOT contain its HMAC

### Requirement 12: Session Management

**User Story:** As a logged-in user, I need my session to remain active for a fixed period so that my account stays secure.

#### Acceptance Criteria

12.1 WHEN a user performs any authenticated action, THE system SHALL validate the session token and expiry

12.2 WHEN a session token is invalid or expired, THE system SHALL redirect to the login page with message "انتهت صلاحية الجلسة. سجّل الدخول مرة أخرى"

12.3 WHEN a user clicks the logout button, THE system SHALL delete the session record, clear the session cookie, and redirect to the login page

12.4 THE system SHALL allow a user to have only one active session at a time, enforced by a unique constraint on Session.userId

12.5 WHEN a user logs in with an existing active session, THE system SHALL delete the old session and create a new one

12.6 THE system SHALL store session creation IP address in the Session table

12.7 THE system SHALL provide a logout button visible on all authenticated pages in the navigation, except the page of a running exam: one wrong tap there would end the session during the exam

12.8 THE system SHALL reject the session of a deactivated user on every authenticated request

12.9 WHEN a user logs out, THE system SHALL also delete the saved search text of the accounts page from the browser, because it can be a phone number

### Requirement 13: ID Number Security

**User Story:** As the system, I need to protect ID numbers from exposure so that user privacy is maintained.

#### Acceptance Criteria

13.1 THE system SHALL display only the last 4 digits of ID numbers in all UI as ****1234, and only the last 3 characters of an ID number with 6 or 7 (23.6)

13.2 THE system SHALL never include full ID numbers or idNumberHmac in API responses

13.3 THE system SHALL never log ID numbers or HMAC values in application logs, error messages, or audit logs

13.4 THE system SHALL compute idNumberHmac using HMAC-SHA256(HMAC_SECRET, idNumber) for uniqueness checks and login lookup

13.5 THE system SHALL store the last 4 digits separately in idNumberLast4 for display purposes

13.6 THE system SHALL validate ID number format (9 digits, leading zeros preserved, or the other form of 23.3) before processing, and reject any other value with error message "رقم الهوية 9 أرقام. رقم جواز السفر أو هوية من دولة أخرى: من 6 إلى 20 خانة، أرقام وحروف إنجليزية فقط"

13.7 THE system SHALL document that HMAC_SECRET must be backed up securely and never changed, because changing it breaks login for every user

13.8 THE system SHALL refuse a name that contains 7 or more digits in a row, also with spaces or dashes between them, or a phone number of another country or a passport number (`hideNumbers()`, 21.5 of `academic-structure`), because a name is shown in lists and saved in the audit log, and could hold an ID or phone number typed in the wrong field. Before the check and before saving, THE system SHALL take every sign without a shape out of a name (marks of direction, empty signs and others; the two joiners that Arabic and Persian names need stay inside a word, and count like a space between digits), so a name that consists only of such signs is refused (`normalizeName()`, since 2026-12-28)

### Requirement 14: Audit Log Foundation

**User Story:** As an admin, I need security-relevant events recorded so that I can investigate suspicious activity.

#### Acceptance Criteria

14.1 THE system SHALL provide a recordAuditLog function accepting: database transaction, userId (nullable), action, details, ipAddress (nullable)

14.2 WHEN an account is created, THE system SHALL record an audit log with action "account_created", and for an admin "admin_created" (4.6, 16.4) or "system_initialized" (15.5)

14.3 WHEN an account is deactivated, THE system SHALL record an audit log with action "account_deactivated"

14.4 WHEN an account is reactivated, THE system SHALL record an audit log with action "account_reactivated"

14.5 WHEN account name is updated, THE system SHALL record an audit log with action "account_name_updated"

14.6 WHEN account phone is updated, THE system SHALL record an audit log with action "account_phone_updated"

14.7 WHEN account ID is updated, THE system SHALL record an audit log with action "account_id_updated"

14.8 (removed on 2026-12-27: the site has no passwords and no activation codes)

14.9 (removed on 2026-12-27: the site has no passwords and no activation codes)

14.10 WHEN login rate limiting triggers, THE system SHALL record an audit log with action "login_rate_limited"

14.11 WHEN a login attempt fails, THE system SHALL record an audit log with action "login_failed"

14.12 THE system SHALL enforce audit log immutability with database triggers that make UPDATE, DELETE and TRUNCATE fail with an error

14.13 THE system SHALL capture the user's IP address with each audit log entry, or null when no trusted IP address is available (including command-line scripts)

14.14 THE system SHALL allow userId to be null for events before authentication

14.15 THE system SHALL never store ID numbers or HMAC secrets in audit log details

14.16 THE system SHALL write each audit log entry in the same database transaction as the change it records, so that both are saved or neither is

### Requirement 15: Database Seed Data

**User Story:** As a developer, I need initial data seeded into the database so that the system can be tested immediately after setup.

#### Acceptance Criteria

15.1 WHEN the production seed script runs, THE system SHALL read ADMIN_NAME, ADMIN_PHONE, and ADMIN_ID_NUMBER from environment variables, create one admin account with role ADMIN, and print to the terminal that the admin can log in with the phone number and ID number, without printing either value

(Since 2026-12-28 this script is only for the computer of a developer. On the real server the command of Requirement 16 creates the first admin, so that no ID number stands in a file.)

15.2 (removed on 2026-12-27: the site has no passwords and no activation codes)

15.3 WHEN the production seed script runs, THE system SHALL validate that ADMIN_NAME, ADMIN_PHONE, and ADMIN_ID_NUMBER are present and valid

15.4 WHEN the production seed script runs, THE system SHALL prevent execution if any admin accounts already exist

15.5 WHEN the production seed script runs, THE system SHALL record an audit log entry with action "system_initialized"

15.6 THE system SHALL provide a separate development seed script that creates test accounts: one admin, two teachers, and three students with known credentials

15.7 WHEN the development seed script runs in a production environment (NODE_ENV=production), THE system SHALL refuse to execute and show error "Development seed cannot run in production"; it SHALL also refuse a database on another computer, and every database except alakademia_dev and those whose names start with alakademia_test

### Requirement 16: Admin Creation Command

**User Story:** As a system administrator, I need to create the first admin and additional admin accounts securely, so that an empty site gets its admin and nobody is locked out when no admin can log in.

#### Acceptance Criteria

16.1 THE system SHALL provide a server-side command script (e.g., npm run create-admin) that accepts name, phone, and ID as arguments, and asks for every value that was not given as an argument. The documented way is `npm run create-admin` without arguments, because arguments stay in npm logs and the shell history and show in the process list; arguments are for scripts. WHEN the input ends before every value is given, or a value is invalid, THE system SHALL save nothing and exit with an error that does not repeat the value

16.2 WHEN the create-admin command runs, THE system SHALL create an admin account with role ADMIN that can log in immediately

16.3 WHEN the create-admin command runs, THE system SHALL print that the admin can log in with the phone number and ID number, without printing either value

16.4 WHEN the create-admin command runs, THE system SHALL record an audit log entry without a user, with action "system_initialized" for the first admin and "admin_created" for every other one

16.5 (changed on 2026-12-28) THE site SHALL have no page or action that uses this command or creates an admin without a logged-in admin; how an admin creates another one is in 4.11 and 4.12

16.6 BEFORE it asks for a value, THE create-admin command SHALL show the name of the database and whether it creates the first admin or another one, and ask to type this name (for scripts: `--database=`). WHEN the name is another one, THE command SHALL ask nothing more, save nothing and exit with an error

16.7 WHEN the site has no admin, also no deactivated one, THE create-admin command SHALL create the first admin. WHEN two commands do this at the same moment, THE system SHALL save exactly one first admin and refuse the other

### Requirement 17: Authorization Enforcement

**User Story:** As the system, I need to enforce role-based access control on every request so that users can only access permitted resources.

#### Acceptance Criteria

17.1 THE system SHALL provide a requireAuth helper that validates the session, rejects deactivated users, and returns the authenticated user

17.2 THE system SHALL provide a requireRole helper that accepts allowed roles and throws an error if the user's role is not permitted

17.3 WHEN an unauthenticated user accesses a protected page, THE system SHALL redirect to /login

17.4 WHEN an authenticated user accesses a page without the required role, THE system SHALL show error "ليس لديك صلاحية للوصول إلى هذه الصفحة" on the page `/403`, with the status 403 and the navigation of the role

17.5 THE system SHALL check authorization on the server in every page component before rendering

17.6 THE system SHALL check authorization in every Server Action before executing business logic

17.7 THE system SHALL check authorization in every API route handler before processing the request

17.8 THE system SHALL send a Content-Security-Policy with every page, redirect and error page, with at least: default-src 'self', object-src 'none', base-uri 'self', form-action 'self' and frame-ancestors 'none'

17.9 THE Content-Security-Policy SHALL allow only scripts with a random nonce that is new for each request; in production it SHALL NOT contain 'unsafe-inline' or 'unsafe-eval'

17.10 THE system SHALL send with every response, also of files: X-Content-Type-Options: nosniff, Referrer-Policy: same-origin, and a Permissions-Policy that turns off camera, microphone, location and payment; it SHALL NOT send X-Powered-By

17.11 WHEN the site runs in production, THE system SHALL send Strict-Transport-Security with a max-age of one year; in development it SHALL NOT send it

17.12 THE system SHALL send Cache-Control: no-store with every page, redirect, error page, Server Action answer and API route answer, so that no cache keeps personal data

17.13 WHEN a Server Action is called with an Origin header of another site, THE system SHALL refuse the request before the action runs

17.14 THE code sent to the browser SHALL NOT contain secrets, HMAC values, database code or other server-only code

17.15 WHEN a page does not exist, THE system SHALL show the message "الصفحة غير موجودة" with a link to the start page; WHEN a page fails, it SHALL show "تعذّر فتح الصفحة" with a button to try again and a link to the start page, and no details of the error, also when the layout itself fails. A person who is logged in SHALL also see the navigation on the page for an address without a page. WHEN Next.js itself refuses an address that it cannot read, such as `/admin/classes/%FF`, THE answer SHALL be in Arabic too, with the status 400

17.16 WHEN an unexpected error happens in a page, a Server Action, an API route or any other code of the production server, THE server log SHALL contain its name, its code, where it happened in the code and the route, and SHALL NOT contain its message or its other properties, because they can contain values of a query

### Requirement 18: Environment Configuration

**User Story:** As a developer, I need environment-specific configuration so that the system behaves correctly in development, staging, and production.

#### Acceptance Criteria

18.1 THE system SHALL load configuration from environment variables using Zod validation

18.2 THE system SHALL require DATABASE_URL in all environments

18.3 THE system SHALL require HMAC_SECRET with minimum 32 characters

18.4 THE system SHALL require ADMIN_NAME, ADMIN_PHONE, and ADMIN_ID_NUMBER only for the production seed script; the application SHALL start without them

18.5 THE system SHALL default NODE_ENV to "development" if not set

18.6 THE system SHALL validate environment variables at startup and refuse to start if invalid

18.7 THE system SHALL provide clear error messages for missing or invalid environment variables

18.8 THE system SHALL store times in UTC and display in Asia/Hebron timezone (default)

18.9 THE system SHALL read the client IP address only from the header named in TRUSTED_IP_HEADER; WHEN that setting or header is missing in production, requirement 11.10 applies

### Requirement 19: Account Listing and Search

**User Story:** As an admin, I need to view, search, and filter user accounts so that I can manage them efficiently.

#### Acceptance Criteria

19.1 WHEN admin accesses the accounts page, THE system SHALL display a paginated list (20 per page) of users with: full name, masked ID number (****1234), phone number, role, status (active/deactivated)

19.2 THE system SHALL sort accounts by role (ADMIN first, then TEACHER, then STUDENT) and creation date descending

19.3 THE system SHALL provide a search box that filters accounts by full name or phone number (partial match, case-insensitive). The name is found in every spelling: tashkeel, tatweel, invisible signs and extra spaces do not count, and أ إ آ ٱ are ا, ى and ئ are ي, ؤ is و, ة is ه, and 0123 is ٠١٢٣. Every other search by name in the site follows the same rule

19.4 THE system SHALL allow admin to filter accounts by role using a dropdown

19.5 THE system SHALL allow admin to filter accounts by status (active/deactivated) using a dropdown

19.6 THE system SHALL prevent non-admin users from accessing the accounts page

19.7 THE system SHALL display deactivated accounts with a visual indicator (e.g., grayed out or badge)

19.8 THE system SHALL provide pagination controls (previous, next, page numbers)

19.9 WHERE the window is at least 64rem wide, THE page SHALL show the accounts of 19.1 as a table with a head for each column (الاسم الكامل, الدور, رقم الهاتف, رقم الهوية, الحالة, الإجراءات) and the name as the head of each row; on a smaller window it SHALL show them as cards. Order, search, filters, pages and actions SHALL be the same in both

### Requirement 20: Role Dashboards

**User Story:** As a user, I need a dashboard appropriate to my role so that I can access relevant features.

#### Acceptance Criteria

20.1 WHEN an admin logs in successfully, THE system SHALL redirect to /admin/dashboard

20.2 WHEN a teacher logs in successfully, THE system SHALL redirect to /teacher/dashboard

20.3 WHEN a student logs in successfully, THE system SHALL redirect to /student/dashboard

20.4 THE admin dashboard SHALL display: a welcome message, a link to account management, the links and lists that later specs add, and a logout button

20.5 THE teacher dashboard SHALL display: a welcome message, the links and lists that later specs add, and a logout button

20.6 THE student dashboard SHALL display: a welcome message, the links and lists that later specs add, and a logout button

20.7 THE system SHALL enforce authorization on each dashboard page so that only the correct role can access it

20.8 THE admin dashboard SHALL show at the top, under "ما ينتظرك الآن", the alarm of `security-operations` 5.5 and each number above zero of the makeup requests (QE 11.9), the exams that need follow-up (QE 13.2), the three lists of GR 13.6 and the students waiting for a class (AS 18.1), each with a link to its list, or "لا شيء ينتظرك الآن"; below it all links SHALL stay, in named groups, with their numbers

20.9 THE teacher dashboard SHALL show at the top the lectures of today as on "محاضراتي" (LA 9.1), or the next one that takes place on a day without one; then, only when there are any, under "ما ينتظرك الآن", the drafts of QE 13.2 that have a start, and each offering in which the final exam or the semester is over and students have neither an activities grade nor a final grade, with their number, without those who came by a transfer; then the links. Only offerings with an open assignment SHALL count

20.10 THE student dashboard SHALL show at the top the running exam (ET 1.6), the exams that the student can start now, the next exam, and the lectures of today that have not ended or the next one that takes place, as on the own lists (ET 1.1, LA 10.1); then the links. It SHALL NOT show a result or a grade

20.11 WHERE the window is at least 64rem wide, THE header SHALL also link, after the links that a phone has in its bar: for admin المحاضرات, الامتحانات, المواد and الكتب; for a teacher بنك الأسئلة and كتبي; for a student موادي الحالية and كتبي. THE header SHALL mark the open page and the page above it, and the bar of a phone SHALL stay as it is, with at most five links

20.12 WHEN a teacher has no open assignment, or a student has no current subject, and nothing else stands at the top of the dashboard, THE dashboard SHALL say so there, with who does the next step

### Requirement 21: Phone Number Formats

**User Story:** As the system, I need to accept and normalize various phone number formats so that users can enter their numbers naturally.

#### Acceptance Criteria

21.1 THE system SHALL accept phone numbers in formats: 05XXXXXXXX, 9705XXXXXXXX, +9705XXXXXXXX, 009705XXXXXXXX, 9725XXXXXXXX, +9725XXXXXXXX, 009725XXXXXXXX, with optional spaces and dashes anywhere

21.2 THE system SHALL normalize all formats of 21.1 to 05XXXXXXXX before storing by removing spaces/dashes and converting country codes

21.3 THE system SHALL accept Arabic digits (٠-٩) and Persian digits (۰-۹) in input and convert them to Western digits (0-9) before processing

21.4 THE system SHALL validate that the normalized phone number is exactly 10 digits starting with 05, or a number of another country (23.2)

21.5 WHEN a phone number does not match any accepted format, THE system SHALL reject with error "صيغة رقم الهاتف غير صحيحة. الرقم من دولة أخرى يُكتب مع + ورمز الدولة"

### Requirement 22: Creating Many Accounts

Decided by the owner on 2026-12-28.

**User Story:** As an admin, I need to create the accounts of many students or teachers from the lines of a spreadsheet, so that the start of a year does not take hours.

#### Acceptance Criteria

22.1 THE accounts page SHALL have a link to a page with one field for pasted lines and one role (TEACHER or STUDENT, never ADMIN) for all of them; only an active admin SHALL open the page or send it

22.2 THE system SHALL read each line as full name, phone number and ID number, separated by tabs, or by commas (, or ،) when the line has no tab. Without tabs, the last two parts SHALL be the numbers, so a name may have a comma. Windows line ends, spaces and direction marks around a value, quotation marks around a whole value, and empty columns at the end SHALL change nothing; empty lines SHALL be skipped

22.3 WHEN the first line has the names of the columns, THE system SHALL skip it and say so

22.4 THE system SHALL check every line alone with the functions of Requirement 4, so that a value has the same rules and messages as in the form for one account; a line without three columns SHALL have its own message

22.5 WHEN one ID number is in several lines, THE system SHALL refuse all of them and name the other lines, because the site cannot know which one is right. WHEN one phone number is in several lines, THE system SHALL show a note only (4.10)

22.6 WHEN admin asks for the preview, THE system SHALL show the number of right and wrong lines and every line with its number, each wrong line with all its reasons. Lines that give a warning of 23.1 SHALL have their own group, each with the text of the warning and the phone number as it will be saved. The preview SHALL be made in the browser: nothing is sent or saved. WHEN the text or the role changes after it, THE system SHALL ask for a new preview before the creation

22.7 WHEN admin confirms, THE system SHALL check the text again on the server, create all right lines in one transaction, and record one audit entry "account_created" for each, as 4.6 says

22.8 WHEN an ID number already has an account, THE system SHALL not create this line and give the message of 4.3. THE system SHALL say this only in the answer to the creation, never in the preview, and never for a line that is wrong for another reason: otherwise a list of guesses would show whole ID numbers without a trace. It SHALL never say that a phone number has an account

22.9 AFTER the creation, THE system SHALL show how many accounts were created, and keep in the field only the lines without an account, with their reasons, so that admin can correct and send only these

22.10 WHEN the same text arrives twice, also at the same moment, THE system SHALL create each account once. WHEN no answer arrives, THE system SHALL keep the text, say that the accounts may exist and that a second try creates nothing twice, and say after the second try that a line with a taken ID number may have got its account in the first one. WHEN the text did not leave the device, THE system SHALL say only that there is no connection

22.11 THE system SHALL refuse more than 300 accounts or 60,000 characters at once, in the browser and on the server, with nothing created; no line longer than 1,000 characters SHALL reach the check of the name, which is slow with a long text

22.12 THE pasted text SHALL reach the server only in the body of the Server Action. It SHALL never be in an address, a cookie, a draft, a log, an audit entry, an error or an answer: the answer has only numbers of lines

22.13 THE page SHALL work at 360 px without sideways scrolling, with the keyboard and with a screen reader: the result of the preview and of the creation gets the focus, and each reason belongs to its line

22.14 WHEN a phone number has its usual form only with one 0 in front, or an ID number only with one to three zeros in front, THE system SHALL say at this line "قد يكون الصفر الأول في رقم الهاتف ناقصًا، لأن برامج الجداول تحذفه. قارن الرقم بالأصل." or "قد يكون الصفر الأول في رقم الهوية ناقصًا، لأن برامج الجداول تحذفه. قارن الرقم بالأصل.", and name these lines in the result of the preview and in the dialog of 22.15. It SHALL never add the zero itself, because an ID number with 6 to 8 digits can also be right

22.15 WHEN right lines give a warning of 23.1, THE system SHALL create nothing, show each warning once in one dialog with the numbers of its lines, and create all right lines after admin chooses "متابعة". Each audit entry SHALL have only the codes of its own account (23.8). The warnings SHALL depend on the text alone, never on the accounts that exist (22.8)

### Requirement 23: Numbers of Another Form

**User Story:** As an admin, I need to create an account for a person with a phone number of another country or with a passport, so that this person can study too.

Decided by the owner on 2026-12-28.

#### Acceptance Criteria

23.1 WHEN admin saves a new account, or a new number of an account, with a phone number that does not start with 05 (W57) or an ID number that is not 9 digits (W58), THE system SHALL save nothing, show the warnings in one dialog, and save after admin chooses "متابعة". A number that does not change SHALL give no warning

| Code | Situation | Warning text |
|------|-----------|--------------|
| W57 | A phone number of another country | رقم الهاتف لا يبدأ بـ 05، فهو من دولة أخرى. سيكتبه صاحب الحساب عند كل دخول مع + ورمز الدولة. |
| W58 | An ID number that is not 9 digits | رقم الهوية ليس 9 أرقام. تابع فقط إذا كان رقم جواز سفر أو هوية من دولة أخرى، وراجعه جيدًا: سيكتبه صاحب الحساب عند كل دخول. |

23.2 THE system SHALL accept a phone number of another country only with + and the country code: 8 to 15 digits, the first not 0. Its one form is + and the digits. With the country codes 970 and 972 only the numbers of 21.1 SHALL be accepted, so that one phone never has two forms

23.3 THE system SHALL accept an ID number of 6 to 20 digits and Latin letters. Its one form has capital letters and nothing between them. Another letter or sign SHALL be refused, never left out

23.4 WHEN an ID number has less than 6 characters, THE system SHALL refuse it, also for admin and without a way to continue, because it is the secret of the account

23.5 THE system SHALL use the same form when it saves a number, at the login, for the limits of Requirement 11, for the uniqueness and in the search of admin. Spaces, dashes, dots, slashes, brackets and signs without a shape SHALL not count, and small letters SHALL be the same as capital letters

23.6 THE system SHALL never store or show more characters of an ID number than it hides: the last 4 of 8 or more, and the last 3 of 6 or 7

23.7 THE form and the value of idNumberHmac of every number that was accepted before SHALL stay the same, so that every saved account can log in

23.8 WHEN a change is saved after W57 or W58, THE system SHALL write the codes into its audit entry (`account_created`, `account_phone_updated` or `account_id_updated`), and SHALL NOT write the number or its length

23.9 WHEN a person sends the login form with an ID number that has only digits, but not 9, THE browser SHALL first ask to look at it again, "رقم الهوية يتكون عادةً من 9 أرقام. راجعه، وإذا كان صحيحًا فاضغط «تسجيل الدخول» مرة أخرى", and send the same number the second time. So a forgotten digit is not a failed attempt. The text depends only on what was typed, not on any account

23.10 THE field of the ID number SHALL open the number keyboard on a phone, and SHALL have the button "الرقم فيه حروف" below it, which opens the keyboard with letters

23.11 THE commands `create-admin` and `seed:prod` SHALL accept only the usual numbers (05XXXXXXXX and 9 digits), because they show no warning
