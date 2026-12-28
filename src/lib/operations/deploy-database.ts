import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@/generated/prisma/client'
import {
  readConnection, readDatabaseState, readMigrations, readRolePower, readSavedSettings, roleExists, saveSessionSettings, setSiteRights,
} from '@/lib/db/queries/operations'
import { findDatabaseProblems, PROBLEMS } from './start-checks'

// Only for scripts/deploy-database.ts, so index.ts does not export it: the running site must never have the owner role.
// No line of the output has an address, a password or the message of an error, because a message can contain them.

/** An answer of the command that explains what is wrong. Its text has no secret */
export class Refusal extends Error {}

export const BACKUP_TOO_STRONG = 'the backup role can do more than read the tables and save its notes. It must own nothing, belong to no other role and have no special rights'

const ADDRESSES = ['OWNER_DATABASE_URL', 'DATABASE_URL', 'BACKUP_DATABASE_URL'] as const
type Address = { url: string; role: string; database: string }

const PROJECT = fileURLToPath(new URL('../../../', import.meta.url))
const PRISMA = fileURLToPath(new URL('../../../node_modules/prisma/build/index.js', import.meta.url))
const CONNECT_MS = 10_000

type Env = Record<string, string | undefined>
type Options = { say?: (line: string) => void; project?: string }

/**
 * Applies the migrations as the owner of the tables, and then sets all rights and settings of the app and the backup again.
 * Returns the reason when a step failed. It can always run again.
 */
export async function deployDatabase(env: Env, { say = console.log, project = PROJECT }: Options = {}): Promise<string | null> {
  let step = ''
  const start = (name: string) => {
    step = name
    say(`${name} ...`)
  }

  try {
    start('1. Addresses and roles')
    const [owner, app, backup] = ADDRESSES.map((name) => readAddress(name, env[name]))
    refuseEqual(owner.role, app.role, backup.role)
    if (owner.database !== app.database || owner.database !== backup.database) {
      throw new Refusal('the three addresses need the same database')
    }
    const before = await connect(owner.url, async (client) => {
      if (!(await roleExists(client, backup.role))) throw new Refusal('the role of BACKUP_DATABASE_URL does not exist')
      return { connection: await readConnection(client), migrations: await readMigrations(client) }
    }, 'OWNER_DATABASE_URL')
    // The name of a role in an address can be another one than in the database, for example behind a pooler
    const site = await connect(app.url, readConnection, 'DATABASE_URL')
    refuseEqual(before.connection.role, site.role, backup.role)
    if (site.database !== before.connection.database) throw new Refusal('OWNER_DATABASE_URL and DATABASE_URL are two different servers')

    start('2. Migrations')
    await migrate(owner.url, env, project)
    const applied = (await connect(owner.url, readMigrations)).filter((name) => !before.migrations.includes(name))
    say(applied.length === 0 ? '   nothing new' : applied.map((name) => `   ${name}`).join('\n'))

    start('3. Rights of the app and the backup')
    await connect(owner.url, (client) => setSiteRights(client, site.role, backup.role))

    start('4. Settings of the app role')
    await connect(app.url, (client) => client.$transaction((tx) => saveSessionSettings(tx)))

    start('5. Check as the app role')
    const problems = await connect(app.url, async (client) =>
      findDatabaseProblems({ ...(await readDatabaseState(client)), ...(await readSavedSettings(client)) })
    )
    if (problems.length > 0) throw new Refusal(problems.map((problem) => PROBLEMS[problem]).join('; '))

    // The site and the backup run on the same server, so a thief there has this role too
    start('6. Check of the backup role')
    const power = await connect(owner.url, (client) => readRolePower(client, backup.role))
    if (Object.values(power).some(Boolean)) throw new Refusal(BACKUP_TOO_STRONG)
  } catch (error) {
    return `Failed in step "${step}": ${error instanceof Refusal ? error.message : errorCode(error)}`
  }
  say('The database is ready.')
  return null
}

export function refuseEqual(...roles: string[]): void {
  if (new Set(roles).size < roles.length) throw new Refusal('the three addresses need three different roles')
}

export function readAddress(name: string, value: string | undefined): Address {
  if (!value) throw new Refusal(`${name} is missing`)
  const url = URL.parse(value)
  const role = decode(url?.username)
  const database = decode(url?.pathname.slice(1))
  if (!url || !/^postgres(ql)?:$/.test(url.protocol) || !url.hostname || !role || !database) {
    throw new Refusal(`${name} must be postgresql://role:password@host:port/database`)
  }
  return { url: value, role, database }
}

function decode(text = ''): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return ''
  }
}

/** Without the settings of src/lib/db: what counts is what PostgreSQL gives to the role */
async function connect<T>(url: string, work: (client: PrismaClient) => Promise<T>, address?: string): Promise<T> {
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, connectionTimeoutMillis: CONNECT_MS }) })
  try {
    return await work(client)
  } catch (error) {
    if (!address || error instanceof Refusal) throw error
    throw new Refusal(`${address} does not work: ${errorCode(error)}`)
  } finally {
    await client.$disconnect()
  }
}

/** The address of the owner is only in the environment of this one process */
async function migrate(url: string, env: Env, project: string): Promise<void> {
  const { OWNER_DATABASE_URL, BACKUP_DATABASE_URL, ...others } = env
  try {
    await promisify(execFile)(process.execPath, [PRISMA, 'migrate', 'deploy'], {
      cwd: project,
      // prisma.config.ts does not read .env when DATABASE_URL is set
      env: { ...(others as NodeJS.ProcessEnv), DATABASE_URL: url, CHECKPOINT_DISABLE: '1' },
    })
  } catch (error) {
    // Prisma prints the address and values of rows. Only these three parts of its text are safe
    const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string }
    const text = `${stdout}\n${stderr}`
    const name = text.match(/\b\d{14}_\w+/g)?.at(-1) // The last one that was tried
    const what = [text.match(/\bP\d{4}\b/)?.[0], name, text.match(/(?<=Database error code: )\w{5}\b/)?.[0]].filter(Boolean).join(', ')
    throw new Refusal(`${what || 'prisma migrate deploy did not work'}. The rights were not changed, but a part of this migration can be saved`)
  }
}

/** The code of PostgreSQL, of Prisma or of the network. Never the message */
export function errorCode(error: unknown): string {
  const { name, code, meta } = (error ?? {}) as {
    name?: string
    code?: string
    meta?: { driverAdapterError?: { cause?: { originalCode?: string; kind?: string } } }
  }
  const cause = meta?.driverAdapterError?.cause
  const found = cause?.originalCode ?? cause?.kind ?? code ?? name ?? 'unknown error'
  // A server that never answers (a firewall, a wrong address) has no code: the driver gives up with this fixed text
  const isSilent = found === 'Error' && (error as Error).message === 'Connection terminated due to connection timeout'
  return isSilent ? NO_ANSWER : found
}

/** In the place of a code, for a database server that did not answer within the time of a connection */
export const NO_ANSWER = 'NoAnswerInTime'
