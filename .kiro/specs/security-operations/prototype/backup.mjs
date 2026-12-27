// DATABASE_URL (role that only reads) and RECIPIENT -> <folder>/<time>.dump.age and .json with the row counts
import { spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { rename, rm, stat, writeFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { once } from 'node:events'
import { Encrypter } from 'age-encryption'
import pg from '../lab/node_modules/pg/lib/index.js'
const url = process.env.BACKUP_DATABASE_URL, folder = process.argv[2], t0 = Date.now()
const name = `${folder}/${new Date().toISOString().replace(/[:.]/g, '-')}`
const client = new pg.Client(url); await client.connect()
await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
const { rows: [{ id }] } = await client.query('SELECT pg_export_snapshot() AS id')
const { rows: tables } = await client.query("SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY 1")
const counts = {}
for (const { relname } of tables) counts[relname] = Number((await client.query(`SELECT count(*) AS n FROM ${client.escapeIdentifier(relname)}`)).rows[0].n)
const u = new URL(url)
const env = { PATH: process.env.PATH, PGPASSWORD: decodeURIComponent(u.password), PGHOST: u.hostname, PGPORT: u.port, PGUSER: u.username, PGDATABASE: u.pathname.slice(1) }
const dump = spawn('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', `--snapshot=${id}`], { env, stdio: ['ignore', 'pipe', 'inherit'] })
const ended = once(dump, 'close')
if (process.env.KILL_DUMP) setTimeout(() => dump.kill(), Number(process.env.KILL_DUMP))
const age = new Encrypter(); age.addRecipient(process.env.RECIPIENT)
try {
  await pipeline(Readable.fromWeb(await age.encrypt(Readable.toWeb(dump.stdout))), createWriteStream(`${name}.part`))
  const [code] = await ended
  if (code !== 0) throw new Error(`pg_dump ended with ${code}`)
  await writeFile(`${name}.json`, JSON.stringify({ counts }))
  await rename(`${name}.part`, `${name}.dump.age`)
} catch (error) { await rm(`${name}.part`, { force: true }); console.error('BACKUP FAILED', error.message); process.exit(1) }
await client.query('ROLLBACK')
await client.query("INSERT INTO site_state VALUES ('last_backup', $1, now()) ON CONFLICT (name) DO UPDATE SET value = $1, updated_at = now()", [String((await stat(`${name}.dump.age`)).size)])
await client.end(); console.log(name, (await stat(`${name}.dump.age`)).size, 'bytes', Date.now() - t0, 'ms')
