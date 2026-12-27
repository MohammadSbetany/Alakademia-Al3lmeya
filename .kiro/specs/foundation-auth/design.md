# Design Document

## Overview

The foundation-auth system establishes the core infrastructure for الأكاديمية العلمية للعلوم الشرعية web application. It provides project initialization with Next.js 16, database schema with Prisma and PostgreSQL, Arabic RTL layout foundation, role-based authentication with password and activation code security, account management, rate limiting, session management, and audit logging.

The system uses a three-tier rate limiting strategy to protect against brute-force attacks while accommodating shared phones and networks common in educational settings. ID numbers are secured using HMAC-SHA256 for lookup and uniqueness, with only the last 4 digits stored separately for display.

Authentication is separated into two flows: account activation (first login or after reset) and regular login. Both flows share the same rate limits and the same failure counts to prevent abuse.

### Key Technical Decisions

1. **Next.js 16.5.3** with App Router for server components and built-in security
2. **Prisma 7.10.1** with PostgreSQL 16 for type-safe database access
3. **argon2id** for password hashing (memory-hard, resistant to GPU attacks)
4. **HMAC-SHA256** for ID number lookup (deterministic, enables uniqueness constraint)
5. **Fixed session expiry** (24 hours or 30 days) rather than sliding windows
6. **Database-level immutability** for audit logs (using triggers that raise an error)
7. **Separate activation page** to prevent UI complexity and improve security messaging

## Glossary

| Term | Meaning |
|------|---------|
| HMAC-SHA256 | Hash-based Message Authentication Code using SHA-256; produces deterministic hash for a given input and secret |
| argon2id | Password hashing algorithm combining argon2i and argon2d; resistant to GPU and side-channel attacks |
| Session token | Cryptographically random identifier for an authenticated session; hashed before storage |
| Activation code | 6-digit numeric code; hashed before storage; expires in 7 days; invalidated after 5 wrong attempts |
| Rate limiting window | 15-minute sliding window for counting failed login/activation attempts |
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
| Password hashing | @node-rs/argon2 | 2.2.2 | argon2id implementation for Node.js |
| Unit tests | vitest | 5.1.2 | Fast unit test runner |
| E2E tests | @playwright/test | 1.66.1 | Browser automation |

**Node.js requirement:** 24 or newer, set in package.json as `"engines": { "node": ">=24.0.0" }`. Do not use Node.js 25: Vitest 5.1.2 does not support it.

**Version selection rationale:**
- Next.js 16.5.3: Latest stable patch (avoids critical vulnerability in 15.x)
- Prisma 7.10.1: Approved 7.x version, the same for the client, CLI and adapter. `overrides` in package.json pins patched versions of two packages the CLI uses, `effect` 3.22.6 and `mysql2` 3.27.0. Remove them when a newer Prisma no longer needs them
- TypeScript 7.1.2: Latest stable with full Next.js 16 support
- Tailwind 4.3.5: Native RTL support, improved logical properties; configured in `globals.css`, so no `tailwind.config.ts`
- argon2: Recommended by OWASP for password storage (over bcrypt or scrypt)

### Project Structure

```
alakademia-al3lmeya/
├── src/
│   ├── app/                    # Next.js App Router pages
│   │   ├── login/
│   │   │   └── page.tsx
│   │   ├── activate/
│   │   │   └── page.tsx
│   │   ├── 403/
│   │   │   └── page.tsx        # Unauthorized access page
│   │   ├── actions/            # Server Actions
│   │   │   ├── auth.ts         # Login, activation, logout
│   │   │   └── account-management.ts # Create, edit, deactivate, reactivate, reset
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
│   │   ├── not-found.tsx       # The 404 page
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
│   │   │   ├── password.ts     # Password hashing/verification
│   │   │   ├── activation.ts   # Activation code generation/validation
│   │   │   ├── activate-account.ts # The activation flow
│   │   │   ├── login-user.ts   # The login flow
│   │   │   ├── login-steps.ts  # What login and activation share: read phone + ID, save the login
│   │   │   ├── form-rules.ts   # Rules of the form fields, for the browser and the server
│   │   │   ├── rate-limit.ts   # Rate limiting logic
│   │   │   └── permissions.ts  # Authorization helpers
│   │   ├── db/
│   │   │   ├── index.ts        # Prisma client singleton
│   │   │   └── queries/
│   │   │       ├── users.ts
│   │   │       ├── sessions.ts
│   │   │       ├── activation-codes.ts
│   │   │       ├── rate-limits.ts
│   │   │       └── audit-logs.ts
│   │   ├── security/
│   │   │   ├── index.ts        # Public API
│   │   │   ├── hmac.ts         # ID number HMAC computation
│   │   │   ├── normalize.ts    # Phone and ID number normalization
│   │   │   ├── ip.ts           # Trusted client IP address
│   │   │   └── log-error.ts    # Keeps the details of errors out of the log
│   │   ├── accounts/           # Account list, create, edit, deactivate, reactivate, reset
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
│   │   │   ├── TextLink.tsx
│   │   │   ├── ButtonLink.tsx
│   │   │   ├── Select.tsx, Pagination.tsx, StatusBadge.tsx
│   │   │   └── ConfirmDialog.tsx
│   │   ├── auth/
│   │   │   ├── AuthPage.tsx    # Frame of the login and activation pages
│   │   │   ├── ActivationForm.tsx
│   │   │   ├── LoginForm.tsx
│   │   │   └── use-auth-form.ts # Browser checks, errors and focus of both forms
│   │   ├── accounts/
│   │   │   ├── AccountFilters.tsx
│   │   │   ├── AccountList.tsx
│   │   │   ├── AccountActions.tsx # Deactivate, reactivate and reset buttons
│   │   │   ├── CreateAccountForm.tsx, EditAccountForm.tsx
│   │   │   ├── ActivationCodeNotice.tsx # Shows a code once, after creating and after a reset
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
│   │   ├── auth/
│   │   │   ├── password.test.ts
│   │   │   └── hmac.test.ts
│   │   └── security/
│   │       └── normalize.test.ts
│   ├── integration/
│   │   ├── login.test.ts
│   │   ├── activation.test.ts
│   │   ├── rate-limit.test.ts
│   │   ├── audit-log.test.ts
│   │   ├── permissions.test.ts
│   │   └── account-management.test.ts
│   └── e2e/
│       ├── login-flow.spec.ts
│       ├── activation-flow.spec.ts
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
  passwordHash    String?          @map("password_hash") // Null until first activation
  role            Role
  createdAt       DateTime         @map("created_at") @default(now()) @db.Timestamptz(3)
  updatedAt       DateTime         @map("updated_at") @updatedAt @db.Timestamptz(3)
  deactivatedAt   DateTime?        @map("deactivated_at") @db.Timestamptz(3)

  session         Session?
  activationCodes ActivationCode[]
  auditLogs       AuditLog[]

  @@index([phoneNumber, idNumberHmac]) // Compound index for login lookup
  @@map("users")
}

model ActivationCode {
  id              String           @id @default(uuid()) @db.Uuid
  userId          String           @map("user_id") @db.Uuid
  codeHash        String           @map("code_hash") // 6-digit code, hashed with argon2
  expiresAt       DateTime         @map("expires_at") @db.Timestamptz(3)
  usedAt          DateTime?        @map("used_at") @db.Timestamptz(3)
  cancelledAt     DateTime?        @map("cancelled_at") @db.Timestamptz(3) // Set when a newer code replaces this one
  attempts        Int              @default(0) // Track failed attempts
  createdAt       DateTime         @map("created_at") @default(now()) @db.Timestamptz(3)

  user            User             @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, createdAt])
  @@map("activation_codes")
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
  attemptType     String           @map("attempt_type") // "login" or "activation"

  @@index([phoneNumber, idNumberHmac, attemptedAt])
  @@index([phoneNumber, attemptedAt])
  @@index([ipAddress, attemptedAt])
  @@map("login_attempts")
}

model RateLimitLock {
  id              String           @id @default(uuid()) @db.Uuid
  identifier      String           @unique // "phone-id:<phone>:<hmac>", "phone:<phone>", "ip:<IPv4 address>" or "ip:<IPv6 network>/64"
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
// src/lib/db/index.ts (the singleton wrapper is omitted here)
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@/generated/prisma/client'
import { env } from '@/lib/config/env'

const adapter = new PrismaPg({
  // Read on the first query, not on import, so the build does not need the variable
  get connectionString() {
    return env.DATABASE_URL
  },
  // Waiting for a free connection ends after 5 seconds
  connectionTimeoutMillis: 5_000,
  // The adapter sends and reads dates without their offset, so the connection must use UTC.
  // PostgreSQL ends waiting for a lock after 5 seconds, and a transaction that does nothing after 15
  options: '-c TimeZone=UTC -c lock_timeout=5000 -c idle_in_transaction_session_timeout=15000',
})
export const db = new PrismaClient({
  adapter,
  transactionOptions: { maxWait: 5_000, timeout: 10_000 },
})
```

**Time limits:** Prisma's own `timeout` does not stop a query that is already waiting. Without the limits above, one stuck transaction can use up the connection pool (10 connections) and stop the whole site. When a limit is reached, the query throws and the request is refused.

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

**Activation code attempts limit:**

```sql
-- Check constraint on activation_codes
ALTER TABLE activation_codes
ADD CONSTRAINT activation_attempts_limit
CHECK (attempts <= 5);
```

## Components and Interfaces

### Authentication Module

**Location:** `src/lib/auth/`

```typescript
// src/lib/auth/index.ts
export {
  createSession, validateSession, deleteSession, deleteUserSessions,
  readSessionCookie, setSessionCookie, clearSessionCookie,
} from './session'
export { hashPassword, verifyPassword, runDummyPasswordCheck } from './password'
export { issueActivationCode, checkActivationCode } from './activation'
export { activateWithCode } from './activate-account'
export { loginWithPassword } from './login-user'
export { beginAttempt, failAttempt, succeedAttempt, clearPhoneIdFailures } from './rate-limit'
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
// Only what pages need: never the phone number, the HMAC or the password hash
export type CurrentUser = { id: string; fullName: string; role: Role }
export async function validateSession(token: string): Promise<CurrentUser | null>

export async function deleteSession(token: string): Promise<void>
export async function deleteUserSessions(tx: Prisma.TransactionClient, userId: string): Promise<void>

// The cookie. Setting and clearing work only in a Server Action or an API route
export async function readSessionCookie(): Promise<string | undefined>
export async function setSessionCookie(token: string, rememberMe: boolean): Promise<void>
export async function clearSessionCookie(): Promise<void>

// src/lib/auth/password.ts
// Both change Arabic and Persian digits to 0-9 first, so a password works on every keyboard
export async function hashPassword(password: string): Promise<string>
export async function verifyPassword(hash: string, password: string): Promise<boolean>
export async function runDummyPasswordCheck(): Promise<void> // Constant-time dummy for timing attacks

// src/lib/auth/activation.ts
// Sets cancelledAt on older unused codes, stores the new code's hash and returns the code.
// Locks the user row first, so two codes made at the same moment cannot both stay open
export async function issueActivationCode(tx: Prisma.TransactionClient, userId: string): Promise<string>

// Increases attempts atomically, then compares the code. With no user or no usable code,
// it runs a dummy argon2id check and returns 'incorrect'. Every try counts, also a correct one.
export async function checkActivationCode(
  userId: string | null,
  code: string
): Promise<{ valid: true; codeId: string } | { valid: false; reason: 'incorrect' | 'expired' }>

// src/lib/auth/activate-account.ts and login-user.ts
// The whole flows, without the cookie and the redirect, which the Server Actions do
export async function activateWithCode(input: ActivationInput): Promise<LoginResult>
export async function loginWithPassword(input: LoginInput): Promise<LoginResult>
type LoginResult = { success: true; data: { token: string; role: Role } } | ErrorResponse

// src/lib/auth/login-steps.ts (internal)
export function readIdentity(form): { success: true; data: { phoneNumber; idNumberHmac } } | ErrorResponse
// One transaction: succeedAttempt, lock the user row, confirm(), new session.
// Returns null and saves nothing if the user was deactivated or confirm() returns false
export async function saveLogin(attempt, userId, rememberMe, confirm): Promise<string | null>

// src/lib/auth/rate-limit.ts
// Not started: the password or code must not be checked. The error is the message to show.
export async function beginAttempt(
  input: AttemptInput
): Promise<{ success: true; data: Attempt } | { success: false; error: 'auth.rateLimited' | 'auth.busy' }>
export async function failAttempt(attempt: Attempt, userId: string | null): Promise<void>
export async function succeedAttempt(tx: Prisma.TransactionClient, attempt: Attempt): Promise<void>
export async function clearPhoneIdFailures(
  tx: Prisma.TransactionClient,
  phoneNumber: string,
  idNumberHmac: string
): Promise<void>

// src/lib/auth/permissions.ts
// No cookie: redirects to /login. A session that is unknown, expired, or of a deactivated
// user: redirects to /login?expired=1, which shows the session expired message
export async function requireAuth(): Promise<{ user: CurrentUser }>

// Redirects to /403. Not async: a forgotten `await` would let the page continue
export function requireRole(user: CurrentUser, allowedRoles: Role[]): void

// For /login and /activate: a user with a valid session goes to their dashboard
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
export function normalizeIdNumber(input: string): string | null // Exactly 9 digits, otherwise null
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

**Phone normalization logic:**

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
- `password_set`
- `password_reset`
- `admin_created`
- `login_rate_limited`
- `login_failed`
- `system_initialized`

## Authentication Flows

### Account Activation Flow

**Page:** `/activate`

```
User visits /activate
  → Already logged in: redirect to the dashboard
  ↓
Enter: phone, ID, activation code, password, password confirmation
  ↓
Client: Convert Arabic digits, basic validation
  ↓
Submit to Server Action: activateAccount
  ↓
Server: 
Step 1 - Validate password first (typing mistakes don't use attempts):
  Check password length >= 8
    → No: "كلمة المرور يجب أن تكون 8 أحرف على الأقل"
  Check password length <= 128
    → No: "كلمة المرور يجب ألا تزيد على 128 حرفًا"
  Check passwords match, after converting Arabic digits in both
    → No: "كلمات المرور غير متطابقة"
  ↓
Step 2 - Normalize and count the attempt:
  Normalize phone, check ID is 9 digits, compute ID HMAC
    → Invalid format: format message, not counted as an attempt
  beginAttempt: check locks and count the attempt atomically (phone+ID, phone, IP)
    → Locked: "بيانات الدخول غير صحيحة. حاول مرة أخرى بعد 15 دقيقة"
    → Still no free place after 3 seconds: "الموقع مشغول الآن. حاول مرة أخرى بعد لحظات"
  ↓
Step 3 - Lookup account:
  Lookup user by (phoneNumber, idNumberHmac)
    → No match: run dummy argon2 check, failAttempt, "رمز التفعيل غير صحيح"
  ↓
Step 4 - Find and validate code:
  Find the user's code where usedAt and cancelledAt are null
  Increase attempts in one UPDATE, only where attempts < 5
    → No code, or no row updated: run dummy argon2 check, failAttempt, "رمز التفعيل غير صحيح"
  Verify code (argon2 compare)
    → Incorrect: failAttempt, "رمز التفعيل غير صحيح"
  ↓
Step 5 - Check expiry:
  Check expiresAt > now
    → Expired: failAttempt, "رمز التفعيل منتهي الصلاحية. اتصل بالإدارة"
  ↓
Step 6 - Check deactivation (only after code is correct):
  Check deactivatedAt
    → Set: failAttempt, "الحساب غير نشط. اتصل بالإدارة"
  ↓
Step 7 - Save in one transaction:
  Hash password (argon2id), before the transaction
  BEGIN TRANSACTION
    succeedAttempt: clear phone+ID failures and lock
    Lock the user row (FOR NO KEY UPDATE) and check again that the user is active
      → Deactivated: roll back, failAttempt, "رمز التفعيل غير صحيح"
    Mark activation code usedAt = now, only if usedAt and cancelledAt are still null
      → No row updated: roll back, failAttempt, "رمز التفعيل غير صحيح"
    Update user.passwordHash
    Create session (24 hours)
    Record audit log: password_set
  COMMIT
  ↓
Redirect to dashboard based on role
```

### Login Flow

**Page:** `/login`

```
User visits /login
  → Already logged in: redirect to the dashboard
  ↓
Enter: phone, ID, password
Check "تذكرني" for 30-day session
Link to /activate visible for all users
  ↓
Client: Convert Arabic digits, basic validation
  ↓
Submit to Server Action: loginUser
  ↓
Server: Normalize phone, check ID is 9 digits, compute ID HMAC
  → Invalid format: format message, not counted as an attempt
  ↓
beginAttempt: check locks and count the attempt atomically (phone+ID, phone, IP)
  → Locked: "بيانات الدخول غير صحيحة. حاول مرة أخرى بعد 15 دقيقة"
  → Still no free place after 3 seconds: "الموقع مشغول الآن. حاول مرة أخرى بعد لحظات"
  ↓
Lookup user by (phoneNumber, idNumberHmac)
  → No match: run dummy argon2 check, failAttempt, "بيانات الدخول غير صحيحة"
  ↓
Check passwordHash exists and password length <= 128
  → No: run dummy argon2 check, failAttempt, "بيانات الدخول غير صحيحة"
  ↓
Verify password (argon2 compare)
  → Incorrect: failAttempt, "بيانات الدخول غير صحيحة"
  ↓
Check deactivatedAt
  → Set: failAttempt, "الحساب غير نشط"
  ↓
BEGIN TRANSACTION
  succeedAttempt: clear phone+ID failures and lock
  Lock the user row (FOR NO KEY UPDATE) and check again that the user is active and passwordHash is unchanged
    → Changed: roll back, failAttempt, "بيانات الدخول غير صحيحة"
  Replace the user's session (24hr or 30-day based on remember me)
COMMIT
  ↓
Redirect to dashboard based on role
```

### Logout Flow

```
User clicks "تسجيل الخروج" (in the navigation and on /403)
  ↓
Server Action: logoutUser (public, so it also works with an expired session)
  ↓
Delete the session of this browser's token
  → The database fails: log it without its message, and continue
Clear the cookie
  ↓
Redirect to /login
```

Login, activation and logout replace the page in the browser history. The browser keeps no private page, so the back button shows the login page after a logout.

### Account List

`/admin/accounts` is rendered on the server, 20 accounts per page. The role, the status and the page number are in the URL. The search text is a name or a phone number, so it is not in the URL, where logs and the browser history would keep it: the form sends it with a Server Action, which saves it for one hour in an HTTP-only cookie that only this page gets.

`accountsMatching()` in `queries/users.ts` builds the filter, and `PERSON` is what a list may show of a person: without the phone number. The student picker of `academic-structure` uses both.

### Admin Account Management Flow

Each flow below saves its changes and its audit entry in one transaction, through `changeAccount()` in `src/lib/accounts/change.ts`.

**Lock order of all account changes:**

1. Only the login reset: the advisory lock of the phone + ID, through `clearPhoneIdFailures`.
2. One `SELECT ... ORDER BY id FOR NO KEY UPDATE` for all rows that the change needs: the acting admin and the selected user, and for a deactivation also every active admin. Never one row after the other: two admins who change each other would deadlock.

After the lock, each flow checks again that the acting admin is an active admin. If not, nothing is saved and the answer is `auth.sessionExpired`. `NO KEY` lets new sessions, audit entries and the enrollments of `academic-structure` point to the user while the row is locked.

**Audit entries:** `userId` is the acting admin. `details` has `accountId`, the ID of the changed account, because names are not unique, and besides it only:

| Action | Details |
|--------|---------|
| `account_created` | name, role |
| `account_name_updated` | old name, new name |
| `account_phone_updated`, `account_id_updated`, `account_deactivated`, `account_reactivated`, `password_reset` | nothing |

 Deactivate, reactivate and reset are buttons on the account list. Each opens a confirmation dialog, and only confirming it submits the Server Action. No page changes data when opened.

**Create Account:**

```
Admin → /admin/accounts/create
  ↓
Form: fullName (Arabic), phoneNumber, idNumber, role (TEACHER or STUDENT)
  ↓
Server: Normalize phone, compute ID HMAC and last4
Check uniqueness (idNumberHmac)
  → Duplicate: "رقم الهوية مستخدم بالفعل"
  ↓
Create User (passwordHash null)
Cancel older unused activation codes for this user (set cancelledAt)
Generate new 6-digit code (expires 7 days)
Hash code (argon2), store in activation_codes
Record audit log: account_created
  ↓
Display code once: "رمز التفعيل (صالح لمدة 7 أيام): 123456"
```

**Deactivate Account:**

```
Admin → /admin/accounts → select active user → "إلغاء التفعيل" → confirm in dialog
  ↓
Server Action: deactivateAccount
BEGIN TRANSACTION
  Lock the selected user, the acting admin and all active admins with one statement, in id order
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
Refresh account list with success message (password unchanged)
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
On submit:
- Name changed: update, audit "account_name_updated"
- Phone changed: normalize, update, audit "account_phone_updated"
- New ID entered: compute new HMAC/last4, check uniqueness, update, audit "account_id_updated"
```

**Reset Password:**

```
Admin → user → "إعادة تعيين كلمة المرور" → confirm in dialog
  ↓
Server Action: resetLogin
Read the phone and the ID HMAC of the user
BEGIN TRANSACTION
Clear all failures and the lock for the user's phone+ID
Lock the acting admin and the user
  → Phone or ID changed meanwhile: "تغيّرت بيانات الحساب. حدّث الصفحة وحاول مرة أخرى"
  → Deactivated, so a code would not work: "الحساب غير نشط"
Set passwordHash = null
Cancel older unused activation codes (set cancelledAt)
Generate new 6-digit code
Delete all active sessions for user
Record audit log: password_reset
COMMIT
  ↓
Display code once in the dialog: "رمز التفعيل الجديد (صالح لمدة 7 أيام): 789012"
  ↓
An admin may reset their own login, because the site has no other way to change a password.
The dialog warns about it. The page is refreshed only when the dialog with the code is closed.
```

**Create Admin Command:**

```
Server console: npm run create-admin
(for scripts: npm run create-admin -- --name="Name" --phone="05..." --id="123456789")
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
Create User with role ADMIN (passwordHash null)
Generate 6-digit activation code
Record audit log: admin_created
  ↓
Print to stdout: "Admin activation code (valid 7 days): 456789"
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
Logout button
```

## Error Handling

### Client-Side Validation

- Phone format check (before submit)
- ID number format: 9 digits (before submit)
- Password length 8 to 128 characters
- Password confirmation match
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
| Invalid phone format | `account.phoneInvalid` | صيغة رقم الهاتف غير صحيحة |
| Invalid ID number format | `account.idNumberInvalid` | رقم الهوية يجب أن يتكون من 9 أرقام |
| Name without letters, or longer than 100 characters | `account.nameInvalid` | اكتب الاسم الكامل بالأحرف، بحد أقصى 100 حرف |
| Role other than teacher or student | `account.roleInvalid` | اختر الدور: معلم أو طالب |
| Duplicate ID number | `account.idNumberTaken` | رقم الهوية مستخدم بالفعل |
| Invalid credentials | `auth.invalidCredentials` | بيانات الدخول غير صحيحة |
| Account deactivated | `auth.accountInactive` | الحساب غير نشط |
| Rate limited (all three locks) | `auth.rateLimited` | بيانات الدخول غير صحيحة. حاول مرة أخرى بعد 15 دقيقة |
| Too many attempts being checked at once | `auth.busy` | الموقع مشغول الآن. حاول مرة أخرى بعد لحظات |
| Wrong activation code | `activation.codeInvalid` | رمز التفعيل غير صحيح |
| Expired activation code | `activation.codeExpired` | رمز التفعيل منتهي الصلاحية. اتصل بالإدارة |
| Activation for deactivated account | `activation.accountInactive` | الحساب غير نشط. اتصل بالإدارة |
| Password too short | `activation.passwordTooShort` | كلمة المرور يجب أن تكون 8 أحرف على الأقل |
| Password too long | `activation.passwordTooLong` | كلمة المرور يجب ألا تزيد على 128 حرفًا |
| Passwords don't match | `activation.passwordMismatch` | كلمات المرور غير متطابقة |
| Session expired | `auth.sessionExpired` | انتهت صلاحية الجلسة. يرجى تسجيل الدخول مرة أخرى |
| Unauthorized access | `auth.forbidden` | ليس لديك صلاحية للوصول إلى هذه الصفحة |
| Unauthorized action (from spec 2) | `auth.actionForbidden` | ليس لديك صلاحية لتنفيذ هذا الإجراء |
| Account that does not exist, or that changed during the request | `account.staleData` | تغيّرت بيانات الحساب. حدّث الصفحة وحاول مرة أخرى |
| Deactivating own account | `account.cannotDeactivateSelf` | لا يمكنك إلغاء تفعيل حسابك |
| Deactivating the last admin | `account.cannotDeactivateLastAdmin` | لا يمكن إلغاء تفعيل آخر مدير |

**Unexpected errors:** When the database fails or is too slow during a login or an activation, nobody is logged in, nothing is saved, and the form shows `auth.busy`. The server logs the name, the code and the place of the error, but never its message, because an error of Prisma can contain the values of the query.

**Unexpected errors everywhere else:** Next.js prints the whole error of a page, an action or a route with `console.error`, with its message and all its properties, before it calls `onRequestError`. It has no setting against this. So `register()` in `src/instrumentation.ts` replaces the functions of `console` on the production server: every `Error` is printed as its name, code and place (`hideErrorDetails` in `log-error.ts`). This also covers errors that no code catches. Text is printed unchanged, so our own code must never put a value or a message of an error into a text for the log. `onRequestError` then adds the route, as its pattern and without the values in the address. In development the whole error is printed, because there is no real data.

### Rate Limiting Behavior

**Three-tier system with explicit locks:**

1. **Phone + ID combination:** 5 failures within 15 minutes → lock created when the 5th failure is recorded, for 15 minutes
2. **Phone number (any ID):** 20 failures within 15 minutes → lock created when the 20th failure is recorded, for 15 minutes
3. **IP address:** 200 failures within 15 minutes → lock created when the 200th failure is recorded, for 15 minutes. The number is high because many students can share one address. Skipped if there is no trusted IP. IPv6 is counted by its /64 network, because one visitor owns a whole /64 and could use a new address for each attempt. The audit log keeps the full address

**Implementation with RateLimitLock table:**

Every attempt has two steps. `beginAttempt` runs before the password or code is checked: it checks the locks and counts the attempt in one transaction. Then `failAttempt` or `succeedAttempt` records the result. Login and activation share the same counts. The code is shown in one piece for reading; in the project, its Prisma calls go in `src/lib/db/queries/rate-limits.ts`.

```typescript
// src/lib/auth/rate-limit.ts
const WINDOW_MS = 15 * 60 * 1000
const PENDING_MS = 60 * 1000 // An older attempt without a result belongs to a server that stopped

export type AttemptInput = {
  phoneNumber: string
  idNumberHmac: string
  ipAddress: string | null // null: no trusted IP, so the IP limit is skipped
  attemptType: 'login' | 'activation'
}
export type Attempt = AttemptInput & { id: string }

const phoneIdKey = (phoneNumber: string, idNumberHmac: string) =>
  `phone-id:${phoneNumber}:${idNumberHmac}`

function tiersFor({ phoneNumber, idNumberHmac, ipAddress }: AttemptInput) {
  const tiers: Tier[] = [ // { name, key, limit, where }
    { name: 'phone_id', key: phoneIdKey(phoneNumber, idNumberHmac), limit: 5, where: { phoneNumber, idNumberHmac } },
    { name: 'phone', key: `phone:${phoneNumber}`, limit: 20, where: { phoneNumber } },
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
  const { attemptType, ipAddress } = attempt
  const tiers = tiersFor(attempt)
  await db.$transaction(async (tx) => {
    await serialize(tx, tiers.map((t) => t.key))
    const now = new Date()
    // Fails if the attempt already has a result, so it is never counted twice
    await tx.loginAttempt.update({ where: { id: attempt.id, successful: null }, data: { successful: false } })
    await recordAuditLog(tx, userId, 'login_failed', { attemptType }, ipAddress)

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
      await recordAuditLog(tx, userId, 'login_rate_limited', { tier: tier.name, attemptType }, ipAddress)
    }
  })
}

// Runs inside the login or activation transaction.
export async function succeedAttempt(tx: Prisma.TransactionClient, attempt: Attempt): Promise<void> {
  await clearPhoneIdFailures(tx, attempt.phoneNumber, attempt.idNumberHmac)
  await tx.loginAttempt.update({ where: { id: attempt.id, successful: null }, data: { successful: true } })
}

// Also used by the admin login reset, inside its transaction.
export async function clearPhoneIdFailures(
  tx: Prisma.TransactionClient,
  phoneNumber: string,
  idNumberHmac: string
): Promise<void> {
  const key = phoneIdKey(phoneNumber, idNumberHmac)
  await serialize(tx, [key])
  await tx.loginAttempt.deleteMany({ where: { phoneNumber, idNumberHmac, successful: false } })
  await tx.rateLimitLock.deleteMany({ where: { identifier: key } })
}
```

**Concurrent request safety:** The advisory locks make parallel requests for the same phone + ID, phone or IP run `beginAttempt` one at a time, and each one counts the attempts still being checked. So no more than 5, 20 or 200 passwords can be checked at once. If the server stops during a check, the attempt stays `null` and holds its place for only 1 minute, so nobody sees the busy message for long. A check takes less than a second, and the time limits of the database end a stuck one long before that. If an older attempt gets its result anyway, `failAttempt` and `succeedAttempt` work as always: a failure counts from the start of its attempt, for 15 minutes.

**Busy is not locked:** Attempts still being checked hold a place, because each of them may fail. When they fill a limit that the failures alone do not reach, a new attempt waits up to 3 seconds for a free place, so that many correct logins at the same moment from one IP all succeed. If there is still no place, the answer is `auth.busy` and nothing is recorded. It depends only on the attempts, never on the account, so it does not show whether an account exists.

**Isolation:** These transactions always use `ReadCommitted`, so a transaction that waited sees what the one before it saved.

**When the database fails or is too slow:** `beginAttempt` throws, and the password or code must not be checked. If `failAttempt` throws, the attempt stays `null` and still counts for 1 minute.

**Lock order:** Always take the advisory locks first (phone + ID, then phone, then IP) and row locks after them. This prevents deadlocks.

**Clearing:** The cleared failures also leave the phone and IP counts, because they are the same records. Phone and IP locks that already exist stay until they expire. The audit log keeps every `login_failed` entry.

## Security Decisions

### Password Storage

**Algorithm:** argon2id (via @node-rs/argon2)

**Parameters:**
- Memory cost: 19 MiB (19456 KiB)
- Time cost: 2 iterations
- Parallelism: 1 thread

**Rationale:**
- argon2id combines argon2i (side-channel resistant) and argon2d (GPU-resistant)
- Winner of Password Hashing Competition (2015)
- Recommended by OWASP over bcrypt and scrypt
- Native Rust implementation for Node.js (faster than pure JS)

**Digits:** `hashPassword` and `verifyPassword` change ٠-٩ and ۰-۹ to 0-9, and nothing else. This is the only place, so callers pass the password as it was typed. The number of characters stays the same, so the length rules do not change. Changing this later breaks saved passwords.

### ID Number Protection

**HMAC-SHA256 for deterministic hashing:**
- Enables uniqueness constraint in database
- Enables efficient lookup by phone + ID
- Cannot be reversed without the secret
- Deterministic: same input always produces same output

**Separate last 4 digits storage:**
- Display purposes only (****1234)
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

### Activation Code Generation

**Format:** 6-digit numeric (000000-999999)

**Generation:**

```typescript
import { randomInt } from 'crypto'

// Internal helper of issueActivationCode
function randomActivationCode(): string {
  return randomInt(0, 1000000).toString().padStart(6, '0')
}
```

**Storage:** Hashed with argon2id (same as passwords)

**Invalidation:**
- Expires after 7 days
- Invalidated after 5 wrong attempts
- Invalidated when password is successfully set
- All older unused codes get cancelledAt when a new code is generated; usedAt is set only by a successful activation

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
- **Consequences:** a static page would not work, so every page must be dynamic (`await connection()` if nothing else makes it so). That is why there are own pages `src/app/not-found.tsx` and `src/app/error.tsx`: those of Next.js are static or use inline styles, and are in English. `src/app/global-error.tsx` replaces the whole document when the layout fails. Its button is a plain form, which loads the address again. Only an error outside the rendering, for example in the proxy, still gives the fixed 500 page of Next.js. It is in English and without its styles, but has no details, and the App Router has no way to replace it. `style` attributes in the HTML are blocked: use Tailwind classes. A `<script>` of our own needs the nonce, but there should be none.
- **Development** also needs `'unsafe-eval'` for React and `'unsafe-inline'` for styles.
- **Another origin**, such as the storage of the book files, is added only to the directive that needs it (`connect-src`, `frame-src` or `img-src`), in the list in `src/proxy.ts`. A plain download link needs nothing.
- The proxy runs for every request except the built files and the fonts, also for prefetches: a page without the policy could otherwise be opened from the prefetch cache. It makes no permission decisions; those stay in the page, action or route.

**Requests from other sites (CSRF):** the session cookie is SameSite=Lax, and Next.js refuses a Server Action when the Origin header is not the host of the site. Every browser sends Origin with a POST. A request without it does not come from a browser form of another site, and runs without the protection of the Origin check, but it has no cookie of a victim either. API route handlers have no such check: each one that changes data must compare Origin itself.

## Testing Strategy

### Unit Tests (Vitest)

**Coverage targets:**
- Password hashing/verification: 100%
- HMAC computation: 100%
- Phone normalization: 100%
- Rate limiting logic: 100% (integration tests, because it depends on database locks)
- Activation code validation: 100%

**Example tests:**

```typescript
// tests/unit/auth/password.test.ts
describe('hashPassword', () => {
  it('produces different hashes for the same password', async () => {
    const hash1 = await hashPassword('password123')
    const hash2 = await hashPassword('password123')
    expect(hash1).not.toBe(hash2)
  })
})

describe('verifyPassword', () => {
  it('returns true for correct password', async () => {
    const hash = await hashPassword('password123')
    const valid = await verifyPassword(hash, 'password123')
    expect(valid).toBe(true)
  })
  
  it('returns false for incorrect password', async () => {
    const hash = await hashPassword('password123')
    const valid = await verifyPassword(hash, 'wrong')
    expect(valid).toBe(false)
  })
})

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
  
  it('fails with wrong password', async () => {
    // Create test user
    // Attempt login with wrong password
    // Verify no session created
    // Verify LoginAttempt recorded
  })
  
  it('enforces rate limiting after 5 failures', async () => {
    // Create test user
    // Make 5 failed login attempts
    // Attempt 6th login with correct password
    // Verify rejection due to rate limit
  })
})

// tests/integration/rate-limit.test.ts
describe('rate limiting', () => {
  it('creates the lock and one audit entry when the 5th failure is recorded', async () => {})
  it('checks at most 5 passwords when 20 requests arrive in parallel', async () => {})
  it('lets 100 correct logins from one IP in at the same moment', async () => {})
  it('answers busy, not locked, while attempts still being checked fill a limit', async () => {})
  it('counts login and activation failures together', async () => {})
  it('clears failures and the phone+ID lock after success and after an admin reset', async () => {})
  it('skips only the IP limit when there is no trusted IP', async () => {})
})

// tests/integration/activation.test.ts
describe('activateAccount', () => {
  it('sets password and creates session on first activation', async () => {
    // Create user with activation code
    // Submit activation
    // Verify password set
    // Verify activation code marked used
    // Verify session created
  })
  
  it('rejects activation after 5 wrong code attempts', async () => {
    // Create user with activation code
    // Make 5 failed activation attempts
    // Attempt with correct code
    // Verify rejection
  })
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
  await page.fill('[name="password"]', 'testpass123')
  await page.click('button:has-text("تسجيل الدخول")')
  
  await expect(page).toHaveURL('/student/dashboard')
  await expect(page.locator('text=مرحباً')).toBeVisible()
})

test('rate limiting shows error message', async ({ page }) => {
  await page.goto('/login')
  
  // Make 5 failed attempts
  for (let i = 0; i < 5; i++) {
    await page.fill('[name="phoneNumber"]', '0599999999')
    await page.fill('[name="idNumber"]', '999999999')
    await page.fill('[name="password"]', 'wrong')
    await page.click('button:has-text("تسجيل الدخول")')
    await page.waitForSelector('text=بيانات الدخول غير صحيحة')
  }
  
  // 6th attempt should show rate limit message
  await page.fill('[name="phoneNumber"]', '0599999999')
  await page.fill('[name="idNumber"]', '999999999')
  await page.fill('[name="password"]', 'correct')
  await page.click('button:has-text("تسجيل الدخول")')
  
  await expect(page.locator('text=حاول مرة أخرى بعد 15 دقيقة')).toBeVisible()
})

// tests/e2e/arabic-rtl.spec.ts
test('interface displays RTL correctly', async ({ page }) => {
  await page.goto('/login')
  
  const html = page.locator('html')
  await expect(html).toHaveAttribute('dir', 'rtl')
  await expect(html).toHaveAttribute('lang', 'ar')
  
  // Phone/ID/code inputs should have dir="ltr" for numeric entry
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

**Statement:** For any phone + ID combination that has F failed attempts within 15 minutes where F >= 5, the next login/activation attempt is rejected until 15 minutes have passed since the 5th failure. This also holds for parallel requests.

**Validates: Requirements 11.1, 11.2, 11.9, 9.11**

**Test approach:**
- Create sequence of failed attempts
- Verify the 5th failure creates the lock, and the 6th and subsequent attempts are blocked
- Advance time by 15 minutes, verify unblocked
- Test all three tiers (phone+ID, phone, IP)

### Property 4: Password Verification Inverse

**Statement:** For any password P and its hash H = hashPassword(P), verifyPassword(H, P) = true, and for any password Q that is different from P after both have their Arabic digits converted, verifyPassword(H, Q) = false with overwhelming probability.

**Validates: Requirements 9.8, 10.6, 10.14**

**Test approach:**
- Property-based test with random passwords
- Verify correct password always succeeds
- Verify incorrect password always fails

### Property 5: Audit Log Immutability

**Statement:** Once an audit log entry is created, every UPDATE, DELETE or TRUNCATE on it fails with an error.

**Validates: Requirements 2.12, 14.12**

**Test approach:**
- Create audit log entry
- Attempt UPDATE query on entry
- Attempt DELETE query on entry
- Attempt TRUNCATE on the table
- Verify each one fails with an error and the entry is unchanged

### Property 6: Activation Code Invalidation

**Statement:** When a new activation code is generated for user U, all previous unused activation codes for U have cancelledAt set, and their usedAt stays null.

**Validates: Requirements 4.2, 8.1**

**Test approach:**
- Create user with activation code
- Generate new activation code
- Attempt to use old code
- Verify rejection

### Property 7: Phone Normalization Idempotence

**Statement:** For any input phone number P, normalizePhoneNumber(normalizePhoneNumber(P)) = normalizePhoneNumber(P).

**Validates: Requirements 21.1, 21.2**

**Test approach:**
- Property-based test with random phone inputs
- Verify normalization is idempotent
- Verify all accepted formats normalize to 05XXXXXXXX

### Property 8: Session Invalidation on Deactivation/Reset

**Statement:** When a user U is deactivated or their password is reset, all active sessions for U are deleted.

**Validates: Requirements 5.2, 8.2, 12.8**

**Test approach:**
- Create user with active session
- Deactivate user
- Verify session no longer valid
- Verify requireAuth rejects a deactivated user even if a session record exists
- Repeat for password reset

## Deployment Notes

### Environment Variables

**Required for production:**
- `DATABASE_URL`: PostgreSQL connection string
- `HMAC_SECRET`: 32+ character random string for ID number HMAC (MUST BE BACKED UP AND NEVER CHANGED)
- `TRUSTED_IP_HEADER`: Header name set by hosting proxy for client IP, e.g. 'x-real-ip'. No default: if it is missing, the IP limit is skipped and a configuration error is logged
- `NODE_ENV`: "production"

**Required only for the production seed script (the app starts without them):**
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

**Production seed (one-time):**
```bash
npm run seed:prod
```
Outputs activation code to terminal (stdout only, never to logs).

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

- Email notifications for activation codes
- SMS delivery for activation codes
- Password strength meter in UI
- Remember me device management (view/revoke devices)
- Two-factor authentication (2FA)
- Social login (OAuth)
- Session activity log (IP, user agent, login time)
- Gradual lockout (exponential backoff after rate limit)
- CAPTCHA after repeated failures
- Password change functionality (users cannot change password in v1)
- Account recovery without admin intervention
