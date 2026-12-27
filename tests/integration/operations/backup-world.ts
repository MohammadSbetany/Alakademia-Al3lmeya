import { randomUUID } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generateIdentity, identityToRecipient } from 'age-encryption'
import { afterAll, beforeAll, expect } from 'vitest'
import { saveBackup } from '@/lib/backup'
import { execute, giveSiteRights, ROLES, startCluster, withClient, type Cluster, type RoleName } from '../setup/cluster'
import { migrate } from '../setup/migrate'

// An own PostgreSQL with the three roles and the database `site`, a pair of keys made for this run, and folders for the storages.
// `db` is the app role in `site`, like on a real server.

export const SITE = 'site'
/** A text that must never be readable in a backup */
export const KNOWN_NAME = 'Known Name In The Database'

export let cluster: Cluster
export let privateKey: string
export let publicKey: string
export const folder = mkdtempSync(join(tmpdir(), 'alakademia_test_backup_'))

beforeAll(async () => {
  cluster = await startCluster()
  await newDatabase(SITE)
  migrate(cluster.url('owner', SITE))
  await giveSiteRights(cluster.url('owner', SITE))
  process.env.DATABASE_URL = cluster.url('app', SITE)
  privateKey = await generateIdentity()
  publicKey = await identityToRecipient(privateKey)
})
afterAll(async () => {
  await cluster?.stop()
  rmSync(folder, { recursive: true, force: true })
})

export const newDatabase = (name: string) => execute(cluster.url('owner', 'postgres'), `CREATE DATABASE ${name}`)
export const query = <T>(role: RoleName, sql: string, database = SITE) =>
  withClient(cluster.url(role, database), (client) => client.$queryRawUnsafe<T[]>(sql))

/** A new empty folder. The first backup in it makes no other folder than its own */
export const newFolder = () => join(folder, randomUUID())
/** All files in it, with the folder in front */
export const filesIn = (root: string): string[] =>
  existsSync(root)
    ? readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(root.length + 1)).sort()
    : []

export type Changes = Record<string, string | undefined>
export const backupEnv = (backups: string, changes: Changes = {}): Changes => ({
  PATH: process.env.PATH,
  BACKUP_DATABASE_URL: cluster.url('backup', SITE),
  BACKUP_PUBLIC_KEY: publicKey,
  BACKUP_DRIVER: 'local',
  BACKUP_LOCAL_DIR: backups,
  STORAGE_DRIVER: 'local',
  STORAGE_LOCAL_DIR: process.env.STORAGE_LOCAL_DIR,
  ...changes,
})

/** Runs the backup in this process. `problem` is the reason of a failure */
export async function backup(backups: string, { changes, now }: { changes?: Changes; now?: Date } = {}) {
  const lines: string[] = []
  const problem = await saveBackup(backupEnv(backups, changes), { say: (line) => lines.push(line), now })
  expectNoSecret([...lines, problem].join('\n'))
  return { problem, lines }
}

/** No password, address, role or key, also not in an error (7.8) */
export function expectNoSecret(output: string): void {
  expect(output).not.toMatch(/postgres(ql)?:\/\/(?!role:password@host)|127\.0\.0\.1|alakademia_owner|alakademia_app|alakademia_backup|AGE-SECRET-KEY-\w/)
  expect(output).not.toContain(KNOWN_NAME)
  expect(output).not.toContain(publicKey.slice(0, 60))
  for (const role of Object.keys(ROLES) as RoleName[]) {
    const { password, port } = new URL(cluster.url(role, 'x'))
    expect(output).not.toContain(password)
    expect(output).not.toContain(port)
  }
}

/** A program in front of the real one in PATH, as a shell script. "$REAL" is the real one. Returns what undoes it */
export function replaceProgram(name: 'pg_dump' | 'pg_restore', script: string): () => void {
  const before = process.env.PATH!
  const real = before.split(':').map((dir) => join(dir, name)).find((file) => existsSync(file))
  const bin = newFolder()
  mkdirSync(bin)
  writeFileSync(join(bin, name), `#!/bin/sh\nREAL="${real}"\n${script}\n`)
  chmodSync(join(bin, name), 0o755)
  process.env.PATH = `${bin}:${before}`
  return () => void (process.env.PATH = before)
}

export const readJson = (root: string, name: string) => JSON.parse(readFileSync(join(root, name), 'utf8'))
export const notes = async () =>
  Object.fromEntries((await query<{ name: string; time: string }>('boss', `
    SELECT name, to_char(saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS time FROM backup_notes ORDER BY name`))
    .map(({ name, time }) => [name, time]))

/** A file with the private key, as `age-keygen` writes it */
export function keyFile(key = privateKey): string {
  const file = newFolder()
  writeFileSync(file, `# created: 2026-12-27T10:00:00Z\n# public key: ${publicKey}\n${key}\n`, { mode: 0o600 })
  return file
}
