import { createHash, createHmac, randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
const key = createHmac('sha256', process.env.HMAC_SECRET).update('session token').digest()
const w = JSON.parse(readFileSync('world.json')); const rows = []
for (const p of w.people) { const r = randomBytes(16).toString('hex'), t = r + createHmac('sha256', key).update(r).digest('hex').slice(0, 32)
  p.cookie = `session=${t}`; rows.push(`(gen_random_uuid(),'${p.id}','${createHash('sha256').update(t).digest('hex')}',now()+interval '1 day',now())`) }
writeFileSync('world.json', JSON.stringify(w)); writeFileSync('sessions.sql', 'insert into sessions(id,user_id,token_hash,expires_at,created_at) values ' + rows.join(',') + ';')
