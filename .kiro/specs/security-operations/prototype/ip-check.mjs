// Through the public address: one wrong login with a false header, then read which address the site saved
import http from 'node:http'
import pg from './lab/node_modules/pg/lib/index.js'
const target = 3138, db = new pg.Client(process.env.DATABASE_URL); await db.connect()
const proxy = (port, change) => http.createServer((q, s) => { const h = { ...q.headers }; change(h, q); q.pipe(http.request({ port: target, path: q.url, method: q.method, headers: h }, (r) => { s.writeHead(r.statusCode, r.rawHeaders); r.pipe(s) })) }).listen(port)
const cases = { replaces: (h, q) => { h['x-real-ip'] = '203.0.113.50' }, 'passes on': (h) => { h['x-real-ip'] ??= '203.0.113.50' }, 'adds to it': (h) => { h['x-real-ip'] = [h['x-real-ip'], '203.0.113.50'].filter(Boolean).join(', ') }, 'removes it': (h) => { delete h['x-real-ip'] } }
let port = 6601
for (const [name, change] of Object.entries(cases)) {
  const server = proxy(++port, change), base = `http://localhost:${port}`, phone = `05999999${String(port % 100).padStart(2, "0")}`
  const page = await (await fetch(base + '/login')).text(), form = new FormData()
  for (const m of page.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) form.set(/name="([^"]*)"/.exec(m[0])[1], (/value="([^"]*)"/.exec(m[0])?.[1] ?? '').replaceAll('&quot;', '"').replaceAll('&amp;', '&'))
  form.set('phoneNumber', phone); form.set('idNumber', '100000009')
  const r = await fetch(base + '/login', { method: 'POST', body: form, headers: { origin: base, 'x-real-ip': '192.0.2.66', 'x-forwarded-for': '192.0.2.66' } })
  const { rows } = await db.query('SELECT ip_address FROM login_attempts WHERE phone_number = $1 ORDER BY attempted_at DESC LIMIT 1', [phone])
  const saved = rows[0]?.ip_address; console.log(name.padEnd(12), r.status, 'saved:', saved, saved === '192.0.2.66' ? 'BAD: a visitor chooses the address' : saved ? 'good' : 'BAD: no address, no limit for it')
  server.close()
}
process.exit()
