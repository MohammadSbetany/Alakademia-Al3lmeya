import { createHmac } from 'node:crypto'
import pg from './lab/node_modules/pg/lib/index.js'
const c = new pg.Client(process.env.OWNER_URL), wrap = (h) => createHmac('sha256', process.env.NEW_SECRET).update(h).digest('hex'), t = Date.now()
await c.connect(); await c.query('BEGIN'); await c.query('LOCK TABLE users, login_attempts, rate_limit_locks IN ACCESS EXCLUSIVE MODE')
const { rows } = await c.query('SELECT id, id_number_hmac AS h FROM users')
await c.query('UPDATE users u SET id_number_hmac = n.h FROM unnest($1::uuid[], $2::text[]) AS n(id, h) WHERE u.id = n.id', [rows.map((r) => r.id), rows.map((r) => wrap(r.h))])
await c.query('DELETE FROM sessions'); await c.query('DELETE FROM rate_limit_locks'); await c.query('COMMIT')
const { rows: [x] } = await c.query('SELECT count(DISTINCT id_number_hmac) AS n FROM users'); console.log('changed', rows.length, 'accounts, different values', x.n, Date.now() - t, 'ms'); await c.end()
