// Opens every page of the three roles: node pages.ts [filter]. For each: the work of its queries, the time and the size
import { appendFileSync, readFileSync, truncateSync, writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import pg from 'pg'
import { db } from '@/lib/db'
const who = JSON.parse(readFileSync(new URL('./who.json', import.meta.url), 'utf8'))
const base = `http://127.0.0.1:${process.env.PORT ?? 3225}`
const one = async (q: any) => (await db.$queryRawUnsafe<any[]>(q))[0]?.id as string
const S = who.student.id, T = who.teacher.id
const year = await one(`select id from academic_years order by start_date desc limit 1`)
const off = await one(`select o.id from offerings o join subjects s on s.id=o.subject_id where o.academic_year_id='${year}' and o.semester='FIRST' and (select count(*) from class_subjects c where c.offering_id=o.id)=2 order by (select count(*) from enrollments e where e.offering_id=o.id) desc, o.id limit 1`)
const oldOff = await one(`select o.id from offerings o join academic_years y on y.id=o.academic_year_id where y.start_date='2023-09-01' and (select count(*) from class_subjects c where c.offering_id=o.id)=2 order by o.id limit 1`)
const cls = await one(`select c.id from classes c where academic_year_id='${year}' and study_year=1 order by name limit 1`)
const oldCls = await one(`select c.id from classes c join academic_years y on y.id=c.academic_year_id where y.start_date='2025-09-01' and study_year=2 order by name limit 1`)
const mid = await one(`select id from exams where offering_id='${off}' and type='MIDTERM'`)
const fin = await one(`select id from exams where ends_at > now() and starts_at < now() limit 1`)
const draft = await one(`select e.id from exams e join offerings o on o.id=e.offering_id where e.published_at is null and o.academic_year_id='${year}' order by e.id limit 1`)
const tryer = await one(`select student_id as id from exam_attempts where exam_id='${mid}' limit 1`)
const enr = await one(`select id from enrollments where student_id='${S}' order by started_on limit 1`)
const mem = await one(`select class_id as id from class_memberships where student_id='${S}' order by opened_at limit 1`)
const lec = await one(`select id from lectures where offering_id='${off}' and day<'2026-12-28' order by day limit 1`)
const sub = await one(`select subject_id as id from offerings where id='${off}'`)
const q = await one(`select question_id as id from exam_questions q join questions x on x.id=q.question_id where x.subject_id='${sub}' group by 1 order by count(*) desc limit 1`)
const file = await one(`select id from book_files limit 1`)
const ed = await one(`select b.id from book_editions b where subject_id='${sub}' and start_year_id is null`)
const midOld = await one(`select id from exams where offering_id='${oldOff}' and type='MIDTERM'`)
const nowStudent = await one(`select student_id as id from enrollments where offering_id='${off}' and ended_on is null limit 1`)
const tOff = await one(`select o.id from teacher_assignments t join offerings o on o.id=t.offering_id where teacher_id='${T}' and ended_on is null and o.academic_year_id='${year}' and o.semester='FIRST' order by (select count(*) from enrollments e where e.offering_id=o.id) desc, o.id limit 1`)
const tExam = await one(`select id from exams where offering_id='${tOff}' and type='MIDTERM'`)
const tDraft = await one(`select e.id from exams e join teacher_assignments t on t.offering_id=e.offering_id where t.teacher_id='${T}' and ended_on is null and e.published_at is null limit 1`)
const tSub = await one(`select subject_id as id from offerings where id='${tOff}'`)
const tStud = await one(`select e.student_id as id from enrollments e where e.offering_id='${tOff}' and ended_on is null order by id limit 1`)
const tLec = await one(`select id from lectures where offering_id='${tOff}' and day<'2026-12-28' order by day desc limit 1`)
const sExam = await one(`select a.exam_id as id from exam_attempts a where a.student_id='${S}' order by started_at limit 1`)
const prac = await one(`select id from practice_exams where student_id='${S}' and submitted_at is not null order by created_at desc limit 1`)
const semOf = (p: string) => p
const lists: Record<string, string[]> = {
  admin: ['/admin/dashboard', '/admin/academic-years', `/admin/academic-years/${year}`, '/admin/accounts', '/admin/accounts?page=60', '/admin/accounts/create', `/admin/accounts/${S}/edit`,
    '/admin/books', `/admin/books/${sub}`, `/admin/books/files/${file}`, '/admin/classes', `/admin/classes/${cls}`, `/admin/classes/${oldCls}`, `/admin/classes/${cls}/edit`, `/admin/classes/${cls}/results`, `/admin/classes/${oldCls}/results`,
    `/admin/classes/${cls}/students/add`, `/admin/classes/${cls}/subjects/add`, '/admin/classes/create', '/admin/exams', '/admin/exams?followUp=yes', `/admin/exams/${mid}`, `/admin/exams/${midOld}`, `/admin/exams/${mid}/preview`, `/admin/exams/${fin}`, `/admin/exams/${fin}/intro-answers`, `/admin/exams/${draft}`, `/admin/exams/${draft}/questions/add`,
    `/admin/exams/${mid}/students/${tryer}`, '/admin/grades/decisions', `/admin/grades/enrollments/${enr}`, '/admin/grades/release', '/admin/grades/results', '/admin/lectures', '/admin/lectures?page=50', `/admin/lectures/${lec}`, `/admin/lectures/${lec}/edit`, '/admin/lectures/missing',
    '/admin/makeup-requests', `/admin/offerings/${off}`, `/admin/offerings/${off}/activities`, `/admin/offerings/${off}/lectures/add`, `/admin/offerings/${off}/lectures/weekly`, `/admin/offerings/${off}/percentages`,
    '/admin/question-bank', `/admin/question-bank/${sub}`, `/admin/question-bank/${sub}/import`, `/admin/question-bank/${sub}/imports`, `/admin/question-bank/${sub}/questions/${q}`, '/admin/question-reports', '/admin/ready-results', `/admin/ready-results/${midOld}`, '/admin/recitations', `/admin/recitations?class=${cls}&semester=FIRST`, '/admin/lectures?state=RECORDED', '/admin/lectures?state=NOT_RECORDED', `/admin/lectures?class=${oldCls}&state=RECORDED`, '/admin/question-reports?state=closed', `/admin/exams?year=${await one("select id from academic_years order by start_date limit 1")}`, '/admin/makeup-requests?page=20', `/admin/grades/release?year=${await one("select id from academic_years order by start_date desc offset 1 limit 1")}`, '/admin/site-status',
    `/admin/students/${S}`, `/admin/students/${S}/attendance`, `/admin/students/${S}/place`, `/admin/students/${S}/subjects/add`, `/admin/students/${nowStudent}/transfer`, '/admin/subjects', '/admin/waiting'],
  teacher: ['/teacher/dashboard', '/teacher/exams', `/teacher/exams/${tExam}`, `/teacher/exams/${tExam}/preview`, `/teacher/exams/${tDraft}/questions/add`, `/teacher/exams/${tExam}/students/${tStud}`, '/teacher/lectures', '/teacher/lectures?past=5', '/teacher/offerings?page=2', `/teacher/lectures/${tLec}`, '/teacher/offerings', `/teacher/offerings/${tOff}`, `/teacher/offerings/${tOff}/activities`,
    `/teacher/offerings/${tOff}/recitations`, `/teacher/offerings/${tOff}/students/${tStud}/attendance`, `/teacher/offerings/${tOff}/students/${tStud}/recitation`, '/teacher/question-bank', `/teacher/question-bank/${tSub}`, `/teacher/question-bank/${tSub}/questions/${q}`, '/books'],
  student: ['/student/dashboard', '/student/attendance', '/student/classes', `/student/classes/${mem}`, '/student/exams', '/student/grades', '/student/lectures', '/student/practice', `/student/practice/${prac}/result`, '/student/subjects', `/exams/${sExam}`, '/books', `/books/${ed}`],
}
writeFileSync(new URL('./urls.json', import.meta.url), JSON.stringify(lists))
const only = process.argv[2]
const outFile = new URL(`./pages-${process.env.NAME ?? 'x'}.ndjson`, import.meta.url)
const log = new URL('./queries.ndjson', import.meta.url)
const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
await client.connect()
await client.query("SET statement_timeout = '120s'")
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** The work of one query: rows read from tables and indexes, blocks, blocks on disk, big tables read from start to end */
async function work({ text, values }: { text: string; values: unknown[] }) {
  if (!/^\s*(SELECT|WITH)\b/i.test(text) || /FOR (NO KEY )?UPDATE|FOR SHARE|\bINSERT INTO|pg_advisory/i.test(text)) return null
  await client.query('BEGIN READ ONLY')
  try {
    const { rows: [row] } = await client.query({ text: `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${text}`, values })
    const [plan] = row['QUERY PLAN']
    let read = 0
    const seq: string[] = []
    const visit = (node: any) => {
      if (node['Relation Name']) {
        const n = ((node['Actual Rows'] ?? 0) + (node['Rows Removed by Filter'] ?? 0) + (node['Rows Removed by Index Recheck'] ?? 0)) * (node['Actual Loops'] ?? 1)
        read += n
        if (node['Node Type'].includes('Seq Scan') && n >= 3000) seq.push(`${node['Relation Name']}:${Math.round(n)}`)
      }
      for (const child of node.Plans ?? []) visit(child)
    }
    visit(plan.Plan)
    const p = plan.Plan
    return { ms: Math.round(plan['Execution Time'] + plan['Planning Time']), read: Math.round(read), returned: p['Actual Rows'] as number,
      blocks: p['Shared Hit Blocks'] + p['Shared Read Blocks'], temp: p['Temp Written Blocks'], seq, text: text.replace(/\s+/g, ' ').trim().slice(0, 110) }
  } catch (error) {
    return { ms: 0, read: 0, returned: 0, blocks: 0, temp: 0, seq: [`ERROR ${(error as Error).message}`], text: text.slice(0, 110) }
  } finally {
    await client.query('ROLLBACK')
  }
}

for (const [role, paths] of Object.entries(lists)) for (const path of paths) {
  if (only && !`${role} ${path}`.includes(only)) continue
  let text = '', status = 0, ms = Infinity
  for (let i = 0; i < 2; i++) {
    await wait(150)
    truncateSync(log)
    const t = performance.now()
    const r = await fetch(base + path, { headers: { cookie: `session=${who[role]!.token}`, 'x-real-ip': '10.9.9.9' }, redirect: 'manual' })
    text = await r.text(); status = r.status
    ms = Math.min(ms, performance.now() - t)
  }
  await wait(150)
  const lines = readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter(({ text }) => /^\s*(SELECT|WITH)\b/i.test(text))
  const works = []
  for (const line of lines) { const w = await work(line); if (w) works.push(w) }
  const sum = (key: 'ms' | 'read' | 'returned' | 'blocks' | 'temp') => works.reduce((n, w) => n + w[key], 0)
  const count = (re: RegExp) => (text.match(re) ?? []).length
  const selects = [...text.matchAll(/<select[\s\S]*?<\/select>/g)].map((m) => (m[0].match(/<option/g) ?? []).length)
  const row = {
    role, path: path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, (m) => m.slice(0, 4)), status, ms: Math.round(ms), load: Math.round(loadavg()[0]!),
    queries: lines.length, sqlMs: sum('ms'), read: sum('read'), returned: sum('returned'), blocks: sum('blocks'), temp: sum('temp'),
    kB: Math.round(Buffer.byteLength(text) / 1000), li: count(/<li\b/g), tr: count(/<tr\b/g), selects: selects.join(','),
    failed: text.includes('data-dgst') || text.includes('$RX('), seq: [...new Set(works.flatMap((w) => w.seq))],
    worst: works.sort((a, b) => b.blocks - a.blocks).slice(0, 3),
  }
  appendFileSync(outFile, JSON.stringify(row) + '\n')
}
await client.end()
await db.$disconnect()
