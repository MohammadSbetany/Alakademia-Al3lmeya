// What a visitor sees while PostgreSQL is stopped and after it is back
import { execFileSync } from 'node:child_process'
const ctl = (...a) => execFileSync('pg_ctl', ['-D', 'pg/data', ...a], { stdio: 'ignore', env: { ...process.env, LC_ALL: 'C' } })
const ask = async (n) => { const t = Date.now(); const r = await fetch('http://localhost:3138/student/dashboard', { redirect: 'manual', headers: { cookie: 'session=admin-token', 'x-real-ip': '198.51.100.3' } }).catch((e) => ({ status: e.message })); console.log(n, r.status, Date.now() - t, 'ms') }
await ask('running'); ctl('-m', 'fast', 'stop'); await ask('stopped'); await ask('stopped'); await fetch('http://localhost:3138/login').then((r) => console.log('login page, stopped', r.status))
ctl('-o', '-p 55433 -c listen_addresses=127.0.0.1', '-l', 'pg/log.txt', '-w', 'start'); await ask('back'); await ask('back')
