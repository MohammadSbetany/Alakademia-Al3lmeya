// 2.11 and 5.7 through HTTP: 500 starts at once, then 500 students who save every 10 seconds, twice.
// The times are measured in this process, so they include the way through HTTP
import { readFileSync, appendFileSync } from 'node:fs'
const w = JSON.parse(readFileSync('live/world.json', 'utf8')), URL_ = 'http://localhost:3207'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const say = (x) => { appendFileSync('measurements.txt', x + '\n'); console.log(x) }
const failed = {}
async function send(s, method, path, body, times) {
  const a = performance.now()
  const r = await fetch(URL_ + path, { method, headers: { 'content-type': 'application/json', origin: URL_, cookie: s.cookie }, body: JSON.stringify(body), redirect: 'manual' }).then((x) => x.json()).catch((e) => ({ success: false, error: String(e.cause ?? e) }))
  times.push(performance.now() - a)
  if (!r.success) failed[r.error] = (failed[r.error] ?? 0) + 1
  return r.data
}
const report = (name, t) => { t.sort((a, b) => a - b); say(`${name}: ${t.length} requests, median ${t[t.length >> 1].toFixed(0)} ms, 95% ${t[Math.floor(t.length * 0.95)].toFixed(0)} ms, slowest ${t.at(-1).toFixed(0)} ms`) }
await send(w.students[0], 'POST', `/api/attempts/${w.students[0].id}/page`, {}, []); delete failed['auth.forbidden'] // Warm
say(`\n--- HTTP, production build, ${w.students.length} students`)
const starts = [], opens = [], saves = []
const a = performance.now()
await Promise.all(w.students.map(async (s) => { s.attempt = (await send(s, 'POST', `/api/exams/${w.midterm}/attempt`, { intro: [] }, starts))?.attemptId }))
say(`all starts after ${(performance.now() - a).toFixed(0)} ms`)
report('starts', starts)
await Promise.all(w.students.map(async (s) => { if (s.attempt) s.open = await send(s, 'POST', `/api/attempts/${s.attempt}/page`, {}, opens) }))
report('opening the page with 50 questions', opens)
let confirmed = 0
await Promise.all(w.students.map(async (s, n) => {
  if (!s.open) return
  let place = 0
  for (let round = 0; round < 2; round++) {
    await wait(round === 0 ? n * 20 : 10_000)
    const q = s.open.questions[round]
    const r = await send(s, 'PUT', `/api/attempts/${s.attempt}/answers`, { page: s.open.page, tag: s.open.tag, submit: false, choices: [[q.id, q.options[0].key, s.open.page, ++place]] }, saves)
    if (r?.state === 'RUNNING') confirmed++
  }
}))
report('saves', saves)
const submits = []
await Promise.all(w.students.map((s) => s.open && send(s, 'PUT', `/api/attempts/${s.attempt}/answers`, { page: s.open.page, tag: s.open.tag, submit: true, choices: [] }, submits)))
report('all submissions at once', submits)
say(`confirmed saves ${confirmed}, failed ${JSON.stringify(failed)}`)
