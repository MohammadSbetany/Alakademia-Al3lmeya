// One logged-in student sends 1,500 requests at once. How long does another student wait?
import http from 'node:http'
import { readFileSync } from 'node:fs'
const w = JSON.parse(readFileSync('world.json')), agent = new http.Agent({ keepAlive: true, maxSockets: 1500 }), calm = new http.Agent({ keepAlive: true })
const get = (path, p, a) => new Promise((res) => { const t = performance.now(); http.get({ port: 3138, path, agent: a, headers: { 'x-real-ip': '198.51.100.7', cookie: p.cookie } }, (r) => { r.resume(); r.on('end', () => res([r.statusCode, performance.now() - t])) }).on('error', (e) => res([e.code, performance.now() - t])) })
for (let i = 0; i < 30; i++) await get('/student/dashboard', w.people[1], calm)
for (const path of ['/student/dashboard', `/exams/${w.midterm}`]) {
  await new Promise((r) => setTimeout(r, 11000 - Date.now() % 10000))
  let busy = true; const st = {}, waits = []
  const flood = Promise.all(Array.from({ length: 1500 }, async () => { const [s] = await get(path, w.people[0], agent); st[s] = (st[s] ?? 0) + 1 })).then(() => { busy = false })
  await new Promise((r) => setTimeout(r, 30))
  while (busy || waits.length < 10) { const [s, ms] = await get('/student/dashboard', w.people[1], calm); waits.push(ms); if (s !== 200) st['other ' + s] = (st['other ' + s] ?? 0) + 1; await new Promise((r) => setTimeout(r, 50)) }
  await flood; waits.sort((a, b) => a - b)
  console.log(path.slice(0, 20), JSON.stringify(st), 'other student: median', waits[waits.length >> 1].toFixed(0), 'max', waits.at(-1).toFixed(0), 'ms')
}
process.exit()
