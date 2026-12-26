import { describe, expect, it } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'

const TIMESTAMP = 'timestamp(3) with time zone'

const EXPECTED_COLUMNS = {
  users: [
    'id: uuid',
    'full_name: text',
    'phone_number: text',
    'id_number_hmac: text',
    'id_number_last4: text',
    'password_hash: text, nullable',
    'role: "Role"',
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
    `updated_at: ${TIMESTAMP}`,
    `deactivated_at: ${TIMESTAMP}, nullable`,
  ],
  activation_codes: [
    'id: uuid',
    'user_id: uuid',
    'code_hash: text',
    `expires_at: ${TIMESTAMP}`,
    `used_at: ${TIMESTAMP}, nullable`,
    `cancelled_at: ${TIMESTAMP}, nullable`,
    'attempts: integer, default 0',
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
  ],
  sessions: [
    'id: uuid',
    'user_id: uuid',
    'token_hash: text',
    'ip_address: text, nullable',
    `expires_at: ${TIMESTAMP}`,
    'remember_me: boolean, default false',
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
  ],
  login_attempts: [
    'id: uuid',
    'phone_number: text',
    'id_number_hmac: text',
    'ip_address: text, nullable',
    `attempted_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
    'successful: boolean, nullable',
    'attempt_type: text',
  ],
  rate_limit_locks: [
    'id: uuid',
    'identifier: text',
    `locked_until: ${TIMESTAMP}`,
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
  ],
  audit_logs: [
    'id: uuid',
    'user_id: uuid, nullable',
    'action: text',
    'details: jsonb',
    'ip_address: text, nullable',
    `created_at: ${TIMESTAMP}, default CURRENT_TIMESTAMP`,
  ],
}

const EXPECTED_INDEXES = [
  'activation_codes (id) primary key',
  'activation_codes (user_id, created_at)',
  'audit_logs (created_at)',
  'audit_logs (id) primary key',
  'audit_logs (user_id, created_at)',
  'login_attempts (id) primary key',
  'login_attempts (ip_address, attempted_at)',
  'login_attempts (phone_number, attempted_at)',
  'login_attempts (phone_number, id_number_hmac, attempted_at)',
  'rate_limit_locks (id) primary key',
  'rate_limit_locks (identifier) unique',
  'sessions (id) primary key',
  'sessions (token_hash) unique',
  'sessions (user_id) unique',
  'users (id) primary key',
  'users (id_number_hmac) unique',
  'users (phone_number, id_number_hmac)',
]

const EXPECTED_FOREIGN_KEYS = [
  'activation_codes: FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE',
  'audit_logs: FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT',
  'sessions: FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE',
]

type Column = {
  table: string
  column: string
  type: string
  nullable: boolean
  default: string | null
}

function readColumns() {
  return db.$queryRaw<Column[]>`
    SELECT c.relname::text AS "table", a.attname::text AS "column",
           format_type(a.atttypid, a.atttypmod) AS "type", NOT a.attnotnull AS "nullable",
           pg_get_expr(d.adbin, d.adrelid) AS "default"
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
      AND c.relname <> '_prisma_migrations'
    ORDER BY c.relname, a.attnum`
}

async function readLines(query: Promise<{ line: string }[]>) {
  return (await query).map((row) => row.line)
}

let count = 0

function newUser(overrides: Partial<Prisma.UserCreateInput> = {}) {
  count += 1
  return db.user.create({
    data: {
      fullName: 'مستخدم تجريبي',
      phoneNumber: `05990001${String(count).padStart(2, '0')}`,
      idNumberHmac: `schema-test-hmac-${count}`,
      idNumberLast4: '0000',
      role: 'STUDENT',
      ...overrides,
    },
  })
}

function newSession(userId: string, tokenHash: string, expiresAt = new Date()) {
  return db.session.create({ data: { userId, tokenHash, expiresAt } })
}

describe('the schema in the PostgreSQL catalog', () => {
  it('has exactly the designed tables and columns', async () => {
    const actual: Record<string, string[]> = {}
    for (const row of await readColumns()) {
      const nullable = row.nullable ? ', nullable' : ''
      const byDefault = row.default === null ? '' : `, default ${row.default}`
      actual[row.table] ??= []
      actual[row.table].push(`${row.column}: ${row.type}${nullable}${byDefault}`)
    }
    expect(actual).toEqual(EXPECTED_COLUMNS)
  })

  it('stores every date and time as timestamptz(3)', async () => {
    const dates = (await readColumns()).filter((row) => /date|time/.test(row.type))
    expect(dates).toHaveLength(13)
    expect(new Set(dates.map((row) => row.type))).toEqual(new Set([TIMESTAMP]))
  })

  it('uses snake_case for every table and column', async () => {
    for (const { table, column } of await readColumns()) {
      expect(table).toMatch(/^[a-z]+(_[a-z0-9]+)*$/)
      expect(column).toMatch(/^[a-z]+(_[a-z0-9]+)*$/)
    }
  })

  it('has exactly the designed indexes, with their columns in order', async () => {
    const actual = await readLines(db.$queryRaw`
      SELECT format('%s (%s)%s', c.relname, string_agg(a.attname, ', ' ORDER BY k.position),
                    CASE WHEN i.indisprimary THEN ' primary key'
                         WHEN i.indisunique THEN ' unique' ELSE '' END) AS "line"
      FROM pg_index i
      JOIN pg_class c ON c.oid = i.indrelid
      CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(attnum, position)
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname <> '_prisma_migrations'
        AND i.indisvalid AND i.indpred IS NULL
      GROUP BY i.indexrelid, c.relname, i.indisprimary, i.indisunique`)
    expect(actual.sort()).toEqual(EXPECTED_INDEXES)
  })

  it('has exactly the designed foreign keys and delete rules', async () => {
    const actual = await readLines(db.$queryRaw`
      SELECT format('%s: %s', conrelid::regclass, pg_get_constraintdef(oid)) AS "line"
      FROM pg_constraint
      WHERE contype = 'f' AND connamespace = 'public'::regnamespace`)
    expect(actual.sort()).toEqual(EXPECTED_FOREIGN_KEYS)
  })

  it('has one enum, Role, with the three roles', async () => {
    const actual = await readLines(db.$queryRaw`
      SELECT format('%s: %s', t.typname, string_agg(e.enumlabel, ', ' ORDER BY e.enumsortorder)) AS "line"
      FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
      WHERE t.typnamespace = 'public'::regnamespace
      GROUP BY t.typname`)
    expect(actual).toEqual(['Role: ADMIN, TEACHER, STUDENT'])
  })
})

describe('the schema rules', () => {
  it('lets two users share a phone number', async () => {
    const first = await newUser()
    const second = await newUser({ phoneNumber: first.phoneNumber })
    expect(await db.user.count({ where: { phoneNumber: first.phoneNumber } })).toBe(2)
    expect(second.id).not.toBe(first.id)
  })

  it('refuses a second user with the same ID number', async () => {
    const { idNumberHmac } = await newUser()
    await expect(newUser({ idNumberHmac })).rejects.toMatchObject({ code: 'P2002' })
    expect(await db.user.count({ where: { idNumberHmac } })).toBe(1)
  })

  it('refuses a second session for one user', async () => {
    const { id } = await newUser()
    await newSession(id, 'token-a')
    await expect(newSession(id, 'token-b')).rejects.toMatchObject({ code: 'P2002' })
    expect(await db.session.count({ where: { userId: id } })).toBe(1)
  })

  it('refuses a session token that is already used', async () => {
    const [first, second] = [await newUser(), await newUser()]
    await newSession(first.id, 'token-c')
    await expect(newSession(second.id, 'token-c')).rejects.toMatchObject({ code: 'P2002' })
  })

  it('refuses a second lock with the same identifier', async () => {
    const data = { identifier: 'phone:0599000199', lockedUntil: new Date() }
    await db.rateLimitLock.create({ data })
    await expect(db.rateLimitLock.create({ data })).rejects.toMatchObject({ code: 'P2002' })
  })

  it('deletes sessions and activation codes with their user', async () => {
    const { id } = await newUser()
    await newSession(id, 'token-d')
    await db.activationCode.create({ data: { userId: id, codeHash: 'x', expiresAt: new Date() } })
    await db.user.delete({ where: { id } })
    expect(await db.session.count({ where: { userId: id } })).toBe(0)
    expect(await db.activationCode.count({ where: { userId: id } })).toBe(0)
  })

  it('refuses to delete a user who has audit log entries', async () => {
    const { id } = await newUser()
    await db.auditLog.create({ data: { userId: id, action: 'test', details: {} } })
    await expect(db.user.delete({ where: { id } })).rejects.toMatchObject({ code: 'P2003' })
    expect(await db.user.count({ where: { id } })).toBe(1)
  })

  // The adapter shifts every date when the connection does not use UTC
  it('connects in UTC, whatever the time zone of the server is', async () => {
    const actual = await readLines(db.$queryRaw`SELECT current_setting('TimeZone') AS "line"`)
    expect(actual).toEqual(['UTC'])
  })

  it('reads a time set by the database as the current time', async () => {
    await db.$executeRaw`
      INSERT INTO rate_limit_locks (id, identifier, locked_until)
      VALUES (gen_random_uuid(), 'phone:0599000198', now())`
    const lock = await db.rateLimitLock.findUniqueOrThrow({
      where: { identifier: 'phone:0599000198' },
    })
    expect(Math.abs(Date.now() - lock.createdAt.getTime())).toBeLessThan(60_000)
    expect(Math.abs(Date.now() - lock.lockedUntil.getTime())).toBeLessThan(60_000)
  })

  it('stores the exact moment of a date', async () => {
    const expiresAt = new Date('2026-07-01T10:20:30.123Z')
    const { id: userId } = await newUser()
    const { id } = await newSession(userId, 'token-e', expiresAt)

    expect((await db.session.findUniqueOrThrow({ where: { id } })).expiresAt).toEqual(expiresAt)
    const stored = await readLines(db.$queryRaw`
      SELECT (expires_at AT TIME ZONE 'UTC')::text AS "line" FROM sessions WHERE id = ${id}::uuid`)
    expect(stored).toEqual(['2026-07-01 10:20:30.123'])
  })
})
