import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { GET } from '@/app/api/ready-results/[examId]/answers/route'
import { getAnswers } from '@/lib/ready-results/view'
import { answersPdf } from '@/lib/ready-results/answers-pdf'
import { answersData } from '@/lib/ready-results/answers'
import { geo } from './geo.mjs'
import { db, gradeSchool, NOW, sit } from '../grades/school'

const who = vi.hoisted(() => ({ id: '', role: 'ADMIN' }))
vi.mock('@/lib/auth/session', () => ({ readSessionCookie: async () => 'x', validateSession: async () => who }))
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`) } }))
const note = (text: string) => appendFileSync('measured.txt', text + '\n')
const dir = mkdtempSync(join(tmpdir(), 'ready-pdf-'))
/** The text and the number of pages, read by another program (pdf.js) */
const read = (bytes: Uint8Array) => {
  const file = join(dir, `${randomUUID()}.pdf`); writeFileSync(file, bytes)
  return JSON.parse(execFileSync('node', ['tests/ready/read-pdf.mjs', file], { encoding: 'utf8', maxBuffer: 1e9 })) as { pages: string[]; info: Record<string, unknown>; fonts: number; size: number[] }
}
const words = { academy: 'الأكاديمية', correct: 'الإجابة الصحيحة:', page: 'صفحة {number} من {count}', letters: ['أ', 'ب', 'ج', 'د'] }
const make = (questions: { text: string; options: string[]; correct: number }[]) => answersPdf(answersData({ title: 'إجابات امتحان نصفي', facts: [['المادة', 'الفقه']], note: null, day: '2027-05-20', questions }, words))
const bytesOf = (r: Awaited<ReturnType<typeof make>>) => { if (!('bytes' in r)) throw new Error(JSON.stringify(r)); return r.bytes }

it('makes the file of a real exam: only the questions that are in, with the right answers, and nothing about people', async () => {
  const s = await gradeSchool(2), o = s.offerings[0], exam = s.exams[o].midterm
  await sit(s.students[0], exam, 2)
  const qs = await db.examQuestion.findMany({ where: { examId: exam }, orderBy: { position: 'asc' } })
  const texts = ['QONE', 'QTWO']
  for (const [i, q] of qs.entries()) {
    // The versions cannot be changed, so each question gets a second one, and the exam uses it
    await db.$transaction([
      db.questionVersion.create({ data: { questionId: q.questionId, number: 2, text: texts[i], options: ['Aa', 'Bb', 'Cc', 'Dd'], optionKeys: [3, 1, 4, 2], exactKey: `x${q.id}`, similarKey: 'x', savedById: s.admin, createdAt: NOW } }),
      db.answerKey.create({ data: { questionId: q.questionId, number: 2, correctKey: i === 0 ? 4 : 3, difficulty: 'HARD' } }),
      db.examQuestion.update({ where: { id: q.id }, data: { version: 2 } })])
  }
  const a = await getAnswers(exam, NOW); if (typeof a === 'string') throw new Error(a)
  expect(a.data.questions.map((q) => [q.number, q.text.lines[0], q.answer.letter, q.answer.text.lines[0]])).toEqual([[1, 'QONE', 'ج', 'Cc'], [2, 'QTWO', 'أ', 'Aa']])
  await db.examQuestion.update({ where: { id: qs[0].id }, data: { state: 'REMOVED' } })

  who.role = 'ADMIN'
  const call = (id: string) => GET(new Request('http://x/'), { params: Promise.resolve({ examId: id }) })
  await db.exam.update({ where: { id: exam }, data: { releasedAt: new Date('2027-05-11T10:00:00Z'), endsAt: new Date('2026-12-01T10:00:00Z'), startsAt: new Date('2026-12-01T08:00:00Z') } })
  const res = await call(exam); expect(res.status).toBe(200)
  expect(res.headers.get('cache-control')).toBe('private, no-store'); expect(res.headers.get('content-type')).toBe('application/pdf')
  expect(decodeURIComponent(res.headers.get('content-disposition')!)).toContain('امتحان نصفي - 2026-2027.pdf')
  const pdf = read(new Uint8Array(await res.arrayBuffer())), all = pdf.pages.join(' ')
  expect(all).toContain('QTWO'); expect(all).not.toContain('QONE'); expect(pdf.size).toEqual([595, 842])
  const saved = JSON.stringify(pdf.info) + all
  for (const u of await db.user.findMany()) expect(saved).not.toContain(u.fullName)
  expect(saved).not.toMatch(/HARD|Author/)
  // Refusals: no name, no file
  const refused = async (id: string, status: number) => { const r = await call(id), t = await r.text(); expect(r.status).toBe(status); expect(t).not.toContain('فقه'); return t }
  await db.exam.update({ where: { id: exam }, data: { cancelledAt: NOW } })
  expect(await refused(exam, 409)).toBe('نتائج هذا الامتحان غير جاهزة')
  expect(await refused(randomUUID(), 404)).toBe('الصفحة غير موجودة'); expect(await refused('x', 404)).toBe('الصفحة غير موجودة')
  for (const role of ['TEACHER', 'STUDENT']) { who.role = role; for (const id of [exam, randomUUID(), 'x']) await expect(call(id)).rejects.toThrow('redirect /403') }
})
it('says which question has an unknown sign, and never leaves an empty box', async () => {
  const q = (text: string) => ({ text, options: ['أ', 'ب', 'ج', 'د'], correct: 0 })
  expect(await make([q('سؤال'), q('سؤال 😀'), q('سؤال 中')])).toEqual({ unknownSignIn: 2 })
  expect(await make([q('سؤال'), { ...q('سؤال'), options: ['أ', 'ب 中', 'ج', 'د'] }])).toEqual({ unknownSignIn: 2 })
})
it('leaves such a sign out of the name of a class, and never blames a question for it', async () => {
  const r = await answersPdf(answersData({ title: 'إجابات', facts: [['الصفوف', 'الأولى ⭐ - رجال']], note: null, day: '2027-05-20', questions: [{ text: 'سؤال', options: ['أ', 'ب', 'ج', 'د'], correct: 0 }] }, words))
  expect(read(bytesOf(r)).pages.join('')).toContain('رجال')
})
it('has no text outside of a page: long words, every kind of line end, many short lines', async () => {
  const lines = (n: number, end: string) => Array.from({ length: n }, (_, i) => `L${i}`).join(end)
  const cases = [['أ'.repeat(1998) + ' Z', 'ب'.repeat(498) + ' Y'], ['A'.repeat(1998) + ' Z', 'a/b'.repeat(166) + ' Y'], ...['\n', '\r', '\u2028', '\u000B'].map((end) => [lines(100, end) + ' Z', 'Y'])]
  for (const [text, option] of cases) {
    const file = join(dir, `${randomUUID()}.pdf`), bytes = bytesOf(await make([{ text, options: [option, 'ب', 'ج', 'د'], correct: 0 }]))
    writeFileSync(file, bytes)
    expect([text.slice(0, 5), await geo(file)]).toEqual([text.slice(0, 5), expect.objectContaining({ outside: 0 })])
    const all = read(bytes).pages.join(' '); expect(all).toContain('Z'); expect(all.split('Y').length).toBe(3)
  }
})
it('stops nothing else: many files one after another keep no memory', async () => {
  const w = 'وقال أهل العلم في هذه المسألة إن الراجح ما دل عليه الدليل الصحيح '
  const before = process.memoryUsage().rss
  for (let k = 0; k < 6; k++) bytesOf(await make(Array.from({ length: 200 }, (_, i) => ({ text: `${k} ${i} ${w}${w}${w}`, options: [0, 1, 2, 3].map((o) => `${k} ${i} ${o} ${w}`), correct: 0 }))))
  expect((process.memoryUsage().rss - before) / 1e6).toBeLessThan(250) // In a thread of the site it was about 95 MB for each file
})
it('takes texts as texts, never as commands', async () => {
  const pdf = read(bytesOf(await make([{ text: '#read("/etc/passwd") $x^2$ *b* <b>', options: ['#let x = 1', '= T', '@a', '//c'], correct: 1 }])))
  expect(pdf.pages.join('').replaceAll(' ', '')).toContain('#read("/etc/passwd")$x^2$*b*<b>')
})
it('has 200 questions in time, and the longest texts complete', async () => {
  const w = 'وقال أهل العلم في هذه المسألة إن الراجح ما دل عليه الدليل الصحيح '
  const fill = (n: number, mark: string) => (w.repeat(Math.ceil(n / w.length)).slice(0, n - mark.length - 1) + ' ' + mark)
  for (const [name, text, option] of [['typical', 200, 60], ['longest', 2000, 500]] as const) {
    const questions = Array.from({ length: 200 }, (_, i) => ({ text: fill(text, `END${i}Q`), options: [0, 1, 2, 3].map((k) => fill(option, `END${i}O${k}`)), correct: i % 4 }))
    const t = performance.now(), bytes = bytesOf(await make(questions)), ms = performance.now() - t
    const pdf = read(bytes), all = pdf.pages.join(' ').replaceAll(' ', '')
    note(`200 ${name} questions: ${Math.round(ms)} ms, ${pdf.pages.length} pages, ${(bytes.length / 1e6).toFixed(2)} MB`)
    expect(ms).toBeLessThan(15_000)
    for (let i = 0; i < 200; i++) { expect(all).toContain(`END${i}Q`); for (let k = 0; k < 4; k++) expect(all.split(`END${i}O${k}`).length - 1).toBe(k === i % 4 ? 2 : 1) }
    if (name === 'typical') for (let i = 0; i < 200; i++) { // 4.8: on one page
      const on = (m: string) => pdf.pages.findIndex((p) => p.replaceAll(' ', '').includes(m)); expect(on(`END${i}Q`)).toBe(on(`END${i}O3`))
    }
  }
})
