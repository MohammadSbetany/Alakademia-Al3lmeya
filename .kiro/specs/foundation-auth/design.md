# Design Document

## Overview

The foundation-auth system establishes the core infrastructure for الأكاديمية العلمية للعلوم الشرعية web application. It provides project initialization with Next.js 15, database schema with Prisma and PostgreSQL, Arabic RTL layout foundation, role-based authentication with password and activation code security, account management, rate limiting, session management, and audit logging.

The system uses a three-tier rate limiting strategy to protect against brute-force attacks while accommodating shared phones and networks common in educational settings. ID numbers are secured using HMAC-SHA256 for lookup and uniqueness, with only the last 4 digits stored separately for display.

Authentication is separated into two flows: account activation (first login or after reset) and regular login. Both flows share the same rate limiting infrastructure to prevent abuse.

### Key Technical Decisions

1. **Next.js 16.5.3** with App Router for server components and built-in security
2. **Prisma 7.10.1** with PostgreSQL 16 for type-safe database access
3. **argon2id** for password hashing (memory-hard, resistant to GPU attacks)
4. **HMAC-SHA256** for ID number lookup (deterministic, enables uniqueness constraint)
5. **Fixed session expiry** (24 hours or 30 days) rather than sliding windows
6. **Database-level immutability** for audit logs (using CHECK constraints)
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
| ORM (CLI) | prisma | 7.10.1 | Migrations and schema management |
| Styling | tailwindcss | 4.3.5 | RTL-aware utility CSS |
| Validation | zod | 4.6.7 | Runtime type validation |
| Password hashing | @node-rs/argon2 | 2.2.2 | argon2id implementation for Node.js |
| Unit tests | vitest | 5.1.2 | Fast unit test runner |
| E2E tests | @playwright/test | 1.66.1 | Browser automation |

**Node.js requirement:** 20.x or 22.x (LTS versions compatible with Next.js 16)

**Version selection rationale:**
- Next.js 16.5.3: Latest stable patch (avoids critical vulnerability in 15.x)
- Prisma 7.10.1: Latest stable (same version for both client and CLI)
- TypeScript 7.1.2: Latest stable with full Next.js 16 support
- Tailwind 4.3.5: Native RTL support, improved logical properties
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
│   │   ├── admin/
│   │   │   └── dashboard/
│   │   │       └── page.tsx
│   │   │   └── accounts/
│   │   │       ├── page.tsx    # Account list with search
│   │   │       ├── create/
│   │   │       │   └── page.tsx
│   │   │       └── [id]/
│   │   │           ├── edit/
│   │   │           │   └── page.tsx
│   │   │           ├── reactivate/
│   │   │           │   └── page.tsx
│   │   │           └── reset-password/
│   │   │               └── page.tsx
│   │   ├── teacher/
│   │   │   └── dashboard/
│   │   │       └── page.tsx
│   │   ├── student/
│   │   │   └── dashboard/
│   │   │       └── page.tsx
│   │   └── layout.tsx          # Root layout with RTL setup
│   │
│   ├── lib/
│   │   ├── auth/
│   │   │   ├── index.ts        # Public API
│   │   │   ├── session.ts      # Session management
│   │   │   ├── password.ts     # Password hashing/verification
│   │   │   ├── activation.ts   # Activation code generation/validation
│   │   │   ├── rate-limit.ts   # Rate limiting logic
│   │   │   └── permissions.ts  # Authorization helpers
│   │   ├── db/
│   │   │   ├── index.ts        # Prisma client singleton
│   │   │   └── queries/
│   │   │       ├── users.ts
│   │   │       ├── sessions.ts
│   │   │       └── audit-logs.ts
│   │   ├── security/
│   │   │   ├── hmac.ts         # ID number HMAC computation
│   │   │   └── normalize.ts    # Phone number normalization
│   │   ├── audit/
│   │   │   └── index.ts        # Audit logging
│   │   └── config/
│   │       └── env.ts          # Environment validation
│   │
│   ├── components/
│   │   ├── ui/                 # Shared UI components
│   │   │   ├── Button.tsx
│   │   │   ├── Input.tsx
│   │   │   └── ErrorMessage.tsx
│   │   └── layout/
│   │       ├── Navigation.tsx
│   │       └── LogoutButton.tsx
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
│   │   │   ├── rate-limit.test.ts
│   │   │   └── hmac.test.ts
│   │   └── security/
│   │       └── normalize.test.ts
│   ├── integration/
│   │   ├── login.test.ts
│   │   ├── activation.test.ts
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
├── tailwind.config.ts
└── next.config.ts
```

## Data Models

### Prisma Schema

```prisma
// prisma/schema.prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum Role {
  ADMIN
  TEACHER
  STUDENT
}

model User {
  id              String    @id @default(uuid()) @db.Uuid
  fullName        String
  phoneNumber     String    // Normalized to 05XXXXXXXX
  idNumberHmac    String    @unique
  idNumberLast4   String    // For display only
  passwordHash    String?   // Null until first activation
  role            Role
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt
  deactivatedAt   DateTime?

  sessions        Session[]
  activationCodes ActivationCode[]
  auditLogs       AuditLog[]

  @@index([phoneNumber, idNumberHmac]) // Compound index for login lookup
  @@map("users")
}

model ActivationCode {
  id        String    @id @default(uuid()) @db.Uuid
  userId    String    @db.Uuid
  codeHash  String    // 6-digit code, hashed with argon2
  expiresAt DateTime
  usedAt    DateTime?
  attempts  Int       @default(0) // Track failed attempts
  createdAt DateTime  @default(now())

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, createdAt])
  @@map("activation_codes")
}

model Session {
  id         String   @id @default(uuid()) @db.Uuid
  userId     String   @db.Uuid
  tokenHash  String   @unique
  ipAddress  String
  expiresAt  DateTime
  rememberMe Boolean  @default(false)
  createdAt  DateTime @default(now())

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([tokenHash])
  @@map("sessions")
}

model LoginAttempt {
  id            String    @id @default(uuid()) @db.Uuid
  phoneNumber   String
  idNumberHmac  String    // Always stored, even when no account matches
  ipAddress     String
  attemptedAt   DateTime  @default(now())
  successful    Boolean
  attemptType   String    // "login" or "activation"
  lockedUntil   DateTime? // Explicit lock expiry

  @@index([phoneNumber, idNumberHmac, attemptedAt])
  @@index([phoneNumber, attemptedAt])
  @@index([ipAddress, attemptedAt])
  @@map("login_attempts")
}

model RateLimitLock {
  id          String    @id @default(uuid()) @db.Uuid
  identifier  String    @unique // phoneNumber+idNumberHmac, phoneNumber, or ipAddress
  lockedUntil DateTime
  createdAt   DateTime  @default(now())

  @@index([identifier, lockedUntil])
  @@map("rate_limit_locks")
}

model AuditLog {
  id        String   @id @default(uuid()) @db.Uuid
  userId    String?  @db.Uuid // Nullable for pre-auth events
  action    String
  details   Json
  ipAddress String
  createdAt DateTime @default(now())

  user User? @relation(fields: [userId], references: [id], onDelete: Restrict)

  @@index([userId, createdAt])
  @@index([createdAt])
  @@map("audit_logs")
}
```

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

-- Should fail with exception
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
export { createSession, validateSession, deleteSession } from './session'
export { hashPassword, verifyPassword } from './password'
export { generateActivationCode, validateActivationCode } from './activation'
export { checkRateLimit, recordAttempt } from './rate-limit'
export { requireAuth, requireRole } from './permissions'
```

**Key functions:**

```typescript
// src/lib/auth/session.ts
export async function createSession(
  userId: string,
  ipAddress: string,
  rememberMe: boolean
): Promise<{ token: string; expiresAt: Date }>

export async function validateSession(
  token: string
): Promise<{ userId: string; role: Role } | null>

export async function deleteSession(token: string): Promise<void>
export async function deleteUserSessions(userId: string): Promise<void>

// src/lib/auth/password.ts
export async function hashPassword(password: string): Promise<string>
export async function verifyPassword(hash: string, password: string): Promise<boolean>
export async function runDummyPasswordCheck(): Promise<void> // Constant-time dummy for timing attacks

// src/lib/auth/activation.ts
export async function generateActivationCode(userId: string): Promise<string>
export async function validateActivationCode(
  userId: string,
  code: string
): Promise<{ valid: true } | { valid: false; reason: 'incorrect' | 'expired' | 'too-many-attempts' }>

// src/lib/auth/rate-limit.ts
export async function checkRateLimit(
  phoneNumber: string,
  idNumberHmac: string,
  ipAddress: string,
  attemptType: 'login' | 'activation'
): Promise<{ allowed: true } | { allowed: false; reason: string }>

export async function recordAttempt(
  phoneNumber: string,
  idNumberHmac: string,
  ipAddress: string,
  successful: boolean,
  attemptType: 'login' | 'activation'
): Promise<void>

export async function resetPhoneIdCounter(
  phoneNumber: string,
  idNumberHmac: string
): Promise<void>

// src/lib/auth/permissions.ts
import { cookies } from 'next/headers'

export async function requireAuth(): Promise<{ user: User; session: Session }>

export async function requireRole(
  user: User,
  allowedRoles: Role[]
): Promise<void>

// src/lib/security/ip.ts
export function getTrustedIpAddress(request: Request): string

### Security Module

**Location:** `src/lib/security/`

```typescript
// src/lib/security/hmac.ts
export function computeIdNumberHmac(idNumber: string): string
export function extractLast4Digits(idNumber: string): string

// src/lib/security/normalize.ts
export function normalizePhoneNumber(input: string): string | null
export function convertArabicDigits(input: string): string
```

**HMAC implementation:**

```typescript
import { createHmac } from 'crypto'

export function computeIdNumberHmac(idNumber: string): string {
  const secret = process.env.HMAC_SECRET!
  return createHmac('sha256', secret)
    .update(idNumber)
    .digest('hex')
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
export function getTrustedIpAddress(headers: Headers): string {
  // Only trust the header set by the hosting proxy
  // e.g., 'x-real-ip' on Vercel, 'cf-connecting-ip' on Cloudflare
  const trustedHeader = process.env.TRUSTED_IP_HEADER || 'x-real-ip'
  return headers.get(trustedHeader) || '127.0.0.1'
}
```

### Audit Logging

**Location:** `src/lib/audit/`

```typescript
export async function recordAuditLog(
  userId: string | null,
  action: string,
  details: Record<string, any>,
  ipAddress: string
): Promise<void>
```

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
  Check passwords match
    → No: "كلمات المرور غير متطابقة"
  ↓
Step 2 - Normalize and check rate limit:
  Normalize phone, compute ID HMAC
  Check rate limit (phone+ID, phone, IP)
    → Blocked: "بيانات الدخول غير صحيحة. حاول مرة أخرى بعد 15 دقيقة"
  ↓
Step 3 - Lookup account:
  Lookup user by (phoneNumber, idNumberHmac)
    → No match: "رمز التفعيل غير صحيح"
  ↓
Step 4 - Find and validate code:
  Find unused activation code for user
    → None: "رمز التفعيل غير صحيح"
  Check attempts < 5
    → Failed: "رمز التفعيل غير صحيح"
  Verify code (argon2 compare)
    → Incorrect: increment attempts, record failed attempt, "رمز التفعيل غير صحيح"
  ↓
Step 5 - Check expiry:
  Check expiresAt > now
    → Expired: "رمز التفعيل منتهي الصلاحية. اتصل بالإدارة"
  ↓
Step 6 - Check deactivation (only after code is correct):
  Check deactivatedAt
    → Set: "الحساب غير نشط. اتصل بالإدارة"
  ↓
Step 7 - Save in one transaction:
  BEGIN TRANSACTION
    Hash password (argon2id)
    Update user.passwordHash
    Mark activation code usedAt = now
    Create session (24hr or 30-day)
  COMMIT
  Record audit log: password_set
  Record successful attempt
  ↓
Redirect to dashboard based on role
```

### Login Flow

**Page:** `/login`

```
User visits /login
  ↓
Enter: phone, ID, password
Check "تذكرني" for 30-day session
Link to /activate visible for all users
  ↓
Client: Convert Arabic digits, basic validation
  ↓
Submit to Server Action: loginUser
  ↓
Server: Normalize phone, compute ID HMAC
  ↓
Check rate limit (phone+ID, phone, IP)
  → Blocked: "بيانات الدخول غير صحيحة. حاول مرة أخرى بعد 15 دقيقة"
  ↓
Lookup user by (phoneNumber, idNumberHmac)
  → No match: run dummy argon2 check, record failed attempt, "بيانات الدخول غير صحيحة"
  ↓
Check passwordHash exists
  → Null: run dummy argon2 check, record failed attempt, "بيانات الدخول غير صحيحة"
  ↓
Verify password (argon2 compare)
  → Incorrect: record failed attempt, "بيانات الدخول غير صحيحة"
  ↓
Check deactivatedAt
  → Set: "الحساب غير نشط"
  ↓
Delete old sessions for this user
Create new session (24hr or 30-day based on remember me)
Record successful attempt
Reset phone+ID rate limit counter
  ↓
Redirect to dashboard based on role
```

### Admin Account Management Flow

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
Cancel older unused activation codes for this user
Generate new 6-digit code (expires 7 days)
Hash code (argon2), store in activation_codes
Record audit log: account_created
  ↓
Display code once: "رمز التفعيل (صالح لمدة 7 أيام): 123456"
```

**Reactivate Account:**

```
Admin → /admin/accounts → select deactivated user → "إعادة التفعيل"
  ↓
Server: Set deactivatedAt = null
Record audit log: account_reactivated
  ↓
Redirect to account list with success message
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
Admin → user → "إعادة تعيين كلمة المرور"
  ↓
Server: Set passwordHash = null
Cancel older unused activation codes
Generate new 6-digit code
Delete all active sessions for user
Record audit log: password_reset
  ↓
Display code once: "رمز التفعيل الجديد (صالح لمدة 7 أيام): 789012"
```

**Create Admin Command:**

```
Server console/script: npm run create-admin -- --name="Name" --phone="05..." --id="123456789"
  ↓
Validate arguments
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
Link to appropriate dashboard based on current user role
Logout button
```

## Error Handling

### Client-Side Validation

- Phone format check (before submit)
- ID number format: 9 digits (before submit)
- Password length >= 8 characters
- Password confirmation match
- Arabic digit conversion

### Server-Side Errors

**Standard error response format:**

```typescript
type ErrorResponse = {
  success: false
  error: string  // Arabic error message
  field?: string // Optional field identifier
}
```

**Error messages (all in Arabic):**

| Scenario | Message |
|----------|---------|
| Invalid phone format | صيغة رقم الهاتف غير صحيحة |
| Duplicate ID number | رقم الهوية مستخدم بالفعل |
| Invalid credentials | بيانات الدخول غير صحيحة |
| Account deactivated | الحساب غير نشط |
| Rate limited | بيانات الدخول غير صحيحة. حاول مرة أخرى بعد 15 دقيقة |
| Wrong activation code | رمز التفعيل غير صحيح |
| Expired activation code | رمز التفعيل منتهي الصلاحية. اتصل بالإدارة |
| Activation for deactivated account | الحساب غير نشط. اتصل بالإدارة |
| Password too short | كلمة المرور يجب أن تكون 8 أحرف على الأقل |
| Passwords don't match | كلمات المرور غير متطابقة |
| Session expired | انتهت صلاحية الجلسة. يرجى تسجيل الدخول مرة أخرى |
| Unauthorized access | ليس لديك صلاحية للوصول إلى هذه الصفحة |

### Rate Limiting Behavior

**Three-tier system with explicit locks:**

1. **Phone + ID combination:** 5 failures within 15 minutes → lock for 15 minutes from 5th failure
2. **Phone number (any ID):** 20 failures within 15 minutes → lock for 15 minutes from 20th failure
3. **IP address:** 50 failures within 15 minutes → lock for 15 minutes from 50th failure

**Implementation with RateLimitLock table:**

```typescript
export async function checkRateLimit(
  phoneNumber: string,
  idNumberHmac: string,
  ipAddress: string,
  attemptType: 'login' | 'activation'
): Promise<{ allowed: true } | { allowed: false; reason: string }> {
  const now = new Date()
  
  // Check tier 1: phone + ID (identifier: "phone:ID:hmac")
  const phoneIdLock = await db.rateLimitLock.findUnique({
    where: { identifier: `${phoneNumber}:${idNumberHmac}` }
  })
  
  if (phoneIdLock && phoneIdLock.lockedUntil > now) {
    return { allowed: false, reason: 'phone_id_rate_limited' }
  }
  
  // Check tier 2: phone (identifier: "phone:number")
  const phoneLock = await db.rateLimitLock.findUnique({
    where: { identifier: `phone:${phoneNumber}` }
  })
  
  if (phoneLock && phoneLock.lockedUntil > now) {
    return { allowed: false, reason: 'phone_rate_limited' }
  }
  
  // Check tier 3: IP (identifier: "ip:address")
  const ipLock = await db.rateLimitLock.findUnique({
    where: { identifier: `ip:${ipAddress}` }
  })
  
  if (ipLock && ipLock.lockedUntil > now) {
    return { allowed: false, reason: 'ip_rate_limited' }
  }
  
  // Count recent failures (not locked, so check if should lock now)
  const fifteenMinutesAgo = new Date(now.getTime() - 15 * 60 * 1000)
  
  // Tier 1: phone + ID
  const phoneIdFailures = await db.loginAttempt.count({
    where: {
      phoneNumber,
      idNumberHmac,
      attemptType,
      successful: false,
      attemptedAt: { gte: fifteenMinutesAgo }
    }
  })
  
  if (phoneIdFailures >= 5) {
    // Lock for 15 minutes from now
    const lockUntil = new Date(now.getTime() + 15 * 60 * 1000)
    await db.rateLimitLock.upsert({
      where: { identifier: `${phoneNumber}:${idNumberHmac}` },
      create: {
        id: crypto.randomUUID(),
        identifier: `${phoneNumber}:${idNumberHmac}`,
        lockedUntil: lockUntil
      },
      update: {
        lockedUntil: lockUntil
      }
    })
    return { allowed: false, reason: 'phone_id_rate_limited' }
  }
  
  // Tier 2: phone (any ID)
  const phoneFailures = await db.loginAttempt.count({
    where: {
      phoneNumber,
      attemptType,
      successful: false,
      attemptedAt: { gte: fifteenMinutesAgo }
    }
  })
  
  if (phoneFailures >= 20) {
    const lockUntil = new Date(now.getTime() + 15 * 60 * 1000)
    await db.rateLimitLock.upsert({
      where: { identifier: `phone:${phoneNumber}` },
      create: {
        id: crypto.randomUUID(),
        identifier: `phone:${phoneNumber}`,
        lockedUntil: lockUntil
      },
      update: {
        lockedUntil: lockUntil
      }
    })
    return { allowed: false, reason: 'phone_rate_limited' }
  }
  
  // Tier 3: IP
  const ipFailures = await db.loginAttempt.count({
    where: {
      ipAddress,
      attemptType,
      successful: false,
      attemptedAt: { gte: fifteenMinutesAgo }
    }
  })
  
  if (ipFailures >= 50) {
    const lockUntil = new Date(now.getTime() + 15 * 60 * 1000)
    await db.rateLimitLock.upsert({
      where: { identifier: `ip:${ipAddress}` },
      create: {
        id: crypto.randomUUID(),
        identifier: `ip:${ipAddress}`,
        lockedUntil: lockUntil
      },
      update: {
        lockedUntil: lockUntil
      }
    })
    return { allowed: false, reason: 'ip_rate_limited' }
  }
  
  return { allowed: true }
}

export async function resetPhoneIdCounter(
  phoneNumber: string,
  idNumberHmac: string
): Promise<void> {
  // On successful login, delete the phone+ID lock and old failures
  await db.rateLimitLock.deleteMany({
    where: { identifier: `${phoneNumber}:${idNumberHmac}` }
  })
  
  const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000)
  await db.loginAttempt.deleteMany({
    where: {
      phoneNumber,
      idNumberHmac,
      successful: false,
      attemptedAt: { lt: fifteenMinutesAgo }
    }
  })
}
```

**Concurrent request safety:** The `upsert` operation with unique constraint on `identifier` handles race conditions. If two requests hit the limit simultaneously, one will create the lock and the other will update it (or fail unique constraint and retry).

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

export function generateActivationCode(): string {
  return randomInt(0, 1000000).toString().padStart(6, '0')
}
```

**Storage:** Hashed with argon2id (same as passwords)

**Invalidation:**
- Expires after 7 days
- Invalidated after 5 wrong attempts
- Invalidated when password is successfully set
- All older unused codes cancelled when new code is generated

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
  await requireRole(user, ['ADMIN'])
  
  // Page content
}

// src/app/actions/account-management.ts
export async function editUserName(userId: string, newName: string) {
  const { user } = await requireAuth()
  await requireRole(user, ['ADMIN'])
  
  // Business logic
}
```

## Testing Strategy

### Unit Tests (Vitest)

**Coverage targets:**
- Password hashing/verification: 100%
- HMAC computation: 100%
- Phone normalization: 100%
- Rate limiting logic: 100%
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
- Reset and seed before each test suite
- Use transactions to isolate tests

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

**Statement:** For any phone + ID combination that has F failed attempts within 15 minutes where F >= 5, the next login/activation attempt is rejected until 15 minutes have passed since the 5th failure.

**Validates: Requirements 11.1, 11.2, 9.11**

**Test approach:**
- Create sequence of failed attempts
- Verify 5th and subsequent attempts are blocked
- Advance time by 15 minutes, verify unblocked
- Test all three tiers (phone+ID, phone, IP)

### Property 4: Password Verification Inverse

**Statement:** For any password P and its hash H = hashPassword(P), verifyPassword(H, P) = true, and for any password Q where Q ≠ P, verifyPassword(H, Q) = false with overwhelming probability.

**Validates: Requirements 9.8, 10.6**

**Test approach:**
- Property-based test with random passwords
- Verify correct password always succeeds
- Verify incorrect password always fails

### Property 5: Audit Log Immutability

**Statement:** Once an audit log entry is created, it can never be modified or deleted.

**Validates: Requirements 10.6, 14.12**

**Test approach:**
- Create audit log entry
- Attempt UPDATE query on entry
- Attempt DELETE query on entry
- Verify both operations fail or are silently ignored

### Property 6: Activation Code Invalidation

**Statement:** When a new activation code is generated for user U, all previous unused activation codes for U are marked invalid (usedAt is NOT null or attempts >= 5).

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

**Validates: Requirements 5.2, 8.2**

**Test approach:**
- Create user with active session
- Deactivate user
- Verify session no longer valid
- Repeat for password reset

## Deployment Notes

### Environment Variables

**Required for production:**
- `DATABASE_URL`: PostgreSQL connection string
- `HMAC_SECRET`: 32+ character random string for ID number HMAC (MUST BE BACKED UP AND NEVER CHANGED)
- `TRUSTED_IP_HEADER`: Header name set by hosting proxy for client IP (default: 'x-real-ip')
- `ADMIN_NAME`: Full name for first admin account
- `ADMIN_PHONE`: Phone number for first admin account
- `ADMIN_ID_NUMBER`: ID number for first admin account
- `NODE_ENV`: "production"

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
