import http from 'node:http'
const rate = Number(process.argv[2]), seconds = Number(process.argv[3]), agent = new http.Agent({ keepAlive: true, maxSockets: 100 }), st = {}
const one = (i) => http.get({ port: 3138, path: i % 2 ? '/login' : '/student/dashboard', agent, headers: { 'x-real-ip': '198.51.100.7', cookie: i % 2 ? '' : `session=wrong${i}` } }, (r) => { r.resume(); st[r.statusCode] = (st[r.statusCode] ?? 0) + 1 }).on('error', (e) => { st[e.code] = (st[e.code] ?? 0) + 1 })
let sent = 0; const t0 = Date.now()
const timer = setInterval(() => { const due = Math.min(rate * seconds, (Date.now() - t0) / 1000 * rate); while (sent < due) one(sent++); if (sent >= rate * seconds) { clearInterval(timer); setTimeout(() => { console.log('flood', sent, st); process.exit() }, 4000) } }, 20)
