// restore.mjs <file.dump.age>  with IDENTITY and OWNER_URL of an empty database
import { spawn } from 'node:child_process'
import { createReadStream, readFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { once } from 'node:events'
import { Decrypter } from 'age-encryption'
import pg from '../lab/node_modules/pg/lib/index.js'
const file = process.argv[2], t0 = Date.now(), url = process.env.OWNER_URL
const restore = spawn('pg_restore', ['--no-owner', '--no-privileges', '--single-transaction', '--exit-on-error', '-d', url], { stdio: ['pipe', 'inherit', 'pipe'] })
let said = ''; restore.stderr.on('data', (d) => { said += d })
const ended = once(restore, 'close')
const age = new Decrypter(); age.addIdentity(process.env.IDENTITY)
try { await pipeline(Readable.fromWeb(await age.decrypt(Readable.toWeb(createReadStream(file)))), restore.stdin) }
catch (error) { restore.kill('SIGKILL'); await ended; console.error('NOT RESTORED:', error.message.slice(0, 120)); process.exit(1) }
const [code] = await ended
if (code !== 0) { console.error('NOT RESTORED: pg_restore', code, said.slice(0, 200)); process.exit(1) }
const client = new pg.Client(url); await client.connect()
const { counts } = JSON.parse(readFileSync(file.replace('.dump.age', '.json')))
let wrong = 0
for (const [t, n] of Object.entries(counts)) { const m = Number((await client.query(`SELECT count(*) AS n FROM ${client.escapeIdentifier(t)}`)).rows[0].n); if (m !== n) { wrong++; console.error(t, n, m) } }
await client.end(); console.log('restored', Object.keys(counts).length, 'tables,', Object.values(counts).reduce((a, b) => a + b), 'rows, different tables:', wrong, Date.now() - t0, 'ms')
