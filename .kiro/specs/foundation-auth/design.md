# Design Document

## Overview

The foundation-auth system establishes the core infrastructure for الأكاديمية العلمية للعلوم الشرعية web application. It provides project initialization with Next.js 16, database schema with Prisma and PostgreSQL, Arabic RTL layout foundation, login with phone number and ID number, account management, rate limiting, session management, and audit logging.

The system uses four rate limits to protect against brute-force attacks while accommodating shared phones and networks common in educational settings. ID numbers are secured using HMAC-SHA256 for lookup and uniqueness, with only the last 4 digits stored separately for display.

There is one login flow for every role: phone number and ID number, also the first time. There is no password, no activation code and no other step. The project owner decided this on 2026-12-27; it replaced passwords and activation codes, which were built before.

### Key Technical Decisions

1. **Next.js 16.5.3** with App Router for server components and built-in security
2. **Prisma 7.10.1** with PostgreSQL 16 for type-safe database access
3. **HMAC-SHA256** for ID number lookup (deterministic, enables uniqueness constraint)
4. **Fixed session expiry** (24 hours or 30 days) rather than sliding windows
5. **Database-level immutability** for audit logs (using triggers that raise an error)

## Glossary

| Term | Meaning |
|------|---------|
| HMAC-SHA256 | Hash-based Message Authentication Code using SHA-256; produces deterministic hash for a given input and secret |
| Session token | Cryptographically random identifier for an authenticated session; hashed before storage |
| Rate limiting window | 15-minute sliding window for counting failed login attempts |
| Compound index | Database index on multiple columns for efficient lookup by combination |

## Architecture

### Technology Stack

| Component | Package | Version | Purpose |
|-----------|---------|---------|---------|
| Framework | next | 16.5.3 | App Router, Server Components, Server Actions |
| Language | typescript | 7.1.2 | Type safety, strict mode |
| Database | postgresql | 16+ | Relational data, constraints, indexes |
| ORM (client) | @prisma/client | 7.10.1 | Type-safe database access |
| ORM (database driver) | @prisma/adapter-pg | 7.10.1 | PostgreSQL connection, required by Prisma 7 |
| ORM (CLI) | prisma | 7.10.1 | Migrations and schema management |
| Styling | tailwindcss, @tailwindcss/postcss | 4.3.5 | RTL-aware utility CSS |
| Validation | zod | 4.6.7 | Runtime type validation |
| Unit tests | vitest | 5.1.2 | Fast unit test runner |
| E2E tests | @playwright/test | 1.66.1 | Browser automation |

**Node.js requirement:** 24.15 or newer, set in package.json as `"engines": { "node": "^24.15.0 || >=26.0.0" }`. Before 24.15, `jsdom` 31.3.0 of the tests is not supported, and with Node.js 25 neither `jsdom` nor Vitest 5.1.2.

**Version selection rationale:**
- Next.js 16.5.3: Latest stable patch (avoids critical vulnerability in 15.x)
- Prisma 7.10.1: Approved 7.x version, the same for the client, CLI and adapter. `overrides` in package.json pins patched versions of two packages the CLI uses, `effect` 3.22.6 and `mysql2` 3.27.0. Remove them when a newer Prisma no longer needs them
- TypeScript 7.1.2: Latest stable with full Next.js 16 support
- Tailwind 4.3.5: Native RTL support, improved logical properties; configured in `globals.css`, so no `tailwind.config.ts`

### Project Structure

```
alakademia-al3lmeya/
├── src/
│   ├── app/                    # Next.js App Router pages
│   │   ├── login/
│   │   │   └── page.tsx
│   │   ├── 403/
│   │   │   └── page.tsx        # Unauthorized access page
│   │   ├── actions/            # Server Actions
│   │   │   ├── auth.ts         # Login, logout
│   │   │   └── account-management.ts # Create, edit, deactivate, reactivate
│   │   ├── admin/
│   │   │   ├── dashboard/
│   │   │   │   └── page.tsx
│   │   │   └── accounts/
│   │   │       ├── page.tsx    # Account list with search
│   │   │       ├── create/
│   │   │       │   └── page.tsx
│   │   │       └── [id]/
│   │   │           └── edit/
│   │   │               └── page.tsx
│   │   ├── teacher/
│   │   │   └── dashboard/
│   │   │       └── page.tsx
│   │   ├── student/
│   │   │   └── dashboard/
│   │   │       └── page.tsx
│   │   ├── global-not-found.tsx # The 404 page for an address without a page
│   │   ├── not-found.tsx       # The 404 page for notFound() in a page
│   │   ├── error.tsx           # Shown when a page fails
│   │   ├── globals.css         # Tailwind import and theme
│   │   └── layout.tsx          # Root layout with RTL setup
│   │
│   ├── proxy.ts                # Content-Security-Policy with a nonce for each request
│   │
│   ├── lib/
│   │   ├── auth/
│   │   │   ├── index.ts        # Public API
│   │   │   ├── session.ts      # Session management
│   │   │   ├── login-user.ts   # The login flow
│   │   │   ├── form-rules.ts   # Rules of the form fields, for the browser and the server
│   │   │   ├── rate-limit.ts   # Rate limiting logic
│   │   │   └── permissions.ts  # Authorization helpers
│   │   ├── db/
│   │   │   ├── index.ts        # Prisma client singleton
│   │   │   └── queries/
│   │   │       ├── users.ts
│   │   │       ├── sessions.ts
│   │   │       ├── rate-limits.ts
│   │   │       └── audit-logs.ts
│   │   ├── security/
│   │   │   ├── index.ts        # Public API
│   │   │   ├── hmac.ts         # ID number HMAC computation
│   │   │   ├── normalize.ts    # Phone and ID number normalization
│   │   │   ├── ip.ts           # Trusted client IP address
│   │   │   └── log-error.ts    # Keeps the details of errors out of the log
│   │   ├── accounts/           # Account list, create, edit, deactivate, reactivate
│   │   ├── audit/
│   │   │   └── index.ts        # Audit logging
│   │   ├── config/
│   │   │   └── env.ts          # Environment validation
│   │   └── i18n/
│   │       └── messages/
│   │           └── ar.ts       # All Arabic UI text and error messages
│   │
│   ├── components/
│   │   ├── ui/                 # Shared UI components
│   │   │   ├── Button.tsx
│   │   │   ├── Input.tsx
│   │   │   ├── ErrorMessage.tsx
│   │   │   ├── ButtonLink.tsx
│   │   │   ├── Select.tsx, Pagination.tsx, StatusBadge.tsx
│   │   │   ├── ConfirmDialog.tsx
│   │   │   └── ...             # The later ones: see "Shared UI Parts"
│   │   ├── connection/         # Slow or lost connection: patient-fetch.ts, WaitSign.tsx, moves.ts
│   │   ├── auth/
│   │   │   └── LoginForm.tsx
│   │   ├── accounts/
│   │   │   ├── AccountFilters.tsx
│   │   │   ├── AccountList.tsx
│   │   │   ├── AccountActions.tsx # Deactivate and reactivate buttons
│   │   │   ├── CreateAccountForm.tsx, EditAccountForm.tsx
│   │   │   ├── use-account-form.ts # Browser checks, errors and focus of both forms
│   │   │   └── send.ts         # A lost connection gives an error message, not a crash
│   │   └── layout/
│   │       ├── Navigation.tsx
│   │       ├── NavLink.tsx     # Marks the current page
│   │       └── LogoutButton.tsx
│   │
│   ├── generated/prisma/       # Generated Prisma client (not committed)
│   │
│   └── types/
│       ├── auth.ts
│       └── user.ts
│
├── prisma/
│   ├── schema.prisma
│   ├── migrations/
│   └── seed.ts
│
├── tests/
│   ├── unit/
│   │   └── security/
│   │       ├── hmac.test.ts
│   │       └── normalize.test.ts
│   ├── integration/
│   │   ├── login.test.ts
│   │   ├── rate-limit.test.ts
│   │   ├── audit-log.test.ts
│   │   ├── permissions.test.ts
│   │   └── account-management.test.ts
│   └── e2e/
│       ├── login-flow.spec.ts
│       ├── account-management.spec.ts
│       └── arabic-rtl.spec.ts
│
├── scripts/
│   ├── create-admin.ts
│   └── dev-seed.ts
│
├── .env.example
├── package.json
├── tsconfig.json
├── prisma.config.ts            # Prisma CLI connection
├── postcss.config.mjs          # Tailwind 4 plugin
└── next.config.ts
```

## Data Models

### Prisma Schema

```prisma
// prisma/schema.prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

datasource db {
  provider = "postgresql"
}

enum Role {
  ADMIN
  TEACHER
  STUDENT
}

model User {
  id              String           @id @default(uuid()) @db.Uuid
  fullName        String           @map("full_name")
  phoneNumber     String           @map("phone_number") // Normalized to 05XXXXXXXX
  idNumberHmac    String           @map("id_number_hmac") @unique
  idNumberLast4   String           @map("id_number_last4") // For display only
  role            Role
  createdAt       DateTime         @map("created_at") @default(now()) @db.Timestamptz(3)
  updatedAt       DateTime         @map("updated_at") @updatedAt @db.Timestamptz(3)
  deactivatedAt   DateTime?        @map("deactivated_at") @db.Timestamptz(3)

  session         Session?
  auditLogs       AuditLog[]

  @@index([phoneNumber, idNumberHmac]) // Compound index for login lookup
  @@map("users")
}

model Session {
  id              String           @id @default(uuid()) @db.Uuid
  userId          String           @map("user_id") @unique @db.Uuid // One session per user
  tokenHash       String           @map("token_hash") @unique
  ipAddress       String?          @map("ip_address") // Null when there is no trusted IP
  expiresAt       DateTime         @map("expires_at") @db.Timestamptz(3)
  rememberMe      Boolean          @map("remember_me") @default(false)
  createdAt       DateTime         @map("created_at") @default(now()) @db.Timestamptz(3)

  user            User             @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@map("sessions")
}

model LoginAttempt {
  id              String           @id @default(uuid()) @db.Uuid
  phoneNumber     String           @map("phone_number")
  idNumberHmac    String           @map("id_number_hmac") // Always stored, even when no account matches
  ipAddress       String?          @map("ip_address") // The /64 network for IPv6. Null when there is no trusted IP
  attemptedAt     DateTime         @map("attempted_at") @default(now()) @db.Timestamptz(3)
  successful      Boolean? // Null while the attempt is being checked

  @@index([phoneNumber, idNumberHmac, attemptedAt])
  @@index([phoneNumber, attemptedAt])
  @@index([idNumberHmac, attemptedAt])
  @@index([ipAddress, attemptedAt])
  @@map("login_attempts")
}

model RateLimitLock {
  id              String           @id @default(uuid()) @db.Uuid
  identifier      String           @unique // "phone-id:<phone>:<hmac>", "phone:<phone>", "id:<hmac>", "ip:<IPv4 address>" or "ip:<IPv6 network>/64"
  lockedUntil     DateTime         @map("locked_until") @db.Timestamptz(3)
  createdAt       DateTime         @map("created_at") @default(now()) @db.Timestamptz(3)

  @@map("rate_limit_locks")
}

model AuditLog {
  id              String           @id @default(uuid()) @db.Uuid
  userId          String?          @map("user_id") @db.Uuid // Nullable for pre-auth events
  action          String
  details         Json
  ipAddress       String?          @map("ip_address") // Null when there is no trusted IP
  createdAt       DateTime         @map("created_at") @default(now()) @db.Timestamptz(3)

  user            User?            @relation(fields: [userId], references: [id], onDelete: Restrict)

  @@index([userId, createdAt])
  @@index([createdAt])
  @@map("audit_logs")
}
```

**Connection (Prisma 7):** the URL is not allowed in `schema.prisma`. The CLI reads it from `prisma.config.ts`, and the app passes it to the driver adapter.

```typescript
// prisma.config.ts
import { existsSync } from 'node:fs'
import { defineConfig } from 'prisma/config'

// Prisma 7 does not load .env by itself. A DATABASE_URL that is already set always wins.
if (!process.env.DATABASE_URL && existsSync('.env')) process.loadEnvFile('.env')

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Not env('DATABASE_URL'): it throws when the variable is missing, and `prisma generate` runs without it
  datasource: { url: process.env.DATABASE_URL },
})
```

```typescript
// src/lib/db/session-settings.ts: the settings of every connection. `npm run db:deploy` also saves them at the app role
export const SESSION_SETTINGS = {
  TimeZone: 'UTC', // The adapter sends and reads dates without their offset
  lock_timeout: '5000', // Waiting for a lock
  idle_in_transaction_session_timeout: '15000', // A transaction that does nothing
  statement_timeout: '30000', // One query. PostgreSQL ends it also when nobody waits for it any more
  jit: 'off', // It would compile the large queries of the grades each time (`grades` §15)
} as const

// src/lib/db/index.ts (the singleton wrapper is omitted here)
const adapter = new PrismaPg({
  // Read on the first query, not on import, so the build does not need the variable
  get connectionString() {
    return env.DATABASE_URL
  },
  // Waiting for a free connection ends after 5 seconds
  connectionTimeoutMillis: 5_000,
  // A socket that says nothing for 35 seconds is destroyed, with everything that waits for it (`security-operations` §4.4)
  stream: createSocket,
  options: Object.entries(SESSION_SETTINGS).map(([name, value]) => `-c ${name}=${value}`).join(' '),
})
export const db = new PrismaClient({
  adapter,
  transactionOptions: { maxWait: 5_000, timeout: 10_000 },
})
```

**Time limits:** Prisma's own `timeout` does not stop a query that is already waiting. Without the limits above, one stuck transaction can use up the connection pool (10 connections) and stop the whole site. When a limit is reached, the query throws and the request is refused. A new setting of the connection goes into `SESSION_SETTINGS` only: the client, `db:deploy` and the check at the start read this one list.

**Conventions:** all dates are `timestamptz`, stored in UTC. Tables and columns are snake_case in the database through `@@map` and `@map`.

### Database Constraints

**Immutable audit logs (PostgreSQL triggers):**

```sql
-- Migration: Add immutability triggers to audit_logs
CREATE OR REPLACE FUNCTION prevent_audit_modifications()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER prevent_audit_update
  BEFORE UPDATE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_modifications();

CREATE TRIGGER prevent_audit_delete
  BEFORE DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_modifications();

CREATE TRIGGER prevent_audit_truncate
  BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT
  EXECUTE FUNCTION prevent_audit_modifications();
```

**Test that INSERT works and others fail:**

```sql
-- Should succeed
INSERT INTO audit_logs (id, action, details, ip_address, created_at)
VALUES (gen_random_uuid(), 'test', '{}', '127.0.0.1', NOW());

-- Each should fail with an exception
UPDATE audit_logs SET action = 'modified' WHERE action = 'test';
DELETE FROM audit_logs WHERE action = 'test';
TRUNCATE audit_logs;
```

**Removing passwords and codes:** the first migrations made `users.password_hash`, `activation_codes` and `login_attempts.attempt_type`. The migration `login_without_password` drops them and adds the index on (idNumberHmac, attemptedAt). Users, sessions, attempts, locks and audit entries stay.

## Components and Interfaces

### Authentication Module

**Location:** `src/lib/auth/`

```typescript
// src/lib/auth/index.ts
export {
  createSession, validateSession, deleteSession, deleteUserSessions,
  readSessionCookie, setSessionCookie, clearSessionCookie,
} from './session'
export { loginWithNumbers } from './login-user'
export { beginAttempt, failAttempt, lockAttempt, succeedAttempt } from './rate-limit'
export { dashboardPath, redirectLoggedIn, requireAuth, requireRole } from './permissions'
```

**Key functions:**

```typescript
// src/lib/auth/session.ts
// Replaces any existing session for the user (Session.userId is unique)
export async function createSession(
  tx: Prisma.TransactionClient,
  userId: string,
  ipAddress: string | null,
  rememberMe: boolean
): Promise<{ token: string; expiresAt: Date }>

// Returns null if the session is missing or expired, or if the user is deactivated.
// Only what pages need: never the phone number or the HMAC
export type CurrentUser = { id: string; fullName: string; role: Role }
export async function validateSession(token: string): Promise<CurrentUser | null>

export async function deleteSession(token: string): Promise<void>
// With exceptToken, the session of the current request stays
export async function deleteUserSessions(
  tx: Prisma.TransactionClient,
  userId: string,
  exceptToken?: string
): Promise<void>

// The cookie. Setting and clearing work only in a Server Action or an API route
export async function readSessionCookie(): Promise<string | undefined>
export async function setSessionCookie(token: string, rememberMe: boolean): Promise<void>
export async function clearSessionCookie(): Promise<void>

// src/lib/auth/login-user.ts
// The whole flow, without the cookie and the redirect, which the Server Action does
export async function loginWithNumbers(input: LoginInput): Promise<LoginResult>
type LoginInput = { phoneNumber: string; idNumber: string; rememberMe: boolean; ipAddress: string | null }
type LoginResult = { success: true; data: { token: string; role: Role } } | ErrorResponse

// src/lib/auth/rate-limit.ts
// Not started: the account must not be looked up. The error is the message to show.
export async function beginAttempt(
  input: AttemptInput
): Promise<{ success: true; data: Attempt } | { success: false; error: 'auth.rateLimited' | 'auth.busy' }>
export async function failAttempt(attempt: Attempt, userId: string | null): Promise<void>
// Both only inside the login transaction. lockAttempt comes first, before any row is locked
export async function lockAttempt(tx: Prisma.TransactionClient, attempt: Attempt): Promise<void>
export async function succeedAttempt(tx: Prisma.TransactionClient, attempt: Attempt): Promise<void>

// src/lib/auth/permissions.ts
// No cookie: redirects to /login. A session that is unknown, expired, or of a deactivated
// user: redirects to /login?expired=1, which shows the session expired message
export async function requireAuth(): Promise<{ user: CurrentUser }>

// Redirects to /403. Not async: a forgotten `await` would let the page continue
export function requireRole(user: CurrentUser, allowedRoles: Role[]): void

// For /login: a user with a valid session goes to their dashboard
export async function redirectLoggedIn(): Promise<void>

export function dashboardPath(role: Role): string // For example /admin/dashboard
```

### Security Module

**Location:** `src/lib/security/`

```typescript
// src/lib/security/hmac.ts
export function computeIdNumberHmac(idNumber: string): string
export function extractLast4Digits(idNumber: string): string

// src/lib/security/normalize.ts
export function normalizePhoneNumber(input: string): string | null
export function normalizeIdNumber(input: string): string | null // 6 to 20 digits and capital letters, otherwise null
export function isUsualPhoneNumber(phoneNumber: string): boolean // 05XXXXXXXX. Takes the normal form
export function isUsualIdNumber(idNumber: string): boolean // 9 digits. Takes the normal form
export function convertArabicDigits(input: string): string // ٠-٩ and ۰-۹ to 0-9
```

**HMAC implementation:**

```typescript
import { createHmac } from 'node:crypto'
import { env } from '@/lib/config/env'

export function computeIdNumberHmac(idNumber: string): string {
  // Not process.env: a missing secret must be an error
  return createHmac('sha256', env.HMAC_SECRET).update(idNumber).digest('hex')
}
```

**Phone normalization logic** (the usual numbers; the others are in "Numbers of Another Form" below):

```typescript
export function normalizePhoneNumber(input: string): string | null {
  // 1. Convert Arabic digits to Western
  let normalized = convertArabicDigits(input)
  
  // 2. Remove spaces and dashes
  normalized = normalized.replace(/[\s-]/g, '')
  
  // 3. Handle country codes
  if (normalized.startsWith('00972')) {
    normalized = '0' + normalized.slice(5)
  } else if (normalized.startsWith('00970')) {
    normalized = '0' + normalized.slice(5)
  } else if (normalized.startsWith('+972')) {
    normalized = '0' + normalized.slice(4)
  } else if (normalized.startsWith('+970')) {
    normalized = '0' + normalized.slice(4)
  } else if (normalized.startsWith('972')) {
    normalized = '0' + normalized.slice(3)
  } else if (normalized.startsWith('970')) {
    normalized = '0' + normalized.slice(3)
  }
  
  // 4. Validate format: exactly 10 digits starting with 05
  if (!/^05\d{8}$/.test(normalized)) {
    return null
  }
  
  return normalized
}

// src/lib/security/ip.ts
export function getTrustedIpAddress(headers: Headers): string | null {
  // Only trust the header set by the hosting proxy
  // e.g., 'x-real-ip' on Vercel, 'cf-connecting-ip' on Cloudflare
  const trustedHeader = env.TRUSTED_IP_HEADER
  const value = trustedHeader ? headers.get(trustedHeader) : null
  // Null if the value is not one valid IP address. One address always gives the same text,
  // e.g. ::ffff:1.2.3.4 becomes 1.2.3.4, because the IP limit counts by this text
  const ip = value === null ? null : canonicalIp(value)
  if (ip !== null) return ip
  if (env.NODE_ENV !== 'production') return '127.0.0.1'

  // Never use a shared fallback address: 200 failures would lock out everyone
  console.error('Configuration error: trusted IP header is missing or invalid, IP rate limit skipped')
  return null
}

// What the IP limit counts by. Takes an address from getTrustedIpAddress.
// 203.0.113.5 stays the same, 2001:db8:1:2:a:b:c:d becomes 2001:db8:1:2::/64
export function getIpNetwork(ip: string): string
```

### Audit Logging

**Location:** `src/lib/audit/`

```typescript
export async function recordAuditLog(
  tx: Prisma.TransactionClient,
  userId: string | null,
  action: AuditAction, // One of the actions below, so a typing mistake is a type error
  details: Prisma.InputJsonObject,
  ipAddress: string | null
): Promise<void>
```

The first argument is always the transaction that makes the change, so the change and its audit entry are saved together or not at all.

**Audit actions:**
- `account_created`
- `account_deactivated`
- `account_reactivated`
- `account_name_updated`
- `account_phone_updated`
- `account_id_updated`
- `admin_created`
- `login_rate_limited`
- `login_failed`
- `system_initialized`

A database that is older than 2026-12-27 can also have entries with `password_set` and `password_reset`, and `login_failed` entries with an `attemptType`. They stay as history, because an audit entry is never changed, so a page that shows the audit log must also accept actions that are not in this list.

### Shared UI Parts

State of 2026-12-28. Later specs and the reviews of the whole site added parts to `src/components/ui/`, `src/components/layout/` and `src/app/globals.css` that every page uses. A new page uses them too, and builds none of them again.

- **Links:** `Link` wraps `next/link` with `prefetch={false}` (3.9). `TextLink`, `ButtonLink`, `StepLink` ("previous" and "next" of a list), `NavLink` and `DashboardLinks` build on it. A unit test refuses `next/link` in any other file, and a `next/form` without `prefetch={false}`.
- **Width of a page:** `<main>` has one of the classes `page-md`, `page-xl`, `page-2xl` and `page-3xl` (`@utility page-*` in `globals.css`). The title then starts under the logo at every width, and nothing in the page is wider than the size in the name; a dialog keeps its own width. `list-columns` puts a long list of names into two columns from 64rem on. The navigation is a bar at the bottom on a phone, an own row below the logo on a tablet, and level with the logo on a computer.
- **Print:** `@media print` in `globals.css` hides the navigation, the save bar and every button, and keeps a card, a row and a title with its text on one sheet. `PrintButton` opens the print window and is not on the paper. A page made for paper, like the sheets of an offering (`lectures-attendance` 8.10), fits A4 upright.
- **Title of the tab** (3.8): every `page.tsx` exports `metadata` with a title from `ar.ts`.
- **Way back:** a page below another one has a `TextLink` with "العودة إلى …" and the name of that page.
- **An empty list:** `EmptyNote` with the text, with why it is empty or what fills it, and with a link only for the person who can do that step (`academic-structure` 18.10).
- **Cards and a table:** a list that people compare (accounts 19.9, exams `question-bank-exams` 13.9) is cards below 64rem and a real `<table>` with column and row headers from there on. Both are in the page, with the same data, and CSS hides one of them with `display: none` (`lg:hidden` and `hidden lg:block`), so a screen reader and the keyboard meet everything once. Dialogs and messages stand outside of both, because a turned tablet changes between them.
- **Several actions for one row:** `ActionMenu`, one button that opens a list (`academic-structure` 18.12). It follows the menu button of the WAI-ARIA patterns: arrows, Home, End and a first letter move, Escape closes, and the focus goes back to the button. An action in the color of danger still asks in a dialog.
- **Dialogs:** `ConfirmDialog` requires `confirmLabel`, the words of the action (best those of the button that opened it), never a general "confirm". The other button says "رجوع". Only the confirmation of a dialog can be red (`danger`). The focus starts on "رجوع" and returns to the button that opened the dialog, or to the nearest part of the page when that button is gone (`use-focus-back.ts`).
- **Forms:** a form with only a Server Action is an `ActionForm` (`security-operations` 1.7). `useFocusMistake()` puts the focus on the first wrong field after a refused save. `RadioGroup` joins radio buttons with their question and their error. `DoneMessage` is the message that takes the place of a form, and gets the focus.
- **Screen readers** (3.13): one `Announcer` in the layout. `announce()` and `announceSaved()` say what the page shows only in its data, and `FoundNews` and `ListNews` say the result of a search, a filter or another page of a list. `SkipLink` is the first stop of Tab in `Navigation`. Two links or buttons with the same words on one page get a `label` with the student, subject, lecture, exam or question.
- **Status:** `StatusBadge` always has text. The same status has the same tone on every page.
- **Dates and numbers:** only the functions of `src/lib/i18n/format.ts`. `Intl` gives the numbers of the Hebron time, never the Arabic words: each browser has its own, and the page would differ from the one of the server. A date keeps its day and month on one line, and `leftToRight()` and `unbrokenYears()` keep "2026-2027" in its order.

## Authentication Flows

### Login Flow

**Page:** `/login`

```
User visits /login
  → Already logged in: redirect to the dashboard
  ↓
Enter: phone, ID
Check "تذكرني" for 30-day session
  ↓
Client: Convert Arabic digits, basic validation
  ↓
Submit to Server Action: loginUser
  ↓
Server: Normalize phone, check ID is 9 digits, compute ID HMAC
  → Invalid format: format message, not counted as an attempt
  ↓
beginAttempt: check locks and count the attempt atomically (phone+ID, phone, ID, IP)
  → Locked: "بيانات الدخول غير صحيحة. حاول مرة أخرى بعد 15 دقيقة"
  → Still no free place after 3 seconds: "الموقع مشغول الآن. حاول مرة أخرى بعد لحظات"
  ↓
BEGIN TRANSACTION (ReadCommitted)
  lockAttempt: the advisory lock of the phone+ID
  Find the user by (phoneNumber, idNumberHmac) and wait in the queue of this user
  Find the user again by both numbers and lock the row (FOR NO KEY UPDATE), in one statement
    → No match: "بيانات الدخول غير صحيحة"
    → deactivatedAt is set: "الحساب غير نشط. تواصل مع الإدارة"
  succeedAttempt: clear phone+ID failures and lock
  Replace the user's session (24hr or 30-day based on remember me)
COMMIT
  → Refused: failAttempt, in its own transaction
  ↓
Redirect to dashboard based on role
```

**A login at the same moment as a change by admin:** Edit and deactivate lock the same row. If the login is first, the change waits and then deletes the new session. If the change is first, the login waits, and PostgreSQL then compares both numbers with the changed row and no longer finds it. So no session made with the old numbers can stay.

**No difference between wrong numbers:** when only the phone or only the ID is right, or neither, the same statement finds no row. The message, the work and the count are the same. Only someone with both numbers of an account learns that it is deactivated.

### Logout Flow

```
User clicks "تسجيل الخروج" (in the navigation, also on /403)
  ↓
Server Action: logoutUser (public, so it also works with an expired session)
  ↓
Delete the session of this browser's token
  → The database fails: log it without its message, and continue
Clear the cookie, and the cookie with the search text of the accounts page
  ↓
Redirect to /login. With JavaScript, LogoutButton loads /login as a new page, so the memory of the router and the data of the old session are gone
```

Login and logout replace the page in the browser history. When the logout gets no answer (no connection, 429, 5xx), the page stays as it is and says so.

**Private pages after a logout.** `no-store` is not enough: the router of Next.js keeps visited pages for the back button without asking the server, some browsers keep whole pages in memory, and other tabs stay open. One component solves this for all pages with a login: `SessionWatch`, in `Navigation`. Only the page of a running exam has no navigation, and keeps its own rule (exam-taking 13.5).

- It asks `GET /api/session`. The route answers with the account ID of the person who asks, and `requireAuth()` sends everyone else to the login. The component compares the ID with the one its page was made for. No name or number is in the answer, and no ID is in an address, a log or a message between tabs.

| Answer | Open page | Page that comes back |
|---|---|---|
| The same person | Stays | Is shown again |
| Redirect to `/login` | Full load of `/login?expired=1`, from the page of an exam also with `exam` | The same |
| Another person | Full load of `/`, the dashboard of that person | The same |
| No connection, 429, 5xx or anything else | Stays, with its unsaved work | Stays covered, with a message and a button |

- After an unclear answer it asks again after 2, 5, 15 and then every 60 seconds, and when the connection is back.
- **An open page asks** 1 and 5 seconds after a login or a logout in another tab, and when its tab is shown again. The other tab sends only the word `login` or `logout` on `BroadcastChannel('session')`: `LogoutButton` when it is pressed and when the logout is done, `LoginForm` when it goes away. A page that nobody touches asks nothing.
- **A page that comes back** is covered until the answer is there. `Navigation` gives every answer of the server a new random `stamp`, so a stamp that was already shown comes from the memory of the router. For the memory of the browser, the page is covered when it is left (`pagehide`), and asks at `pageshow`. Covered means `visibility: hidden` for the whole page (`data-covered` in `globals.css`), so typed text and the place on the page stay. The cost is one small request for each use of the back button.
- **Unsaved work** (`useLeaveGuard`) holds the page only while the answer is not clear. When the session is over, nothing can be saved any more and the data of someone else may be on the screen, so `stopGuarding()` ends the question of the browser and the page goes.
- `/403` has the navigation like every page with a login, so it has `SessionWatch` too.

### Account List

`/admin/accounts` is rendered on the server, 20 accounts per page. The role, the status and the page number are in the URL. The search text is a name or a phone number, so it is not in the URL, where logs and the browser history would keep it: the form sends it with a Server Action, which saves it for one hour in an HTTP-only cookie that only this page gets.

The search compares `foldText()` of the typed text (`src/lib/arabic`) with `users.search_name`, a generated column that PostgreSQL fills with `fold_text(full_name)`, the same rule in SQL. A test compares both for every character. There is no index: with 1,200 accounts a search takes 0.65 ms and with 12,000 about 5 ms, and `pg_trgm` is an extension that not every host allows. The words must stand in the typed order. A search of a phone number is as before. `search_name` is as personal as the name: never select it.

**Cards and table (19.9).** `AccountList` writes both, and CSS shows one: cards below 64rem, a real `<table>` from there, as in `GradesTable`. Not one `<table>` that CSS turns into cards: with another `display` some browsers drop the table for a screen reader, and on a phone nobody would hear any more that a list starts, how many accounts it has, and the names as headings. What is not shown is `display: none`, so no screen reader and no Tab finds an account twice. The dialog (`AccountChange`) belongs to the list and not to the row: it stays open when a tablet is turned and the other layout comes.

`accountsMatching()` in `queries/users.ts` builds the filter, and `PERSON` is what a list may show of a person: without the phone number. The student picker of `academic-structure` uses both.

### Admin Account Management Flow

Each flow below saves its changes and its audit entry in one transaction, through `changeAccount()` in `src/lib/accounts/change.ts`.

**Lock order of all account changes:** first the queues `user:<id>` in the order of the IDs, then one `SELECT ... ORDER BY id FOR NO KEY UPDATE` for all rows that the change needs: the acting admin and the selected user, and for a deactivation also every active admin. Never one row after the other: two admins who change each other would deadlock. Account changes take no advisory lock of the login limits. The queue keeps many requests of one user from stopping a change of this user. It is explained in §6.1 of `academic-structure`, with one order of all locks of the project.

After the lock, each flow checks again that the acting admin is an active admin. If not, nothing is saved and the answer is `auth.sessionExpired`. `NO KEY` lets new sessions, audit entries and the enrollments of `academic-structure` point to the user while the row is locked.

**Audit entries:** `userId` is the acting admin. `details` has `accountId`, the ID of the changed account, because names are not unique, and besides it only:

| Action | Details |
|--------|---------|
| `account_created`, `admin_created` (a new admin) | name, role |
| `account_name_updated` | old name, new name |
| `account_phone_updated`, `account_id_updated`, `account_deactivated`, `account_reactivated` | nothing |

After W57, W58 (Requirement 23) or W59 (4.12) `account_created`, `admin_created`, `account_phone_updated` and `account_id_updated` also have `warnings: [{ code, params }]`, as every other change after a warning. `params` is empty, and for W59 the name.

Deactivate and reactivate are buttons on the account list. Each opens a confirmation dialog, and only confirming it submits the Server Action. No page changes data when opened.

**Create Account:**

```
Admin → /admin/accounts/create
  ↓
Form: fullName (Arabic), phoneNumber, idNumber, role (TEACHER, STUDENT or ADMIN)
  ↓
Server: Normalize phone, compute ID HMAC and last4
Warnings W57, W58, W59 that are not confirmed: save nothing, show all of them in one dialog
Check uniqueness (idNumberHmac)
  → Duplicate: "رقم الهوية مستخدم بالفعل"
  ↓
Create User. The user can log in immediately
Record audit log: account_created, or admin_created for an admin
  ↓
Display: "تم إنشاء حساب" with the name, and "يستطيع صاحب الحساب الدخول الآن برقم الهاتف ورقم الهوية."
The answer of the server has only the name, and the page does not show the numbers again
```

**Create Many Accounts** (Requirement 22):

```
Admin → /admin/accounts → "إنشاء عدة حسابات" → /admin/accounts/create-many
  ↓
Paste the lines, choose one role, "معاينة"
Browser: readPastedAccounts(text, role) → the lines with their mistakes. Nothing is sent
  ↓
"إنشاء 295 حسابًا": Server Action createManyAccounts with text and role as FormData
Server: Zod (size), the same readPastedAccounts(), then
  → A right line has a number of another form (W57, W58): the warnings go back, nothing is saved. The dialog names the lines,
    and "متابعة" sends the same text with their fingerprints
BEGIN TRANSACTION
  Lock the acting admin and check them again
  Look up which of the ID numbers have an account: these lines are left out
  Insert the others with one query, in the order of the HMAC, and one audit entry account_created for each with another
COMMIT
  → Another request saved one of these ID numbers meanwhile (P2002): nothing is saved, start again, at most 3 times
  ↓
Answer: { created: line numbers, taken: line numbers }
Browser: keeps the lines that are not in `created`, marks the ones in `taken`
```

- `src/lib/accounts/paste.ts` reads the text. It has no rules of its own: names, phone numbers and ID numbers go through `checkNewAccount()`. Browser and server use it, so both see the same lines. The server never trusts the preview.
- `userWith()` and `createdDetails()` in `create-account.ts` decide what is saved and audited of a new account, for one and for many. `newUserOf()`, for many accounts, refuses the role ADMIN.
- **A zero that is missing.** A spreadsheet takes 012345678 for a number and copies 12345678. Since Requirement 23 this is a number that can be saved, and its owner could then not log in with the right one. So `readPastedAccounts()` marks each number that has its usual form with zeros in front (`zeroLost`). The page says it at the line, in the result and in the dialog. The site never adds the zero: a foreign ID number can have 8 digits, and only admin has the original.
- **One confirmation.** The server sends each code once, whatever the number of lines, so the fingerprint is the same as in the form for one account. It makes the warnings from the text before it looks into the database, so they do not tell which ID numbers have an account.
- Two queries and not two for each account: 600 took more than the 10 seconds of a transaction on a busy computer.
- **Why the preview does not know the ID numbers that have an account:** admin sees the phone number and the last 4 digits of everybody. A preview that also said which ID numbers exist would let a stolen admin session, or an admin, try 300 numbers with each request, and find the whole ID number, which is the login, of every person within minutes and without a trace. The form for one account does not allow this: each wrong guess makes an account and an audit entry. So the answer comes only with the creation, and only for lines that would otherwise have been created.
- Order of the HMAC: two requests with the same people in another order would otherwise wait for each other for ever.
- The action takes a `FormData`: in development, Next.js prints the arguments of an action, and of a `FormData` it prints only `{}`. The page has no `<form>` and its field has no name: a form that is sent before the page has loaded its code would put the text into the address.
- The field has `spellCheck={false}`, because some browsers send a text to a server to check its spelling, and `autoComplete="off"`, so the browser does not bring the text back after the page was left.

**Create another admin (the owner, 2026-12-28):** the role "مدير" of the same form. Until then only the command on the server could do it.

- **One place.** `createAccount()` and its form use `checkSingleAccount()`, which also accepts ADMIN. Everything else uses `NEW_ACCOUNT_ROLES`, `NewAccountRole` and `checkNewAccount()`, which refuse ADMIN, so a page for many accounts cannot create an admin by mistake. `tests/unit/accounts/who-creates-admins.test.ts` has the list of files that may use it.
- **The confirmation** is the warning W59 of the common mechanism, in one group with W57 and W58, so there is one dialog and one fingerprint. The name is a parameter: the dialog says who becomes an admin, and the confirmation of one name does not count for another. The button says "إنشاء حساب مدير" (`confirmLabel` of `WarningDialog`). The fingerprint is no secret and no protection against a stolen login; it makes sure that nobody creates an admin by mistake.
- **The protection** is `requireActiveAdmin()` after `lockAccounts()` in the transaction of the insert: an admin who was deactivated, or whose session ended, saves nothing.
- **The audit entry** is `admin_created`, as from the command, so one search finds every admin after the first. With a user it came from the site, without a user from the server.
- **No alarm for the other admins** (`security-operations` §6.2 says why). The list of accounts has admins first and the newest on top, and the incident plan looks there.
- A role never changes afterwards: `editAccount()` has no role, and the trigger `refuse_new_role` refuses it.

**Deactivate Account:**

```
Admin → /admin/accounts → select active user → "إلغاء التفعيل" → confirm in dialog
  ↓
Server Action: deactivateAccount
BEGIN TRANSACTION
  Lock the selected user, the acting admin and all active admins: first their queues, then the rows with one statement, in id order
    → Unknown user: "تغيّرت بيانات الحساب. حدّث الصفحة وحاول مرة أخرى"
  Check the selected user is not the acting admin
    → Own account: "لا يمكنك إلغاء تفعيل حسابك"
  Check at least one other active admin remains
    → Last admin: "لا يمكن إلغاء تفعيل آخر مدير"
  Check the acting admin is still active
  Already deactivated: end here with success. The first date stays, and there is no second audit entry
  Set deactivatedAt = now
  Delete all sessions for the user
  Record audit log: account_deactivated
COMMIT
  ↓
Refresh account list with success message
```

**Reactivate Account:**

```
Admin → /admin/accounts → select deactivated user → "إعادة التفعيل" → confirm in dialog
  ↓
Server Action: reactivateAccount
Already active: end here with success, without an audit entry
Set deactivatedAt = null
Record audit log: account_reactivated
  ↓
Refresh account list with success message. The phone and ID number are unchanged
```

**Edit Account:**

```
Admin → /admin/accounts → select user → "تعديل"
  ↓
Form displays:
- fullName (editable, current value shown)
- phoneNumber (editable, current value shown)
- Current ID: ****1234 (read-only display)
- "رقم هوية جديد" (empty field, optional)
  ↓
On submit (the form also sends the name and phone that it showed when it was opened):
- A changed name or phone is not what the page showed, because another admin changed it: save nothing
- Name changed: update, audit "account_name_updated"
- Phone changed: normalize, update, audit "account_phone_updated"
- New ID entered: compute new HMAC/last4, check uniqueness, update, audit "account_id_updated"
- Phone or ID changed: delete all sessions of the user in the same transaction, except the session
  that sent this request. So another user is logged out, and an admin who changes their own numbers stays
- Neither changed: the sessions stay
```

Every account change checks again, after it has locked the rows, that the acting admin is active and still has a session. Without this, someone who uses the login of an admin could send a request at the same moment as the real admin changes the numbers, and take the account back.

**Create Admin Command:**

```
Server console: npm run create-admin
(for scripts: npm run create-admin -- --database="Name of the database" --name="Name" --phone="05...", and the ID number through stdin. There is also --id, only for tests: npm prints every option, and the history and the list of processes keep it)
  ↓
Compare HMAC_SECRET with the check value of the database
  → Another secret: exit with error
  ↓
Print to stderr: the name of the database, and "This creates the FIRST admin" or "ANOTHER admin"
Ask to type the name of the database
  → Another name: ask nothing more, exit with error
  ↓
Ask on stderr for every value that was not given as an argument
  → Terminal: the ID number is not shown while it is typed
  → Not a terminal: read one line per value, and give up after 5 seconds
  → Input ends early: exit with error
  ↓
Validate the values
Normalize phone, compute ID HMAC and last4
Check uniqueness
  → Duplicate: exit with error
  ↓
First admin: take the advisory lock `create-admin` and count again
  → Somebody else was faster: exit with error
  ↓
Create User with role ADMIN
Record audit log: system_initialized for the first admin, otherwise admin_created
  ↓
Print to stdout: "Admin account created. The admin can now log in with the phone number and ID number."
```

### Unauthorized Access (403 Page)

**Page:** `/403`

```
User attempts to access route without required role
  ↓
Authorization check fails
  ↓
Redirect to /403
  ↓
Display: "ليس لديك صلاحية للوصول إلى هذه الصفحة"
(Without a valid session, /403 itself redirects to /login)
Link to appropriate dashboard based on current user role
Navigation of the role, with the logout button
```

The status of the page is 403. A page cannot set its own status, so `src/proxy.ts` gives it with `NextResponse.next({ status: 403 })`. Next.js does not write about this use, so `tests/integration/built-server.test.ts` proves it on the built site.

### An address that does not exist (404 pages)

| Case | File | Navigation |
|---|---|---|
| No page has this address | `src/app/global-not-found.tsx` (`experimental.globalNotFound`) | When the person is logged in. Without a session, or when the database is down, the page still opens |
| `notFound()` in a page of admin | `src/app/admin/not-found.tsx` | Yes, only for admin: Next.js sends this page along with every answer under `/admin`, also with a refused one |
| A wrong, foreign or malformed ID for a teacher or student | `/403`, always the same answer | Yes |
| An address that cannot be read, such as `/%FF` below a page with an ID | `src/pages/_error.tsx`, status 400 | No: Next.js answers before the proxy and the session |

`src/app/not-found.tsx` stays without navigation: Next.js sends it along with every page of the site, also with a running exam.

`findVisitor()` in `src/lib/auth` reads the session for these pages only: it returns null in place of a redirect, also when the database does not answer. Never use it for a page with private data: that is `requireAuth()`. Both ask the database once for a page and what Next.js draws around it (`cache()` of React); an action always asks.

## Error Handling

### Client-Side Validation

- Phone format check (before submit)
- ID number format: 9 digits, or 6 to 20 digits and Latin letters (before submit)
- Arabic digit conversion

The browser and the server use the same rules, in `src/lib/auth/form-rules.ts`. A form with a mistake is not sent, and nothing that was typed is lost. After an error from the server, only the phone and the ID number stay filled in: they are kept in the browser and are never part of the answer.

### Server-Side Errors

**Standard error response format:**

```typescript
type ErrorResponse = {
  success: false
  error: string  // Message key, e.g. 'auth.invalidCredentials'
  field?: string // Optional field identifier
}
```

**Error messages:** Server code returns the key. The UI shows the Arabic text from `src/lib/i18n/messages/ar.ts`. The Arabic text in the flows above means the message with that key.

| Scenario | Key | Message |
|----------|-----|---------|
| Invalid phone format | `account.phoneInvalid` | صيغة رقم الهاتف غير صحيحة. الرقم من دولة أخرى يُكتب مع + ورمز الدولة |
| Invalid ID number format | `account.idNumberInvalid` | رقم الهوية 9 أرقام. رقم جواز السفر أو هوية من دولة أخرى: من 6 إلى 20 خانة، أرقام وحروف إنجليزية فقط |
| Name without letters, with 7 or more digits in a row or another phone or passport number, or longer than 100 characters | `account.nameInvalid` | اكتب الاسم الكامل بالأحرف، بحد أقصى 100 حرف |
| No role, or an unknown one. Where only teachers and students are created, also admin | `account.roleInvalid` | اختر الدور من القائمة |
| Duplicate ID number | `account.idNumberTaken` | رقم الهوية مستخدم بالفعل |
| Invalid credentials | `auth.invalidCredentials` | بيانات الدخول غير صحيحة |
| Account deactivated | `auth.accountInactive` | الحساب غير نشط. تواصل مع الإدارة |
| Rate limited (all four locks) | `auth.rateLimited` | بيانات الدخول غير صحيحة. حاول مرة أخرى بعد 15 دقيقة |
| Too many attempts being checked at once | `auth.busy` | الموقع مشغول الآن. حاول مرة أخرى بعد لحظات |
| Session expired | `auth.sessionExpired` | انتهت صلاحية الجلسة. سجّل الدخول مرة أخرى |
| Unauthorized access | `auth.forbidden` | ليس لديك صلاحية للوصول إلى هذه الصفحة |
| Unauthorized action (from spec 2) | `auth.actionForbidden` | ليس لديك صلاحية لتنفيذ هذا الإجراء |
| Account that does not exist, or that changed during the request | `account.staleData` | تغيّرت بيانات الحساب. حدّث الصفحة وحاول مرة أخرى |
| Deactivating own account | `account.cannotDeactivateSelf` | لا يمكنك إلغاء تفعيل حسابك |
| Deactivating the last admin | `account.cannotDeactivateLastAdmin` | لا يمكن إلغاء تفعيل آخر مدير |

**Unexpected errors:** When the database fails or is too slow during a login, nobody is logged in, nothing is saved, and the form shows `auth.busy`. The server logs the name, the code and the place of the error, but never its message, because an error of Prisma can contain the values of the query.

**Unexpected errors everywhere else:** Next.js prints the whole error of a page, an action or a route with `console.error`, with its message and all its properties, before it calls `onRequestError`. It has no setting against this. So `register()` in `src/instrumentation.ts` replaces the functions of `console` on the production server: every `Error` is printed as its name, code and place (`hideErrorDetails` in `log-error.ts`). This also covers errors that no code catches. Text is printed unchanged, so our own code must never put a value or a message of an error into a text for the log. `onRequestError` then adds the route, as its pattern and without the values in the address. In development the whole error is printed, because there is no real data.

### Slow or Lost Connection

Students and teachers use phones on mobile data that drops. `src/components/connection/` handles this for the whole site:

- `patient-fetch.ts` wraps `window.fetch` before React starts (`src/instrumentation-client.ts`). Next.js has no time limit and no second try. A **Server Action** ends after 30 seconds without an answer and is never sent again by itself, because it may have been done: the form shows `connection.maybeSaved`, or `connection.noAnswer` when nothing was changed. **Data of a page** is asked for again until it arrives or another page is asked for. Without this, Next.js opens the address in the browser, and the open page is lost. All other requests pass unchanged.
- `WaitSign.tsx` shows a line at the top from the tap on a link until the page is there, and a text after 8 seconds. The same line is in the HTML of every page until its code has loaded. After 20 seconds CSS alone shows a text with a link that loads the page again.
- Until the code has loaded (`html[data-loading]`), fields and buttons that need it cannot be tapped (`globals.css`): what was typed there would look entered but not be saved. Forms with an address or a Server Action, such as the login, work without the code and stay open. Once the code is there, `LoginForm` calls its action itself: a login without an answer shows `connection.noAnswer` in the form and keeps what was typed, where React would show the error page.

- No page is loaded in advance (3.9, `components/ui/Link.tsx`): Next.js would ask for up to 9 pages behind the links on the screen, and on a phone that is only lost data. The fonts and the files of the reader may stay in the browser for a year (`immutable` in `next.config.ts`; a new font needs a new file name), the images for a day.
- Requests that are not of Next.js have limits of their own: an upload of a book ends a request in which no byte moves for 60 seconds (`books-library` §7.2), the import of a Word file ends after 60 seconds plus the time for 80 kbit/s, and a lost choice of a practice exam is sent again every 5 seconds (`practice-exams` §6).

`experimental.useOffline` of Next.js is not used: it sends Server Actions again after a lost answer, and waits without a message.

### Rate Limiting Behavior

**Four limits with explicit locks:**

1. **Phone + ID combination:** 5 failures within 15 minutes → lock created when the 5th failure is recorded, for 15 minutes
2. **Phone number (any ID):** 20 failures within 15 minutes → lock created when the 20th failure is recorded, for 15 minutes
3. **ID number (any phone):** 20 failures within 15 minutes → lock created when the 20th failure is recorded, for 15 minutes. So someone who knows an ID number cannot try many phone numbers. The key of the lock is the HMAC, never the ID number
4. **IP address:** 200 failures within 15 minutes → lock created when the 200th failure is recorded, for 15 minutes. The number is high because many students can share one address. Skipped if there is no trusted IP. IPv6 is counted by its /64 network, because one visitor owns a whole /64 and could use a new address for each attempt. The audit log keeps the full address

**Implementation with RateLimitLock table:**

Every attempt has two steps. `beginAttempt` runs before the account is looked up: it checks the locks and counts the attempt in one transaction. Then `failAttempt` or `succeedAttempt` records the result. The code is shown in one piece for reading; in the project, its Prisma calls go in `src/lib/db/queries/rate-limits.ts`.

```typescript
// src/lib/auth/rate-limit.ts
const WINDOW_MS = 15 * 60 * 1000
const PENDING_MS = 60 * 1000 // An older attempt without a result belongs to a server that stopped

export type AttemptInput = {
  phoneNumber: string
  idNumberHmac: string
  ipAddress: string | null // null: no trusted IP, so the IP limit is skipped
}
export type Attempt = AttemptInput & { id: string }

const phoneIdKey = (phoneNumber: string, idNumberHmac: string) =>
  `phone-id:${phoneNumber}:${idNumberHmac}`

function tiersFor({ phoneNumber, idNumberHmac, ipAddress }: AttemptInput) {
  const tiers: Tier[] = [ // { name, key, limit, where }
    { name: 'phone_id', key: phoneIdKey(phoneNumber, idNumberHmac), limit: 5, where: { phoneNumber, idNumberHmac } },
    { name: 'phone', key: `phone:${phoneNumber}`, limit: 20, where: { phoneNumber } },
    { name: 'id_number', key: `id:${idNumberHmac}`, limit: 20, where: { idNumberHmac } },
  ]
  if (ipAddress !== null) {
    const network = getIpNetwork(ipAddress)
    tiers.push({ name: 'ip', key: `ip:${network}`, limit: 200, where: { ipAddress: network } })
  }
  return tiers
}

// Makes requests with the same key wait for each other until the transaction ends.
async function serialize(tx: Prisma.TransactionClient, keys: string[]) {
  for (const key of keys) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`
  }
}

type Refusal = 'auth.rateLimited' | 'auth.busy'

async function findRefusal(tx: Prisma.TransactionClient, tiers: Tier[], now: Date): Promise<Refusal | null> {
  const lock = await tx.rateLimitLock.findFirst({
    where: { identifier: { in: tiers.map((t) => t.key) }, lockedUntil: { gt: now } },
  })
  if (lock) return 'auth.rateLimited'

  let refusal: Refusal | null = null
  for (const tier of tiers) {
    // failed: successful = false, from the last 15 minutes; pending: successful = null, from the last minute
    const { failed, pending } = await countAttempts(tx, tier.where, {
      failedSince: new Date(now.getTime() - WINDOW_MS),
      pendingSince: new Date(now.getTime() - PENDING_MS),
    })
    if (failed >= tier.limit) return 'auth.rateLimited'
    if (failed + pending >= tier.limit) refusal = 'auth.busy'
  }
  return refusal
}

export async function beginAttempt(input: AttemptInput): Promise<BeginResult> {
  const tiers = tiersFor(input)
  const waitUntil = performance.now() + MAX_WAIT_MS // 3 seconds

  for (let delay = 100; ; delay *= 2) {
    // The check outside the transaction is not needed for safety: refused requests end here,
    // without waiting for each other and without using up the database connections
    const result = (await findRefusal(db, tiers, new Date())) ?? (await tryToBegin(input, tiers))
    if (typeof result !== 'string') return { success: true, data: result }

    const timeLeft = waitUntil - performance.now()
    if (result === 'auth.rateLimited' || timeLeft <= 0) return { success: false, error: result }
    // Attempts being checked usually end soon. No connection is used while waiting.
    await sleep(Math.min(delay * (0.5 + Math.random()), timeLeft))
  }
}

function tryToBegin(input: AttemptInput, tiers: Tier[]): Promise<Attempt | Refusal> {
  return db.$transaction(async (tx) => {
    await serialize(tx, tiers.map((t) => t.key))
    const now = new Date()
    const refusal = await findRefusal(tx, tiers, now)
    if (refusal) return refusal // nothing is recorded

    // The attempt keeps the full address for the audit log, but only the network is stored to count by
    const ipAddress = input.ipAddress && getIpNetwork(input.ipAddress)
    const { id } = await tx.loginAttempt.create({
      data: { ...input, ipAddress, attemptedAt: now, successful: null },
    })
    return { ...input, id }
  })
}

export async function failAttempt(attempt: Attempt, userId: string | null): Promise<void> {
  const { ipAddress } = attempt
  const tiers = tiersFor(attempt)
  await db.$transaction(async (tx) => {
    await serialize(tx, tiers.map((t) => t.key))
    const now = new Date()
    // Fails if the attempt already has a result, so it is never counted twice
    await tx.loginAttempt.update({ where: { id: attempt.id, successful: null }, data: { successful: false } })
    await recordAuditLog(tx, userId, 'login_failed', {}, ipAddress)

    for (const tier of tiers) {
      const failures = await tx.loginAttempt.count({
        where: {
          ...tier.where,
          attemptedAt: { gt: new Date(now.getTime() - WINDOW_MS) },
          successful: false,
        },
      })
      if (failures < tier.limit) continue

      const active = await tx.rateLimitLock.findFirst({
        where: { identifier: tier.key, lockedUntil: { gt: now } },
      })
      if (active) continue // one lock, one audit entry

      const lockedUntil = new Date(now.getTime() + WINDOW_MS)
      await tx.rateLimitLock.upsert({
        where: { identifier: tier.key },
        create: { identifier: tier.key, lockedUntil },
        update: { lockedUntil },
      })
      await recordAuditLog(tx, userId, 'login_rate_limited', { tier: tier.name }, ipAddress)
    }
  })
}

// First in the login transaction, before any row is locked
export async function lockAttempt(tx: Prisma.TransactionClient, attempt: Attempt): Promise<void> {
  await serialize(tx, [phoneIdKey(attempt.phoneNumber, attempt.idNumberHmac)])
}

// Runs inside the login transaction, after lockAttempt.
export async function succeedAttempt(tx: Prisma.TransactionClient, attempt: Attempt): Promise<void> {
  const { id, phoneNumber, idNumberHmac } = attempt
  await tx.loginAttempt.deleteMany({ where: { phoneNumber, idNumberHmac, successful: false } })
  await tx.rateLimitLock.deleteMany({ where: { identifier: phoneIdKey(phoneNumber, idNumberHmac) } })
  await tx.loginAttempt.update({ where: { id, successful: null }, data: { successful: true } })
}
```

**Concurrent request safety:** The advisory locks make parallel requests for the same phone + ID, phone, ID or IP run `beginAttempt` one at a time, and each one counts the attempts still being checked. So no more than 5, 20, 20 or 200 pairs of numbers can be checked at once. If the server stops during a check, the attempt stays `null` and holds its place for only 1 minute, so nobody sees the busy message for long. A check takes less than a second, and the time limits of the database end a stuck one long before that. If an older attempt gets its result anyway, `failAttempt` and `succeedAttempt` work as always: a failure counts from the start of its attempt, for 15 minutes.

**Busy is not locked:** Attempts still being checked hold a place, because each of them may fail. When they fill a limit that the failures alone do not reach, a new attempt waits up to 3 seconds for a free place, so that many correct logins at the same moment from one IP all succeed. If there is still no place, the answer is `auth.busy` and nothing is recorded. It depends only on the attempts, never on the account, so it does not show whether an account exists.

**Isolation:** These transactions always use `ReadCommitted`, so a transaction that waited sees what the one before it saved.

**When the database fails or is too slow:** `beginAttempt` throws, and the account must not be looked up. If `failAttempt` throws, the attempt stays `null` and still counts for 1 minute.

**Lock order:** Always take the advisory locks first (phone + ID, then phone, then ID, then IP), then the queue of the user, and row locks after them. Each transaction takes at most one key of each kind, so two transactions can never wait for each other in a circle.

**Clearing:** The cleared failures also leave the phone, ID and IP counts, because they are the same records. Phone, ID and IP locks that already exist stay until they expire. The audit log keeps every `login_failed` entry.

## Security Decisions

### Login Without a Password

The owner decided on 2026-12-27 that the phone number and the ID number are the whole login, for every role. The ID number is therefore the secret of the account:

- **Never next to each other:** a phone number is never shown or sent together with any part of the ID number, except to admin.
- **What protects the login:** the four rate limits, one message for every wrong pair, a session that ends when admin changes one of the numbers, and deactivation.
- **What the site cannot stop:** someone who knows both numbers of a person can log in as that person, also as an admin. A phone number is no secret, and an ID number has only 9 digits and is written on many documents. Every limit can also be used to lock out a person whose phone or ID number is known, for 15 minutes each time.

### Numbers of Another Form

Requirement 23. The owner decided it on 2026-12-28.

**One form for each number, made in one place.** `normalizePhoneNumber()` and `normalizeIdNumber()` run when a number is saved, at the login and in the search. The HMAC, the unique index and the keys of the four locks get only their result, so nothing else had to change. Both first change Arabic digits to 0-9 and leave out spaces, dashes, dots, slashes, brackets and signs without a shape (a number copied from the contacts of a phone in Arabic has some).

| | Usual form, no warning | Other form, admin gets a warning |
|---|---|---|
| Phone | 05 and 8 digits, also typed with 970 or 972 | `+`, the country code and the number: `^\+[1-9][0-9]{7,14}$` (E.164 has at most 15 digits) |
| ID number | 9 digits | `^[0-9A-Z]{6,20}$` |

- **A foreign number needs the +.** Without it, 0791234567 can be a number of Jordan or of ten other countries, and admin and student would write it in two ways. 00 in place of + is refused too: 00599123456 is far more often 0599123456 with a 0 too much than a number of Curaçao. The message says how to write it, and a wrong form is no failed attempt.
- **970 and 972 stay strict.** +9720599123456 is a typing mistake, and accepting it would give one phone two forms.
- **The 0 after a country code stays** (+962 0791234567 and +962 791234567 are two numbers for the site): some countries need it. So the dialog of W57 shows the phone number as it will be saved. The dialog of W58 does not show the ID number, because of 13.1.
- **Other letters are refused, not left out.** Without this أب123456 would become 123456, a weaker secret that also looks like the number of somebody else. O and 0 stay different.
- **The old numbers do not change.** Every text that the old rules accepted gives the same result as before. `normalize.test.ts` has a copy of the old rules and compares them over some thousand texts, and one HMAC is written in the test.

**At least 6 characters, also for admin.** The rule "warn, never block" is about academic rules. This is the protection of an account: the phone number is no secret, so the ID number is all that keeps others out. After 20 wrong tries a phone is locked for 15 minutes, which leaves 1,920 tries a day. All 10,000 numbers with 4 digits are tried in about 5 days, and 100,000 with 5 digits in 52 days. With 6 digits it is more than a year, with every try in the audit log and an alarm. Passports have 6 to 9 characters, so 7 would refuse real ones.

**The last characters.** `extractLast4Digits()` gives half of the number at most: 3 of 6 or 7, and 4 from 8 on. With 4 of 6 digits only 100 numbers would be left for somebody who sees the list of admin or an old backup.

**The database** has the same rules as CHECK constraints (migration `20261228220000_numbers_of_another_form`). They replace the two rules with the same names of the migration `20261228160100_account_rules`, which know only the usual numbers. `npm run check:data` stays right with both kinds.

**Warnings.** The account forms keep their one way: `changeAccount()`, not `runChange()`, which may not run while a user row is locked (§6.1 of `academic-structure`). They use the same groups, fingerprints and dialog. `editAccount` compares with the locked row first, so a foreign number that stays gives no warning again.

**The login page.** The field keeps the number keyboard. The button below it changes only `inputmode`, and shows only on a device without a mouse. Whoever types a digit too few gets the question of 23.9 in place of a failed attempt, as before this change. A number with letters or of 9 digits is sent at once.

**In a text.** `hideNumbers()` in `src/lib/security` puts "…" in place of what looks like a phone or ID number, also of another form, before a reason or a name goes into the audit log (21.5 of `academic-structure`). The name of an account that has such a number is refused (13.8).

**Known and accepted:** an ID number of 6 digits alone stays in a reason, because it looks like any other number, and so does a passport number with less than 5 digits. A passport of the USA has 9 digits, so it gives no warning. If it were equal to an ID number here, the second person would get "رقم الهوية مستخدم بالفعل".

### ID Number Protection

**HMAC-SHA256 for deterministic hashing:**
- Enables uniqueness constraint in database
- Enables efficient lookup by phone + ID
- Cannot be reversed without the secret
- Deterministic: same input always produces same output

**Separate last 4 digits storage:**
- Display purposes only (****1234), and only for admin next to a phone number
- Never used for authentication or lookup

**HMAC_SECRET rotation:**
- **Not supported** in this design
- Secret must be backed up and never changed
- Changing it breaks login for all users (HMACs become invalid)
- Document this limitation in deployment guide

### Session Management

**Token generation:**

```typescript
import { randomBytes } from 'crypto'

export function generateSessionToken(): string {
  return randomBytes(32).toString('hex') // 64 hex characters
}
```

**One session per user:** `Session.userId` is unique, so the database refuses a second session. `createSession` replaces the old one in a single statement (`INSERT ... ON CONFLICT DO UPDATE`), so parallel logins cannot fail, and the last one wins.

**Token storage:**
- Original token sent as HTTP-only cookie
- Hash of token stored in database (SHA-256)
- Prevents token theft from database compromise

**Cookie attributes:**
```typescript
{
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  maxAge: rememberMe ? 30 * 24 * 60 * 60 : 24 * 60 * 60,
  path: '/'
}
```

### Authorization Model

**Role hierarchy:**
- ADMIN: Full access to everything
- TEACHER: Access to assigned offerings only
- STUDENT: Access to own data only

**Server-side enforcement:**
- Every page component checks authorization before rendering
- Every Server Action checks authorization before executing
- Every API route checks authorization in handler

**Example:**

```typescript
// src/app/admin/accounts/page.tsx
export default async function AccountsPage() {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])
  
  // Page content
}

// src/app/actions/account-management.ts
export async function editUserName(userId: string, newName: string) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])
  
  // Business logic
}
```

### Security Headers

Two places, because only one of the headers changes with each request:

| Header | Value | Set in |
|--------|-------|--------|
| Content-Security-Policy | See below | `src/proxy.ts` |
| Cache-Control | `private, no-store`, the default for everything the server makes. Pages of Next.js send their own, which also has `no-store` | `src/proxy.ts` |
| X-Content-Type-Options | `nosniff` | `next.config.ts` |
| Referrer-Policy | `same-origin`: other sites never see an address of this site. Not `no-referrer`, which removes the Origin that the check of Server Actions needs | `next.config.ts` |
| Permissions-Policy | `camera=(), microphone=(), geolocation=(), payment=()` | `next.config.ts` |
| Strict-Transport-Security | `max-age=31536000`, only in production. Without `includeSubDomains` and `preload`, because other sites of the academy may use the same domain | `next.config.ts` |

`poweredByHeader: false` removes X-Powered-By.

**Content-Security-Policy:**

```
default-src 'self'; script-src 'self' 'nonce-<random>' 'strict-dynamic'; style-src 'self' 'nonce-<random>';
object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

- **Nonces, not `'unsafe-inline'`:** Next.js puts inline scripts in every page. Without a nonce the policy would have to allow every inline script, also one that an attacker adds. The usual price of nonces is that no page can be static. Here every page reads the session or the address anyway, so they cost nothing. Next.js reads the nonce from the request header and adds it to its own scripts.
- **Consequences:** a static page would not work, so every page must be dynamic (`await connection()` if nothing else makes it so; the 404 page reads the cookie). That is why there are own pages `src/app/global-not-found.tsx`, `src/app/not-found.tsx` and `src/app/error.tsx`: those of Next.js are static or use inline styles, and are in English. `src/app/global-error.tsx` replaces the whole document when the layout fails. Its buttons are plain forms, which load the address or the start page again. An error outside the rendering, for example in the proxy, and an address that Next.js cannot read get `src/pages/_error.tsx` with `src/pages/_document.tsx`, the only pages of the Pages Router: the App Router has no way to replace the English ones of Next.js. `style` attributes in the HTML are blocked: use Tailwind classes. A `<script>` of our own needs the nonce, but there should be none.
- **Development** also needs `'unsafe-eval'` for React and `'unsafe-inline'` for styles.
- **Another origin** is added only to the directive that needs it, in the list in `src/proxy.ts`. The books need none: all their files come from the site itself (`books-library` 10.1).
- The proxy runs for every request except the built files and the fonts, images and pdfjs files, also for prefetches: a page without the policy could otherwise be opened from the prefetch cache. It makes no permission decisions; those stay in the page, action or route.

**Requests from other sites (CSRF):** the session cookie is SameSite=Lax, and Next.js refuses a Server Action when the Origin header is not the host of the site. Every browser sends Origin with a POST. A request without it does not come from a browser form of another site, and runs without the protection of the Origin check, but it has no cookie of a victim either. API route handlers have no such check: each one that changes data must compare Origin itself.

## Testing Strategy

### Unit Tests (Vitest)

**Coverage targets:**
- HMAC computation: 100%
- Phone normalization: 100%
- Rate limiting logic: 100% (integration tests, because it depends on database locks)

**Example tests:**

```typescript
// tests/unit/security/normalize.test.ts
describe('normalizePhoneNumber', () => {
  it.each([
    ['0599123456', '0599123456'],
    ['9725 99 123 456', '0599123456'],
    ['+972599123456', '0599123456'],
    ['00972599123456', '0599123456'],
    ['970599123456', '0599123456'],
    ['+970599123456', '0599123456'],
    ['٠٥٩٩١٢٣٤٥٦', '0599123456'],  // Arabic digits
  ])('normalizes %s to %s', (input, expected) => {
    expect(normalizePhoneNumber(input)).toBe(expected)
  })
  
  it('returns null for invalid formats', () => {
    expect(normalizePhoneNumber('123')).toBeNull()
    expect(normalizePhoneNumber('06xxxxxxxx')).toBeNull()
  })
})
```

### Integration Tests (Vitest + Test Database)

**Test database setup:**
- Separate PostgreSQL database for tests
- The audit triggers block DELETE and TRUNCATE, so tests never clean tables
- Migrate one template database once, then recreate the test database from it before each test file: `DROP DATABASE IF EXISTS ...; CREATE DATABASE ... TEMPLATE ...`
- Tests in the same file use different phone and ID numbers

**Key scenarios:**

```typescript
// tests/integration/login.test.ts
describe('loginUser', () => {
  it('succeeds with valid credentials', async () => {
    // Create test user
    // Attempt login
    // Verify session created
    // Verify audit log
  })
  
  it('gives one answer when only the phone or only the ID is right', async () => {
    // Create test user
    // Attempt login with one wrong number
    // Verify no session created
    // Verify LoginAttempt recorded
  })
  
  it('enforces rate limiting after 5 failures', async () => {
    // Create test user
    // Make 5 failed login attempts
    // Attempt 6th login, with the account active again
    // Verify rejection due to rate limit
  })
})

// tests/integration/rate-limit.test.ts
describe('rate limiting', () => {
  it('creates the lock and one audit entry when the 5th failure is recorded', async () => {})
  it('checks at most 5 when 20 requests arrive in parallel', async () => {})
  it('lets 100 correct logins from one IP in at the same moment', async () => {})
  it('answers busy, not locked, while attempts still being checked fill a limit', async () => {})
  it('locks an ID number after 20 failures with different phones, also in parallel', async () => {})
  it('clears failures and the phone+ID lock after success', async () => {})
  it('skips only the IP limit when there is no trusted IP', async () => {})
})
```

### E2E Tests (Playwright)

**Browser testing:**
- Test on Chromium (desktop and mobile viewports)
- Minimum mobile viewport: 360×640px
- Test Arabic text rendering and RTL layout

**Critical paths:**

```typescript
// tests/e2e/login-flow.spec.ts
test('complete login flow', async ({ page }) => {
  await page.goto('/login')
  
  await page.fill('[name="phoneNumber"]', '0599123456')
  await page.fill('[name="idNumber"]', '123456789')
  await page.click('button:has-text("تسجيل الدخول")')
  
  await expect(page).toHaveURL('/student/dashboard')
  await expect(page.locator('text=مرحبًا')).toBeVisible()
})

test('rate limiting shows error message', async ({ page }) => {
  await page.goto('/login')
  
  // Make 5 failed attempts
  for (let i = 0; i < 5; i++) {
    await page.fill('[name="phoneNumber"]', '0599999999')
    await page.fill('[name="idNumber"]', '999999999')
    await page.click('button:has-text("تسجيل الدخول")')
    await page.waitForSelector('text=بيانات الدخول غير صحيحة')
  }
  
  // 6th attempt should show rate limit message
  await page.fill('[name="phoneNumber"]', '0599999999')
  await page.fill('[name="idNumber"]', '999999999')
  await page.click('button:has-text("تسجيل الدخول")')
  
  await expect(page.locator('text=حاول مرة أخرى بعد 15 دقيقة')).toBeVisible()
})

// tests/e2e/arabic-rtl.spec.ts
test('interface displays RTL correctly', async ({ page }) => {
  await page.goto('/login')
  
  const html = page.locator('html')
  await expect(html).toHaveAttribute('dir', 'rtl')
  await expect(html).toHaveAttribute('lang', 'ar')
  
  // Phone and ID inputs should have dir="ltr" for numeric entry
  const phoneInput = page.locator('[name="phoneNumber"]')
  await expect(phoneInput).toHaveAttribute('dir', 'ltr')
  
  const idInput = page.locator('[name="idNumber"]')
  await expect(idInput).toHaveAttribute('dir', 'ltr')
})
```

### Permission Tests

**Matrix testing:** Test every protected route against all three roles

```typescript
// tests/integration/permissions.test.ts
describe('authorization enforcement', () => {
  const routes = [
    { path: '/admin/accounts', allowedRoles: ['ADMIN'] },
    { path: '/admin/dashboard', allowedRoles: ['ADMIN'] },
    { path: '/teacher/dashboard', allowedRoles: ['TEACHER'] },
    { path: '/student/dashboard', allowedRoles: ['STUDENT'] },
  ]
  
  const roles: Role[] = ['ADMIN', 'TEACHER', 'STUDENT']
  
  for (const route of routes) {
    for (const role of roles) {
      const shouldAllow = route.allowedRoles.includes(role)
      
      it(`${shouldAllow ? 'allows' : 'denies'} ${role} access to ${route.path}`, async () => {
        // Create session for user with role
        // Request route
        // Verify response
      })
    }
  }
})
```

## Correctness Properties

### Property 1: ID Number Uniqueness

**Statement:** For any two users u1 and u2, if u1.idNumberHmac = u2.idNumberHmac, then u1.id = u2.id (they are the same user).

**Validates: Requirements 2.2, 4.3, 7.3**

**Test approach:**
- Attempt to create two users with same ID number
- Verify second creation fails with "رقم الهوية مستخدم بالفعل"
- Property-based test: generate random ID numbers, verify constraint

### Property 2: Session Token Uniqueness

**Statement:** For any two sessions s1 and s2, if s1.tokenHash = s2.tokenHash, then s1.id = s2.id (they are the same session).

**Validates: Requirements 2.5, 10.12**

**Test approach:**
- Property-based test with random token generation
- Verify cryptographic randomness produces unique tokens

### Property 3: Rate Limiting Consistency

**Statement:** For any phone + ID combination that has F failed attempts within 15 minutes where F >= 5, the next login attempt is rejected until 15 minutes have passed since the 5th failure. This also holds for parallel requests.

**Validates: Requirements 11.1, 11.2, 11.9, 11.13**

**Test approach:**
- Create sequence of failed attempts
- Verify the 5th failure creates the lock, and the 6th and subsequent attempts are blocked
- Advance time by 15 minutes, verify unblocked
- Test all four limits (phone+ID, phone, ID, IP)

### Property 4: Same Answer for Wrong Numbers

**Statement:** For any phone P and ID number I that do not belong together to one account, the login answers `auth.invalidCredentials`, also when P or I alone belongs to an account.

**Validates: Requirements 10.5, 11.8**

**Test approach:**
- Right phone with a wrong ID, wrong phone with a right ID, the phone of one user with the ID of another, and two unknown numbers
- Verify the same message and the same recorded data

### Property 5: Audit Log Immutability

**Statement:** Once an audit log entry is created, every UPDATE, DELETE or TRUNCATE on it fails with an error.

**Validates: Requirements 2.12, 14.12**

**Test approach:**
- Create audit log entry
- Attempt UPDATE query on entry
- Attempt DELETE query on entry
- Attempt TRUNCATE on the table
- Verify each one fails with an error and the entry is unchanged

### Property 6: No Session With Old Numbers

**Statement:** After admin changed the phone or ID number of user U, no session of U exists that was made before the change, except the session of an admin who changed their own numbers.

**Validates: Requirements 7.5, 7.6**

**Test approach:**
- Change a number while a login with the old numbers waits, and the other way round
- Verify that no session is left

### Property 7: Phone Normalization Idempotence

**Statement:** For any input phone number P, normalizePhoneNumber(normalizePhoneNumber(P)) = normalizePhoneNumber(P).

**Validates: Requirements 21.1, 21.2**

**Test approach:**
- Property-based test with random phone inputs
- Verify normalization is idempotent
- Verify all accepted formats normalize to 05XXXXXXXX

### Property 8: Session Invalidation on Deactivation

**Statement:** When a user U is deactivated, all active sessions for U are deleted.

**Validates: Requirements 5.2, 12.8**

**Test approach:**
- Create user with active session
- Deactivate user
- Verify session no longer valid
- Verify requireAuth rejects a deactivated user even if a session record exists

## Deployment Notes

### Environment Variables

**Required for production:**
- `DATABASE_URL`: PostgreSQL connection string
- `HMAC_SECRET`: 32+ character random string for ID number HMAC (MUST BE BACKED UP AND NEVER CHANGED)
- `TRUSTED_IP_HEADER`: Header name set by hosting proxy for client IP, e.g. 'x-real-ip'. No default: if it is missing, the IP limit is skipped and a configuration error is logged
- `NODE_ENV`: "production"

**Only for `npm run seed:prod` on the computer of a developer (the app starts without them). Never on the real server: there `npm run create-admin` asks for the values, and no ID number stands in a file:**
- `ADMIN_NAME`: Full name for first admin account
- `ADMIN_PHONE`: Phone number for first admin account
- `ADMIN_ID_NUMBER`: ID number for first admin account

**Startup check:** `src/instrumentation.ts` validates the environment when the server starts and calls `process.exit(1)` if it is invalid. Only throwing an error is not enough: Next.js keeps running and answers with status 500.

**Generate secrets:**
```bash
openssl rand -hex 32  # For HMAC_SECRET
```

**CRITICAL: HMAC_SECRET backup:**
- Store in secure password manager
- Include in disaster recovery documentation
- Never change after initial deployment
- Changing it breaks login for all users

### Database Migration

```bash
# Production
npm run prisma:migrate deploy

# Development
npm run prisma:migrate dev
```

### Seed Scripts

**The first admin on the real server (one-time):**
```bash
npm run create-admin
```
Prints that the admin can log in. It never prints the phone or ID number.

**The first admin from the three `ADMIN_` lines of `.env`, only on the computer of a developer:**
```bash
npm run seed:prod
```

**Development seed (repeatable):**
```bash
npm run seed:dev
```
Refuses to run if NODE_ENV=production.

### Arabic Font Setup

Include IBM Plex Sans Arabic or Noto Sans Arabic in public/fonts/ and preload in layout:

```tsx
// src/app/layout.tsx
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html dir="rtl" lang="ar">
      <head>
        <link
          rel="preload"
          href="/fonts/IBMPlexSansArabic-Regular.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body>{children}</body>
    </html>
  )
}
```

## Future Enhancements (Out of Scope)

- Remember me device management (view/revoke devices)
- Two-factor authentication (2FA)
- Social login (OAuth)
- Session activity log (IP, user agent, login time)
- Gradual lockout (exponential backoff after rate limit)
- CAPTCHA after repeated failures
