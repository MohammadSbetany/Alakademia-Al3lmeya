import { clearCookies, redirectOf, setCookieHeader } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { searchQuestionsAction } from '@/app/actions/question-bank'
import { db } from '@/lib/db'
import {
  bankPage, bankRows, findBankQuestion, findBanks, findVersions, randomQuestions, type BankRow, type Viewer,
} from '@/lib/db/queries/question-bank'
import { bankPath, readBankView, readQuestionSearch, saveQuestionSearch, type BankFilter } from '@/lib/question-bank'
import { user } from '../academics/world'
import { newEdition, replaceFile } from '../books/world'
import { content, newExam, newQuestion, newVersion, publish, putIn, school, T, type School } from '../exams/world'
import { logIn } from '../setup/log-in'
import { formData } from '../setup/people'

const NOW = T('11-20T09:00')
const admin = (s: School): Viewer => ({ id: s.admin, role: 'ADMIN' })
const teacher = (s: School): Viewer => ({ id: s.teacher, role: 'TEACHER' })
const page = (s: School, v: Viewer, filter: BankFilter = {}, more: { page?: number; now?: Date; examId?: string } = {}) =>
  bankPage(db, s.subjectId, filter, v, { page: 1, now: NOW, ...more })
const texts = async (...args: Parameters<typeof page>) => (await page(...args)).rows.map(({ text }) => text).sort()

/** Another offering of the same subject, with its own teacher */
async function otherOffering(s: School): Promise<{ offeringId: string; teacher: Viewer }> {
  const { academicYearId, subjectId } = await db.offering.findUniqueOrThrow({ where: { id: s.offeringId } })
  const { id: offeringId } = await db.offering.create({ data: { academicYearId, subjectId, semester: 'SECOND' } })
  const teacherId = await user('TEACHER')
  const startedOn = new Date('2026-09-01')
  await db.teacherAssignment.create({ data: { offeringId, teacherId, startedOn, startedById: s.admin } })
  return { offeringId, teacher: { id: teacherId, role: 'TEACHER' } }
}
const endAssignments = (v: Viewer, by: string) =>
  db.teacherAssignment.updateMany({ where: { teacherId: v.id }, data: { endedOn: new Date('2026-10-01'), endedById: by } })

describe('the list of the banks', () => {
  it('counts the visible questions of each difficulty, and has empty and stopped subjects (2.1, 2.2)', async () => {
    const [s, empty] = [await school(0), await school(0)]
    for (const difficulty of ['EASY', 'HARD', 'HARD'] as const) await newQuestion(s, content(undefined, { difficulty }))
    await newQuestion(s, content(undefined, { difficulty: 'HARD' }), { hiddenAt: NOW })
    // The version of the bank decides, not an earlier one
    await newVersion(s, await newQuestion(s, content(undefined, { difficulty: 'EASY' })), content(undefined, { difficulty: 'MEDIUM' }))
    await db.subject.update({ where: { id: empty.subjectId }, data: { stoppedAt: NOW } })
    const banks = await findBanks(db, admin(s))
    expect(banks).toHaveLength(await db.subject.count())
    expect(banks.find(({ id }) => id === s.subjectId)).toEqual({
      id: s.subjectId, name: expect.any(String), stopped: false, EASY: 1, MEDIUM: 1, HARD: 2,
    })
    expect(await findBanks(db, admin(s), empty.subjectId)).toMatchObject([{ stopped: true, EASY: 0, MEDIUM: 0, HARD: 0 }])
  })

  it('stay the same when the subject gets a new book (2.1)', async () => {
    const s = await school(0)
    const id = await newQuestion(s)
    const read = async () => [await findBanks(db, admin(s), s.subjectId), await page(s, admin(s)), await db.question.findUnique({ where: { id } })]
    const before = await read()
    const { id: first } = await newEdition(s.subjectId)
    await replaceFile(first)
    const { academicYearId } = await db.offering.findUniqueOrThrow({ where: { id: s.offeringId } })
    await newEdition(s.subjectId, { startYearId: academicYearId })
    expect(await read()).toEqual(before)
  })

  it('gives a teacher only the subjects of open assignments, once each (2.3, 14.4)', async () => {
    const [s, other] = [await school(0), await school(0)]
    const second = await otherOffering(s)
    await db.teacherAssignment.create({
      data: { offeringId: second.offeringId, teacherId: s.teacher, startedOn: new Date('2026-09-01'), startedById: s.admin },
    })
    const own = await newQuestion(s, content(undefined, { difficulty: 'EASY' }))
    expect(await findBanks(db, teacher(s))).toMatchObject([{ id: s.subjectId, EASY: 1 }])
    // The cards have the correct answers, so they are not made for questions of others
    const cards = await bankRows(db, [own, await newQuestion(other)], teacher(s), { examId: s.midterm, now: NOW })
    expect(cards.map(({ id }) => id)).toEqual([own])
    expect(await findBanks(db, teacher(s), other.subjectId)).toEqual([])
    expect(await findBanks(db, admin(s), randomUUID())).toEqual([])
    await endAssignments(teacher(s), s.admin)
    expect(await findBanks(db, teacher(s))).toEqual([])
  })
})

describe('a page of the bank', () => {
  const WITH_TASHKEEL = 'مَا حُكْمُ النِّيَّةِ في أوّل الصَّلاةِ؟'
  let s: School
  beforeAll(async () => {
    s = await school(1)
    const options = ['سُنَّة', 'فَرْض', 'الأول ٢', 'مكـروه']
    await newQuestion(s, content(WITH_TASHKEEL, { options, difficulty: 'EASY' }))
    await newQuestion(s, content('سؤال 100% عن a_b', { difficulty: 'HARD' }), { hiddenAt: NOW })
    const own = await newQuestion(s, content('سؤال المعلم'))
    await db.$executeRaw`UPDATE questions SET added_by_id = ${s.teacher}::uuid WHERE id = ${own}::uuid`
    await putIn(s.midterm, own)
  })

  it.each<[string, BankFilter, number]>([
    ['no filter', {}, 3],
    ['words without tashkeel, in any order', { search: 'الصلاة  النية' }, 1],
    ['another hamza, tatweel and digits, in an option', { search: 'الاول 2 مــكروه' }, 1],
    ['ه in place of ة', { search: 'الصلاه النيه' }, 1],
    ['a part of a word', { search: 'صلا' }, 1],
    ['one word that is missing', { search: 'الصلاة وضوء' }, 0],
    ['signs that LIKE would understand', { search: '%' }, 1],
    ['an underscore', { search: 'a_b' }, 1],
    ['a sign that PostgreSQL cannot store', { search: 'الصلاة\0' }, 1],
    ['easy', { difficulty: 'EASY' }, 1],
    ['hidden', { hidden: true }, 1],
    ['visible', { hidden: false }, 2],
    ['used', { used: true }, 1],
    ['not used', { used: false }, 2],
    ['all at once', { search: 'سؤال', difficulty: 'MEDIUM', hidden: false, used: true }, 1],
  ])('finds for %s the same for admin and the teacher', async (_name, filter, count) => {
    const found = await page(s, admin(s), filter)
    expect([found.total, found.rows.length]).toEqual([count, count])
    expect(await texts(s, teacher(s), filter)).toEqual(found.rows.map(({ text }) => text).sort())
  })

  it('finds only own questions with "mine"', async () => {
    expect(await texts(s, teacher(s), { mine: true })).toEqual(['سؤال المعلم'])
    expect(await texts(s, admin(s), { mine: true })).toHaveLength(2)
  })

  it('gives each card its content, and does not say who added it (2.4, §12)', async () => {
    const [row] = (await page(s, teacher(s), { search: 'الصلاة' })).rows
    const saved = await db.answerKey.findFirstOrThrow({ where: { questionId: row.id } })
    expect(row).toEqual({
      id: row.id, version: 1, text: WITH_TASHKEEL, options: ['سُنَّة', 'فَرْض', 'الأول ٢', 'مكـروه'],
      optionKeys: expect.any(Array), correctKey: saved.correctKey, difficulty: 'EASY',
      hidden: false, mine: false, inExam: false, uses: [], usedElsewhere: false,
    } satisfies BankRow)
  })

  it('gives other people nothing, also with the right ID (14.3)', async () => {
    const other = await school(0)
    const empty = { rows: [], total: 0, page: 1, pages: 1 }
    expect(await page(s, teacher(other))).toEqual(empty)
    // The type forbids it. If a page forgets the check of the role, there is still no answer
    expect(await page(s, { id: s.students[0], role: 'STUDENT' } as unknown as Viewer)).toEqual(empty)
    const past = await otherOffering(s)
    expect((await page(s, past.teacher)).total).toBe(3)
    await endAssignments(past.teacher, s.admin)
    expect(await page(s, past.teacher)).toEqual(empty)
  })

  it('has 20 questions per page, newest first, and the questions of a file in its order', async () => {
    const b = await school(0)
    const importId = randomUUID()
    await db.questionImport.create({
      data: { id: importId, subjectId: b.subjectId, fileName: 'x', fileHash: 'x', count: 20, createdById: b.admin, createdAt: NOW },
    })
    for (let i = 20; i >= 1; i--) {
      const id = await newQuestion(b, content(`من الملف ${i}`), { createdAt: T('10-01T08:00') })
      await db.question.update({ where: { id }, data: { importId, importNumber: i } })
    }
    await newQuestion(b, content('الأقدم'), { createdAt: T('09-02T08:00') })
    await newQuestion(b, content('الأحدث'), { createdAt: T('10-02T08:00') })
    const first = await page(b, admin(b))
    expect(first).toMatchObject({ total: 22, page: 1, pages: 2 })
    expect(first.rows.map(({ text }) => text)).toEqual(['الأحدث', ...Array.from({ length: 19 }, (_, i) => `من الملف ${i + 1}`)])
    const last = await page(b, admin(b), {}, { page: 2 })
    expect(last.rows.map(({ text }) => text)).toEqual(['من الملف 20', 'الأقدم'])
    // A page of an old address
    expect(await page(b, admin(b), {}, { page: 99_999_999 })).toEqual(last)
  })
})

describe('in which exams a question is (2.7)', () => {
  it('shows the exam to admin and its teachers, and others only that it was used, after the release', async () => {
    const s = await school(0)
    const other = await otherOffering(s)
    const q = await newQuestion(s)
    await putIn(s.midterm, q)
    await publish(s.midterm) // November 10. Released 24 hours after the end
    const before = T('11-11T11:59')
    const of = async (v: Viewer, now: Date) => {
      const [{ uses, usedElsewhere }] = (await page(s, v, {}, { now })).rows
      return { uses, usedElsewhere }
    }
    const use = { examId: s.midterm, type: 'MIDTERM', name: null, classes: [expect.any(String)], semester: 'FIRST', year: '2026-2027', version: 1 }
    for (const v of [admin(s), teacher(s)]) {
      for (const now of [before, NOW]) expect(await of(v, now)).toEqual({ uses: [use], usedElsewhere: false })
    }
    expect(await of(other.teacher, before)).toEqual({ uses: [], usedElsewhere: false })
    expect(await of(other.teacher, NOW)).toEqual({ uses: [], usedElsewhere: true })
    // The filter tells no more than the card, and nothing before the release
    expect((await page(s, other.teacher, { used: true }, { now: before })).total).toBe(0)
    expect((await page(s, other.teacher, { used: false }, { now: before })).total).toBe(1)

    // A new version in the bank: the exam keeps its own (4.4)
    await newVersion(s, q, content())
    expect((await of(teacher(s), NOW)).uses).toEqual([use])
    expect((await findBankQuestion(db, q, teacher(s), NOW))!).toMatchObject({ version: 2, uses: [{ version: 1 }] })
  })

  it('does not count a question that was taken out of a draft', async () => {
    const s = await school(0)
    const q = await newQuestion(s)
    await putIn(s.midterm, q, { state: 'DROPPED' })
    expect((await page(s, admin(s), { used: true })).total).toBe(0)
    expect((await page(s, admin(s), {}, { examId: s.midterm })).rows[0]).toMatchObject({ inExam: false, uses: [] })
  })

  it('marks the questions of the exam that is filled, but only for people who may open it', async () => {
    const s = await school(0)
    const other = await otherOffering(s)
    await putIn(s.midterm, await newQuestion(s))
    const row = async (v: Viewer) => (await page(s, v, {}, { examId: s.midterm })).rows[0]
    expect(await row(teacher(s))).toMatchObject({ inExam: true, uses: [], usedElsewhere: false })
    // Otherwise the ID of a draft in the address would tell its questions
    expect(await row(other.teacher)).toMatchObject({ inExam: false, uses: [], usedElsewhere: false })
  })
})

describe('one question', () => {
  it('is only for admin and the teachers of the subject', async () => {
    const [s, other] = [await school(0), await school(0)]
    const q = await newQuestion(s, content('سؤال واحد'))
    for (const v of [admin(s), teacher(s)]) {
      expect(await findBankQuestion(db, q, v, NOW)).toMatchObject({ id: q, text: 'سؤال واحد', subject: { id: s.subjectId } })
    }
    expect(await findBankQuestion(db, q, teacher(other), NOW)).toBeNull()
    expect(await findBankQuestion(db, randomUUID(), admin(s), NOW)).toBeNull()
  })

  it('has its versions with person and time, only for admin (4.2)', async () => {
    const s = await school(0)
    const q = await newQuestion(s, content('الأول', { correct: 3 }))
    await newVersion(s, q, content('الثاني', { difficulty: 'HARD' }))
    await newVersion(s, q, content('في الامتحان'), s.midterm)
    const versions = await findVersions(db, q, admin(s))
    expect(versions.map(({ number, text, onlyForExam, difficulty }) => [number, text, onlyForExam, difficulty])).toEqual([
      [3, 'في الامتحان', true, 'MEDIUM'], [2, 'الثاني', false, 'HARD'], [1, 'الأول', false, 'MEDIUM'],
    ])
    const { optionKeys, correctKey, savedBy, createdAt } = versions[2]
    expect(optionKeys.indexOf(correctKey)).toBe(3)
    expect(savedBy).toMatch(/^ADMIN \d+$/)
    expect(createdAt).toEqual(T('09-01T08:00'))
    expect(await findVersions(db, q, teacher(s))).toEqual([])
  })
})

describe('random questions for an exam (8.2 to 8.4)', () => {
  it('leave out hidden ones, those of the exam, and by default those of the same offering', async () => {
    const s = await school(0)
    const other = await otherOffering(s)
    const [free, inIt, inFinal, inOther, inCancelled] = await Promise.all(Array.from({ length: 5 }, () => newQuestion(s)))
    await newQuestion(s, content(), { hiddenAt: NOW })
    const hard = await newQuestion(s, content(undefined, { difficulty: 'HARD' }))
    const cancelled = await newExam(s.offeringId, { cancelledAt: NOW })
    const elsewhere = await newExam(other.offeringId)
    for (const [exam, q] of [[s.midterm, inIt], [s.final, inFinal], [elsewhere, inOther], [cancelled, inCancelled]]) await putIn(exam, q)

    const pick = (v: Viewer, MEDIUM: number, includeUsed = false, HARD = 0) =>
      randomQuestions(db, v, { examId: s.midterm, includeUsed, counts: { EASY: 0, MEDIUM, HARD } })
    expect(await pick(teacher(s), 3)).toEqual({ ids: expect.toSatisfy((ids) => new Set(ids).size === 3) })
    const three = (await pick(teacher(s), 3, false, 1)) as { ids: string[] }
    expect(three.ids.sort()).toEqual([free, inOther, inCancelled, hard].sort())
    expect(((await pick(admin(s), 4, true)) as { ids: string[] }).ids.sort()).toEqual([free, inFinal, inOther, inCancelled].sort())
    expect(await pick(teacher(s), 4)).toEqual({ available: { EASY: 0, MEDIUM: 3, HARD: 1 } })
    // The teacher of the other offering may use the bank, but not this exam
    expect(await pick(other.teacher, 1)).toEqual({ available: { EASY: 0, MEDIUM: 0, HARD: 0 } })
  })

  it('are not always the same', async () => {
    const s = await school(0)
    for (let i = 0; i < 20; i++) await newQuestion(s)
    const picks = await Promise.all(
      Array.from({ length: 8 }, () =>
        randomQuestions(db, admin(s), { examId: s.midterm, includeUsed: false, counts: { EASY: 0, MEDIUM: 3, HARD: 0 } })
      )
    )
    expect(new Set(picks.map((pick) => JSON.stringify(pick))).size).toBeGreaterThan(1)
  })

  it('come in an order that does not tell the difficulty: it is the order in the exam (12.5)', async () => {
    const s = await school(0)
    const difficulties = new Map<string, string>()
    for (let i = 0; i < 18; i++) {
      const difficulty = (['EASY', 'MEDIUM', 'HARD'] as const)[i % 3]
      difficulties.set(await newQuestion(s, content(undefined, { difficulty })), difficulty)
    }
    const picks = await Promise.all(Array.from({ length: 5 }, async () => {
      const found = await randomQuestions(db, admin(s), { examId: s.midterm, includeUsed: false, counts: { EASY: 5, MEDIUM: 5, HARD: 5 } })
      return (found as { ids: string[] }).ids.map((id) => difficulties.get(id)!)
    }))
    for (const pick of picks) expect(pick.toSorted()).toEqual([...Array(5).fill('EASY'), ...Array(5).fill('HARD'), ...Array(5).fill('MEDIUM')])
    const changes = (pick: string[]) => pick.filter((difficulty, i) => i > 0 && difficulty !== pick[i - 1]).length
    expect(Math.max(...picks.map(changes))).toBeGreaterThan(2) // In groups it would be 2
  })
})

describe('the search', () => {
  beforeEach(clearCookies)
  const send = (fields: Record<string, string>) => redirectOf(() => searchQuestionsAction(formData(fields)))

  it('goes into a cookie of the area, never into the address (12.7)', async () => {
    const s = await school(0)
    const secret = 'كلمةسرية'
    for (const [who, area] of [[s.admin, 'admin'], [s.teacher, 'teacher']] as const) {
      await logIn(who)
      const path = await send({ subjectId: s.subjectId, search: ` ${secret} `, difficulty: 'HARD', used: 'no', mine: 'x', page: '7' })
      expect(path).toBe(`/${area}/question-bank/${s.subjectId}?difficulty=HARD&used=no`)
      expect(await readQuestionSearch(area, s.subjectId)).toBe(secret)
      expect(await readQuestionSearch(area, randomUUID())).toBe('') // Another bank starts without a search
      expect(setCookieHeader()).toMatch(
        new RegExp(`${area}-question-search=[^;]+; Path=/${area}/question-bank; Expires=[^;]+; Max-Age=3600; HttpOnly; SameSite=strict`)
      )
      expect(await send({ subjectId: s.subjectId, search: secret, difficulty: 'HARD', all: '1' })).toBe(`/${area}/question-bank/${s.subjectId}`)
      expect(await readQuestionSearch(area, s.subjectId)).toBe('')
    }
  })

  it('keeps at most 100 whole characters', async () => {
    await saveQuestionSearch('admin', 'a', `${'x'.repeat(99)}😀😀`)
    expect(await readQuestionSearch('admin', 'a')).toBe(`${'x'.repeat(99)}😀`)
    await saveQuestionSearch('admin', 'a', 'x\ud800')
    expect(await readQuestionSearch('admin', 'a')).toBe('x\ufffd')
  })

  it('refuses a student and a visitor', async () => {
    const s = await school(1)
    expect(await send({ subjectId: s.subjectId, search: 'x' })).toBe('/login')
    await logIn(s.students[0])
    expect(await send({ subjectId: s.subjectId, search: 'x' })).toBe('/403')
    expect(setCookieHeader()).not.toContain('question-search')
  })
})

it('the address of a bank keeps the filters, and unknown values count as "all"', () => {
  const view = { difficulty: 'EASY', hidden: false, used: true, mine: true, page: 3 } as const
  const path = bankPath('teacher', 'a', view)
  expect(path).toBe('/teacher/question-bank/a?difficulty=EASY&hidden=no&used=yes&mine=yes&page=3')
  expect(readBankView(Object.fromEntries(new URL(path, 'http://x').searchParams))).toEqual(view)
  expect(readBankView({ difficulty: 'X', hidden: '1', used: ['yes'], mine: '', page: '-1', search: 'x' })).toEqual({ page: 1 })
  expect(bankPath('admin', 'a', { page: 1 })).toBe('/admin/question-bank/a')
})
