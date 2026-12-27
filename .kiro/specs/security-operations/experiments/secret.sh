#!/bin/bash
# After a restore: does login work, with the right and with another secret? Then change the secret without the ID numbers
cd /private/tmp/claude-501/s/129028838289/scratchpad/tmp-academics; . ./env.sh
R=alakademia_test_academics_restored; O=postgresql://alakademia_owner:lab_owner_pw@127.0.0.1:55433/$R
export DATABASE_URL=postgresql://alakademia_app:lab_app_pw@127.0.0.1:55433/$R
cat > lab/login-try.ts <<'T'
import { readFileSync } from 'node:fs'
import { createHmac } from 'node:crypto'
import { db } from '@/lib/db'
import { loginWithNumbers } from '@/lib/auth/login-user'
const w = JSON.parse(readFileSync('../world.json', 'utf8')), p = w.people[Number(process.argv[2])]
const r = await loginWithNumbers({ phoneNumber: p.phone, idNumber: p.idNumber, rememberMe: false, ipAddress: '198.51.100.1' })
console.log(process.argv[3], r.success ? 'login works' : r.error)
await db.$disconnect()
T
try() { (cd lab && node --import ./scripts/register-ts.mjs login-try.ts "$1" "$2" 2>&1 | grep -v Warning | tail -1); }
try 10 "same secret:"
HMAC_SECRET=another-secret-xxxxxxxxxxxxxxxxxxxxxxxx try 11 "another secret:"
cat > change-secret.mjs <<'T'
import { createHmac } from 'node:crypto'
import pg from './lab/node_modules/pg/lib/index.js'
const c = new pg.Client(process.env.OWNER_URL), wrap = (h) => createHmac('sha256', process.env.NEW_SECRET).update(h).digest('hex'), t = Date.now()
await c.connect(); await c.query('BEGIN'); await c.query('LOCK TABLE users, login_attempts, rate_limit_locks IN ACCESS EXCLUSIVE MODE')
const { rows } = await c.query('SELECT id, id_number_hmac AS h FROM users')
await c.query('UPDATE users u SET id_number_hmac = n.h FROM unnest($1::uuid[], $2::text[]) AS n(id, h) WHERE u.id = n.id', [rows.map((r) => r.id), rows.map((r) => wrap(r.h))])
await c.query('DELETE FROM sessions'); await c.query('DELETE FROM rate_limit_locks'); await c.query('COMMIT')
const { rows: [x] } = await c.query('SELECT count(DISTINCT id_number_hmac) AS n FROM users'); console.log('changed', rows.length, 'accounts, different values', x.n, Date.now() - t, 'ms'); await c.end()
T
export NEW_SECRET=the-new-secret-yyyyyyyyyyyyyyyyyyyyyyyyyyyy; OWNER_URL=$O node change-secret.mjs
try 12 "old code after the change:"
cp lab/src/lib/security/hmac.ts hmac.bak
python3 - <<'P'
p='lab/src/lib/security/hmac.ts'; s=open(p).read()
s=s.replace("return createHmac('sha256', env.HMAC_SECRET).update(idNumber).digest('hex')","const first = createHmac('sha256', env.HMAC_SECRET).update(idNumber).digest('hex')\n  return process.env.NEW_SECRET ? createHmac('sha256', process.env.NEW_SECRET).update(first).digest('hex') : first"); open(p,'w').write(s)
P
try 13 "both secrets:"; cp hmac.bak lab/src/lib/security/hmac.ts; rm hmac.bak
