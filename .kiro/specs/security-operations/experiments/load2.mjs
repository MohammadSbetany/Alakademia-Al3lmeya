// 500 students behind one address log in and start the exam together. FLOOD=1: someone on the same address sends as much as possible
import { readFileSync } from 'node:fs'
const w = JSON.parse(readFileSync(new URL('./world.json', import.meta.url))), BASE = 'http://localhost:3138'
const N = Number(process.env.N ?? 500), IP = { 'x-real-ip': '198.51.100.7' }
const SAVES = Number(process.env.SAVES ?? 10)
const stat = {}, times = {}
async function ask(name, path, init = {}, person) {
  const a = performance.now()
  const r = await fetch(BASE + path, { redirect: 'manual', ...init, headers: { ...IP, origin: BASE, cookie: person?.cookie ?? '', ...init.headers } }).catch((e) => ({ status: `ERR ${e.cause?.code}`, text: async () => '', headers: new Headers() }))
  const text = await r.text()
  ;(times[name] ??= []).push(performance.now() - a)
  let extra = ''
  try { const j = JSON.parse(text); extra = j.success ? ' ok' : ` ${j.error}` } catch {}
  const key = `${name} ${r.status}${extra}`; stat[key] = (stat[key] ?? 0) + 1
  return { r, text }
}
const decode = (s) => s.replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&#x27;', "'")
async function login(p) {
  const { text } = await ask('1 login page', '/login', { headers: { accept: 'text/html', 'sec-fetch-mode': 'navigate' } })
  const form = new FormData()
  for (const m of text.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) form.set(decode(/name="([^"]*)"/.exec(m[0])[1]), decode(/value="([^"]*)"/.exec(m[0])?.[1] ?? ''))
  form.set('phoneNumber', p.phone); form.set('idNumber', p.idNumber)
  const { r } = await ask('2 login', '/login', { method: 'POST', body: form, headers: { accept: 'text/html' } })
  p.cookie = (r.headers.get('set-cookie') ?? '').split(';')[0]
}
const post = (name, method, path, body, p) => ask(name, path, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }, p)
let flooding = !!process.env.FLOOD
async function flood(i) { while (flooding) await ask('flood', i % 2 ? '/login' : '/student/dashboard', { headers: i % 2 ? {} : { cookie: `session=wrong${Math.random()}` } }) }
const floods = flooding ? Array.from({ length: 30 }, (_, i) => flood(i)) : []
if (flooding) await new Promise((r) => setTimeout(r, 2000))
const start = performance.now()
await Promise.all(w.people.slice(0, N).map(async (p, i) => {
  await new Promise((r) => setTimeout(r, (i / N) * Number(process.env.SPREAD ?? 20000)))
  if (!process.env.LOGGED_IN) await login(p)
  await ask('3 dashboard', '/student/dashboard', {}, p)
  await ask('4 exam page', `/exams/${w.midterm}`, {}, p)
  const a = await post('5 start', 'POST', `/api/exams/${w.midterm}/attempt`, { intro: [] }, p)
  const id = JSON.parse(a.text || '{}').data?.attemptId
  if (!id) return
  const o = JSON.parse((await post('6 open', 'POST', `/api/attempts/${id}/page`, {}, p)).text || '{}').data
  if (!o) return
  for (let n = 0; n < SAVES; n++) {
    await new Promise((r) => setTimeout(r, Number(process.env.PAUSE ?? 1000) * (0.5 + Math.random())))
    const q = o.questions[n]
    await post('7 save', 'PUT', `/api/attempts/${id}/answers`, { page: o.page, tag: o.tag, submit: n === SAVES - 1, choices: [[q.id, q.options[0].key, o.page, n + 1]] }, p)
  }
}))
flooding = false; await Promise.all(floods)
console.log(`all done after ${((performance.now() - start) / 1000).toFixed(1)} s`)
for (const [k, v] of Object.entries(stat).sort()) console.log(k.padEnd(40), v)
for (const [k, t] of Object.entries(times)) { t.sort((a, b) => a - b); console.log(k.padEnd(14), 'median', t[t.length >> 1].toFixed(0), '95%', t[Math.floor(t.length * .95)].toFixed(0), 'max', t.at(-1).toFixed(0)) }
