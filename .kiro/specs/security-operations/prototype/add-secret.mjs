import { createHmac } from 'node:crypto'
import pg from '../lab/node_modules/pg/lib/index.js'
const c = new pg.Client(process.env.APP_URL), wrap = (h) => createHmac('sha256', process.env.NEW_SECRET).update(h).digest('hex'), t = Date.now()
await c.connect()
const { rows: [o] } = await c.query('SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename = current_user AND datname = current_database() AND pid <> pg_backend_pid()'); console.log('other connections of the site', o.n)
await c.query('BEGIN'); await c.query('LOCK TABLE users, login_attempts, rate_limit_locks, sessions IN ACCESS EXCLUSIVE MODE')
for (const table of ['users', 'login_attempts']) { const { rows } = await c.query(`SELECT id, id_number_hmac AS h FROM ${table}`)
  await c.query(`UPDATE ${table} u SET id_number_hmac = n.h FROM unnest($1::uuid[], $2::text[]) AS n(id, h) WHERE u.id = n.id`, [rows.map((r) => r.id), rows.map((r) => wrap(r.h))]); console.log(table, rows.length) }
await c.query('DELETE FROM rate_limit_locks'); await c.query('DELETE FROM sessions'); if (process.env.FAIL) { await c.end(); console.log('stopped before the end'); process.exit() }
await c.query('COMMIT'); console.log(Date.now() - t, 'ms'); await c.end()
