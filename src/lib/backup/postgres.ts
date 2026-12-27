import { spawn } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@/generated/prisma/client'
import { errorCode, Refusal } from '@/lib/operations/deploy-database'

const CONNECT_MS = 10_000
/** A program that hangs must not wait forever: the next backup comes in an hour */
const PROGRAM_MS = 50 * 60_000

/** Connects with one address. `name` is its variable, for the error */
export async function connect<T>(name: string, url: string, work: (client: PrismaClient) => Promise<T>): Promise<T> {
  const client = new PrismaClient({
    // Like src/lib/db: the adapter needs UTC
    adapter: new PrismaPg({
      connectionString: url, connectionTimeoutMillis: CONNECT_MS, options: '-c TimeZone=UTC', keepAlive: true,
    }),
    transactionOptions: { maxWait: CONNECT_MS, timeout: PROGRAM_MS },
  })
  try {
    try {
      await client.$queryRaw`SELECT 1`
    } catch (error) {
      throw new Refusal(`${name} does not work: ${errorCode(error)}`)
    }
    return await work(client)
  } finally {
    await client.$disconnect()
  }
}

/** The address as the variables that the programs of PostgreSQL read. An argument would be in the list of processes */
export function pgEnvironment(url: string): Record<string, string> {
  const { hostname, port, username, password, pathname, searchParams } = new URL(url)
  const settings = Object.fromEntries(searchParams)
  delete settings.schema // Only Prisma knows it
  const { sslmode, sslrootcert, ...others } = settings
  if (Object.keys(others).length > 0 || (sslmode && !['disable', 'verify-full'].includes(sslmode)) || (sslrootcert && !sslmode)) {
    // `require` and `prefer` mean different things to pg_dump and to Node.js, and do not check the certificate
    throw new Refusal('after the ? of an address, only sslmode=verify-full (or disable) and sslrootcert are allowed')
  }
  let secret: string
  try {
    secret = decodeURIComponent(password)
  } catch {
    throw new Refusal('the password in an address must have special characters as %23 for #, %2F for / and %25 for %')
  }
  return {
    PGHOST: hostname.replace(/^\[|\]$/g, ''),
    PGPORT: port || '5432',
    PGUSER: decodeURIComponent(username),
    PGPASSWORD: secret,
    PGDATABASE: decodeURIComponent(pathname.slice(1)),
    PGCONNECT_TIMEOUT: String(CONNECT_MS / 1000),
    // Without a file, both sides trust the certificates that the computer trusts
    ...(sslmode && { PGSSLMODE: sslmode }),
    ...(sslmode === 'verify-full' && { PGSSLROOTCERT: sslrootcert ?? 'system' }),
  }
}

export type Program = {
  input: Writable
  output: Readable
  /** Rejects with a Refusal when the program did not end well */
  ended: Promise<void>
  stop: () => void
}

/** Starts pg_dump or pg_restore. Its messages can have an address or values of rows, so they are never shown */
export function startProgram(program: 'pg_dump' | 'pg_restore', args: string[], url: string): Program {
  const child = spawn(program, args, {
    env: { PATH: process.env.PATH, LC_ALL: 'C', ...pgEnvironment(url) } as unknown as NodeJS.ProcessEnv,
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: PROGRAM_MS,
    killSignal: 'SIGKILL',
  })
  let said = ''
  child.stderr.on('data', (data) => { said = (said + data).slice(0, 10_000) })
  child.stdin.on('error', () => {}) // It ended before it read everything. `ended` has the reason
  const ended = new Promise<void>((resolve, reject) => {
    child.on('error', (error) => reject(new Refusal(describe(program, errorCode(error), ''))))
    child.on('close', (code, signal) => (code === 0 ? resolve() : reject(new Refusal(describe(program, signal ?? `code ${code}`, said)))))
  })
  ended.catch(() => {}) // The caller asks for it later
  return { input: child.stdin, output: child.stdout, ended, stop: () => void child.kill('SIGKILL') }
}

function describe(program: string, end: string, said: string): string {
  if (end === 'ENOENT') return `${program} was not found. It must be on this computer, in the version of the server or newer`
  if (/server version mismatch/.test(said)) return `${program} is older than the database. It must have the version of the server or a newer one`
  if (/unsupported version/.test(said)) return `${program} is older than the pg_dump that made the backup`
  if (/(lock|statement) timeout/.test(said)) return `${program} waited too long for a table. Is a migration running?`
  // Names of tables, never the values that follow them
  const denied = /permission denied for (table|sequence|schema|view) (\w+)/.exec(said)
  if (denied) return `${program} has no right for the ${denied[1]} ${denied[2]}. Run npm run db:deploy`
  const place = /Command was: ([A-Z]+(?: [A-Z]+)* [\w."]+)/.exec(said)?.[1] ?? /COPY failed for table "(\w+)"/.exec(said)?.[1]
  return `${program} ended with ${end}${place ? ` at ${place}` : ''}`
}
