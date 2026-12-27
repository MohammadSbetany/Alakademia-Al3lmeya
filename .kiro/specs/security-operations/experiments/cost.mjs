import { execFileSync } from 'node:child_process'
import http from 'node:http'
const pid = process.argv[2], agent = new http.Agent({ keepAlive: true, maxSockets: 20 })
const cpu = () => { const [m, s] = execFileSync('ps', ['-o', 'cputime=', '-p', pid]).toString().trim().split(':'); return m * 60 + Number(s) }
const get = (path, headers) => new Promise((res) => http.get({ port: 3138, path, agent, headers: { 'x-real-ip': '198.51.100.77', ...headers } }, (r) => { r.resume(); r.on('end', () => res(r.statusCode)) }))
async function run(name, n, path, headers) { const st = {}; const c = cpu(), t = Date.now(); let i = 0
  await Promise.all(Array.from({ length: 20 }, async () => { while (i++ < n) { const s = await get(path, headers); st[s] = (st[s] ?? 0) + 1 } }))
  const d = cpu() - c; console.log(name.padEnd(34), JSON.stringify(st), 'CPU per request', (d / n * 1000).toFixed(2), 'ms, wall', Date.now() - t, 'ms') }
const admin = { cookie: 'session=admin-token' }
await get('/admin/dashboard', { ...admin, accept: 'text/html' })
await run('warm: dashboard, known session', 300, '/admin/dashboard', admin)
await run('dashboard, known session', 500, '/admin/dashboard', admin)
await run('login page under the limit', 250, '/login', {})
await get('/login', {})
await run('fill', 100, '/login', {})
await run('refused, page', 5000, '/login', { accept: 'text/html' })
await run('refused, false session', 5000, '/student/dashboard', { cookie: 'session=wrong' })
agent.destroy()
