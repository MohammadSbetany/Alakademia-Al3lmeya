// node mut-grades-run.mjs <mutations.txt> <results.jsonl> <labs e.g. 1,2,3> [id-regex]
import { readFileSync, writeFileSync, appendFileSync, existsSync, rmSync } from 'node:fs'
import { spawn } from 'node:child_process'
const S = '/private/tmp/claude-501/s/600476015816/scratchpad'
const [file, out, labs, only] = process.argv.slice(2)
const alias = {
  '@ops': 'grades/release grades/admin-grade grades/percentages grades/effects grades/exam-changes grades/review grades/review-changes grades/review-final grades/facts grades/views grades/activities'.split(' '),
  '@auto': 'grades/automatic-results grades/automatic-moves grades/review-changes academics/automatic academics/recitations academics/placement'.split(' '),
  '@acad': 'academics/add-students academics/single-subjects academics/placement academics/transfer academics/recitations academics/year-results academics/class-subjects'.split(' '),
  '@take': 'exam-taking/start exam-taking/save exam-taking/results exam-taking/own-exams exam-taking/secrecy exam-taking/hooks exam-taking/exam-page'.split(' '),
  '@exam': 'exams/release exams/makeups exams/requests exams/settings exams/corrections exams/questions exams/secrecy exams/lists exams/access'.split(' '),
  '@prac': 'practice/create practice/state practice/answer practice/secrecy practice/pages practice/route'.split(' '),
  '@ready': 'ready-results/names ready-results/queries ready-results/answers ready-results/state ready-results/permissions'.split(' '),
}
const muts = readFileSync(file, 'utf8').split(/^@@ /m).slice(1).map((b) => {
  const nl = b.indexOf('\n'), [id, path, tests] = b.slice(0, nl).split('|').map((x) => x.trim())
  const [old, neu] = b.slice(nl + 1).replace(/\n+$/, '').split(/\n=>\n?/)
  const t = tests.split(/\s+/)
  return { id, path, old, neu: neu ?? '', unit: t.filter((x) => x.startsWith('u:')).map((x) => 'tests/unit/' + x.slice(2)),
    int: t.filter((x) => !x.startsWith('u:')).flatMap((x) => alias[x] ?? [x]).map((x) => 'tests/integration/' + (x.endsWith('.tsx') ? x.replace('.tsx', '.test.tsx') : x + '.test.ts')) }
}).filter((m) => !only || new RegExp(only).test(m.id))
const done = new Set(existsSync(out) ? readFileSync(out, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l).id) : [])
const queue = muts.filter((m) => !done.has(m.id))
// check all first
let bad = 0
for (const m of muts) {
  const src = readFileSync(`${S}/wt/mut-grades/${m.path}`, 'utf8')
  const n = src.split(m.old).length - 1
  if (n !== 1) { console.log('BAD', m.id, 'matches', n); bad++ }
  for (const t of [...m.unit, ...m.int]) if (!existsSync(`${S}/wt/mut-grades/${t}`)) { console.log('NOFILE', m.id, t); bad++ }
}
if (bad || process.env.CHECK) { console.log(muts.length, 'mutations,', bad, 'bad'); process.exit(bad ? 1 : 0) }
const run = (lab, project, files) => new Promise((res) => {
  const cwd = `${S}/mut-grades-lab${lab}`, rep = `${S}/mut-grades-rep${lab}.json`
  rmSync(rep, { force: true })
  const p = spawn('npx', ['vitest', 'run', '--project', project, '--bail', '1', '--reporter=json', `--outputFile=${rep}`, ...files], { cwd,
    env: { ...process.env, TEST_DATABASE_URL: `postgresql://alakademia:alakademia_local@localhost:5432/alakademia_test_lane_mut_grades_${lab}` }, stdio: ['ignore', 'pipe', 'pipe'] })
  let text = ''; p.stdout.on('data', (d) => text += d); p.stderr.on('data', (d) => text += d)
  p.on('close', (code) => {
    let fails = []
    try {
      const r = JSON.parse(readFileSync(rep, 'utf8'))
      for (const f of r.testResults) {
        for (const a of f.assertionResults) if (a.status === 'failed') fails.push({ file: f.name.split('/tests/')[1], test: a.fullName, msg: (a.failureMessages[0] ?? '').slice(0, 300) })
        if (f.status === 'failed' && !f.assertionResults.some((a) => a.status === 'failed')) fails.push({ file: f.name.split('/tests/')[1], test: '(file)', msg: (f.message ?? '').slice(0, 300) })
      }
    } catch { }
    if (code !== 0 && fails.length === 0) fails.push({ file: '?', test: '(run)', msg: text.slice(-400) })
    res(fails)
  })
})
async function worker(lab) {
  for (let m; (m = queue.shift());) {
    const target = `${S}/mut-grades-lab${lab}/${m.path}`, clean = readFileSync(`${S}/wt/mut-grades/${m.path}`, 'utf8')
    const t0 = Date.now()
    writeFileSync(target, clean.replace(m.old, () => m.neu))
    let fails = []
    try {
      if (m.unit.length) fails = await run(lab, 'unit', m.unit)
      const first = [...new Set(m.int)]
      if (!fails.length && first.length) fails = await run(lab, 'integration', first.slice(0, 2))
      if (!fails.length && first.length > 2) fails = await run(lab, 'integration', first.slice(2))
    } finally { writeFileSync(target, clean) }
    fails.sort((a, b) => (a.test === '(file)') - (b.test === '(file)')); const f = fails[0], odd = f && /timed out|timeout|ECONN|too many|Transform failed|SyntaxError|syntax error|not defined|42601|42P18|42703/i.test(f.msg)
    appendFileSync(out, JSON.stringify({ id: m.id, caught: !!f, odd: !!odd, s: Math.round((Date.now() - t0) / 1000), ...f }) + '\n')
    console.log(f ? (odd ? 'ODD   ' : 'caught') : 'MISSED', m.id, f ? `${f.file} :: ${f.test}`.slice(0, 160) : '')
  }
}
await Promise.all(labs.split(',').map(worker))
