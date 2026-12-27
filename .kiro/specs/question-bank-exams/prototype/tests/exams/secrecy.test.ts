import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { hebronDay } from '@/lib/academics/calendar'
import { studentQuestions } from '@/lib/db/queries/exam-view'
import { examReleases } from '@/lib/db/queries/exam-release'
import { stillAllowed } from '@/lib/db/queries/practice-questions'
import { bankPage } from '@/lib/db/queries/question-bank'
import { requestMakeup } from '@/lib/exams/makeups'
import { correctQuestion } from '@/lib/exams/operations'
import { as, attemptsTable, content, published, school, startExam, T } from './world'

const DURING = T('11-10T10:00')
beforeAll(attemptsTable)

/** Gives every question another correct answer and difficulty, and nothing else */
const otherAnswers = () => db.$transaction([
  db.$executeRaw`ALTER TABLE answer_keys DISABLE TRIGGER refuse_update`,
  db.$executeRaw`UPDATE answer_keys SET correct_key = correct_key % 4 + 1, difficulty = CASE difficulty WHEN 'EASY' THEN 'MEDIUM'::"Difficulty" WHEN 'MEDIUM' THEN 'HARD' ELSE 'EASY' END`,
  db.$executeRaw`ALTER TABLE answer_keys ENABLE TRIGGER refuse_update`,
])
/** True: this response is the same whatever the correct answers are */
async function saysNothing(response: () => Promise<unknown>): Promise<boolean> {
  const all: string[] = []
  for (let i = 0; i < 4; i++) { all.push(JSON.stringify(await response())); await otherAnswers() }
  return new Set(all).size === 1
}

describe('a response to a student does not change when the correct answers change', () => {
  it('real responses, and mistakes that the test must find', async () => {
    const s = await school(1), ids = await published(s, 6), student = as(s.students[0], 'STUDENT', DURING)
    const [row] = await db.examQuestion.findMany({ where: { examId: s.midterm } })
    const real: Record<string, () => Promise<unknown>> = {
      preview: () => studentQuestions(db, s.midterm),
      release: async () => [...await examReleases(db, [s.midterm], DURING)],
      practice: async () => [...await stillAllowed(db, s.subjectId, s.students[0], ids, DURING, hebronDay(DURING))].sort(),
      'an action that is not allowed': () => correctQuestion(student, { examId: s.midterm, examQuestionId: row.id, seenVersion: 1, content: content('نص ثابت'), alsoInBank: false, addAnyway: false, confirmed: [] }),
      request: () => requestMakeup(student, { examId: s.midterm, reason: '' }),
    }
    for (const [name, response] of Object.entries(real)) expect([name, await saysNothing(response)]).toEqual([name, true])
    const key = async (id: string) => (await db.answerKey.findFirstOrThrow({ where: { questionId: id } }))
    const mistakes: Record<string, () => Promise<unknown>> = {
      'the page of teachers': () => bankPage(db, s.subjectId, {}, { id: s.teacher, role: 'TEACHER' }, 1, DURING),
      'another name for the field': async () => ({ q: ids[0], z: ((await key(ids[0])).correctKey * 7) % 5 }),
      'only the order': async () => { const k = (await key(ids[0])).correctKey; return (await studentQuestions(db, s.midterm))[0].options.sort((a) => (a.key === k ? -1 : 1)) },
      'only an address': async () => ({ href: `/exams/1?d=${(await key(ids[1])).difficulty}` }),
      'only whether an answer is right': async () => ({ ok: (await key(ids[2])).correctKey === 2 }),
    }
    for (const [name, response] of Object.entries(mistakes)) expect([name, await saysNothing(response)]).toEqual([name, false])
  })
})

describe('files', () => {
  const src = resolve('src')
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !f.startsWith('generated')).map((f) => join(src, f))
  const target = (from: string, name: string) => {
    const base = name.startsWith('@/') ? join(src, name.slice(2)) : name.startsWith('.') ? resolve(dirname(from), name) : null
    return base && [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')].find((f) => existsSync(f))
  }
  /** Imports of values. A type cannot carry an answer */
  const imports = (file: string) => [...readFileSync(file, 'utf8').matchAll(/(?:^|\n)(?:import|export)\s+(?!type\b)(?:[^'"\n;]|\n)*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]/g)]
    .map((m) => target(file, m[1] ?? m[2])).filter((f): f is string => !!f)
  const readsAnswers = files.filter((f) => /answerKey|answer_keys/.test(readFileSync(f, 'utf8')))
  const reach = (start: string) => { const seen = new Set([start]), todo = [start]; while (todo.length) for (const f of imports(todo.pop()!)) if (!seen.has(f)) { seen.add(f); todo.push(f) } return seen }

  it('only these files read the correct answers', () => {
    expect(readsAnswers.map((f) => f.slice(src.length + 1)).sort()).toEqual([
      'lib/db/queries/question-bank.ts', 'lib/question-bank/operations.ts', 'lib/question-import/operations.ts',
    ])
  })
  it('the queries for students never reach one of them', () => {
    for (const f of ['exam-view', 'exam-release', 'practice-questions']) {
      const reached = [...reach(join(src, `lib/db/queries/${f}.ts`))].filter((x) => readsAnswers.includes(x))
      expect(reached).toEqual([])
    }
    expect([...reach(join(src, 'lib/exams/operations.ts'))]).toContain(join(src, 'lib/question-bank/operations.ts')) // The search works
  })
})
