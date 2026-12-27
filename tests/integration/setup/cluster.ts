import { execFile, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@/generated/prisma/client'

const run = promisify(execFile)

/** `boss` is the superuser. The site never uses it */
export const ROLES = { boss: 'boss', owner: 'alakademia_owner', app: 'alakademia_app', backup: 'alakademia_backup' } as const
export type RoleName = keyof typeof ROLES

export type Cluster = {
  /** The address of a database for one of the roles */
  url: (role: RoleName, database: string) => string
  /** What PostgreSQL wrote, each line with the role in front */
  log: () => string
  stop: () => Promise<void>
}

/** A client without the settings of src/lib/db, so that the settings of the role can be seen */
export async function withClient<T>(url: string, work: (client: PrismaClient) => Promise<T>): Promise<T> {
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) })
  try {
    return await work(client)
  } finally {
    await client.$disconnect()
  }
}

/** One statement in its own connection. For tests only */
export const execute = (url: string, sql: string) => withClient(url, (client) => client.$executeRawUnsafe(sql))

/** All rights of the app and the backup in this database. The address is the one of the owner */
export const giveSiteRights = (ownerUrl: string) =>
  withClient(ownerUrl, (owner) => owner.$queryRaw`SELECT set_site_rights(${ROLES.app}, ${ROLES.backup})::text`)

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  server.close()
  await once(server, 'close')
  return port
}

async function programFolder(): Promise<string> {
  try {
    return (await run('pg_config', ['--bindir'])).stdout.trim()
  } catch {
    throw new Error('The tests of the database roles need initdb and pg_ctl of PostgreSQL: pg_config was not found')
  }
}

/**
 * An own PostgreSQL in a temporary folder, with the three roles of the site. The PostgreSQL of this computer is never touched.
 *
 * A guard process waits until its input closes, then it stops the server and deletes the folder. The input closes with stop(),
 * and also when this process ends in any other way: a failed test, Ctrl+C or a kill.
 */
export async function startCluster(): Promise<Cluster> {
  const bin = await programFolder()
  const folder = mkdtempSync(join(tmpdir(), 'alakademia_test_cluster_'))
  const data = join(folder, 'data')
  const guard = spawn(
    'sh',
    ['-c', 'cat >/dev/null; "$1/pg_ctl" -D "$2/data" -m immediate stop >/dev/null 2>&1; rm -rf "$2"', 'guard', bin, folder],
    { detached: true, stdio: ['pipe', 'ignore', 'ignore'] }
  )
  const closed = once(guard, 'close')
  guard.unref()
  ;(guard.stdin as Socket).unref()
  const stop = async () => {
    guard.ref()
    guard.stdin!.end()
    await closed
  }

  try {
    const port = await freePort()
    const passwords = Object.fromEntries(Object.keys(ROLES).map((role) => [role, randomBytes(12).toString('hex')])) as Record<RoleName, string>
    const passwordFile = join(folder, 'password')
    writeFileSync(passwordFile, passwords.boss, { mode: 0o600 })
    const env = { ...process.env, LC_ALL: 'C' }
    await run(
      join(bin, 'initdb'),
      ['-D', data, '-U', ROLES.boss, '-A', 'scram-sha-256', `--pwfile=${passwordFile}`, '-E', 'UTF8', '--locale=C', '--no-sync'],
      { env }
    )
    rmSync(passwordFile)
    appendFileSync(join(data, 'postgresql.conf'), [
      '',
      `port = ${port}`,
      "listen_addresses = '127.0.0.1'",
      "unix_socket_directories = ''",
      'fsync = off',
      'full_page_writes = off',
      "timezone = 'Asia/Hebron'", // Not UTC, so a connection without the right setting is noticed
      'log_error_verbosity = terse',
      "log_line_prefix = '%u '",
      '',
    ].join('\n'))
    await run(join(bin, 'pg_ctl'), ['-D', data, '-l', join(folder, 'log'), '-w', 'start'], { env })

    const url: Cluster['url'] = (role, database) => `postgresql://${ROLES[role]}:${passwords[role]}@127.0.0.1:${port}/${database}`
    await withClient(url('boss', 'postgres'), async (boss) => {
      await boss.$executeRawUnsafe(`CREATE ROLE ${ROLES.owner} LOGIN CREATEDB PASSWORD '${passwords.owner}'`)
      await boss.$executeRawUnsafe(`CREATE ROLE ${ROLES.app} LOGIN PASSWORD '${passwords.app}'`)
      await boss.$executeRawUnsafe(`CREATE ROLE ${ROLES.backup} LOGIN PASSWORD '${passwords.backup}'`)
    })
    return { url, log: () => readFileSync(join(folder, 'log'), 'utf8'), stop }
  } catch (error) {
    await stop()
    throw error
  }
}
