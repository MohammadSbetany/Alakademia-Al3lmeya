import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { refresh } from 'next/cache'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createQuestionAction, editQuestionAction, setHiddenAction } from '@/app/actions/question-bank'
import type { ChangeContext } from '@/lib/academics'
import { db } from '@/lib/db'
import { loadVersion } from '@/lib/db/queries/question-versions'
import { createQuestion, editQuestion, setHidden, type ContentInput, type SaveOutcome } from '@/lib/question-bank'
import { entriesOf, user } from '../academics/world'
import { as, content, newQuestion, newVersion, published, school, T, type School } from '../exams/world'
import { duringTheWait } from '../setup/locks'
import { logIn, logInAs } from '../setup/log-in'
import { ownerDb } from '../setup/owner-db'
import { bankUnchanged, dataOf, resultOf } from './bank'

const NOW = T('11-20T09:00')
const admin = (s: School, now = NOW) => as(s.admin, 'ADMIN', now)
const teacher = (s: School, now = NOW) => as(s.teacher, 'TEACHER', now)

const create = (ctx: ChangeContext, s: School, c: ContentInput, extra: { id?: string; addAnyway?: boolean } = {}) =>
  createQuestion(ctx, { id: randomUUID(), subjectId: s.subjectId, content: c, addAnyway: false, ...extra })
const edit = (ctx: ChangeContext, id: string, seenVersion: number, c: ContentInput, addAnyway = false) =>
  editQuestion(ctx, { id, seenVersion, content: c, addAnyway })

/** For admin and a teacher: wrong ID, other subject, other roles. `run` gets the ID of a question */
async function refusesStrangers(s: School, run: (ctx: ChangeContext, id: string) => Promise<Parameters<typeof resultOf>[0]>) {
  const other = await school(1)
  const id = await newQuestion(s)
  const past = await user('TEACHER')
  const days = { startedOn: new Date('2026-09-01'), endedOn: new Date('2026-10-01'), endedById: s.admin }
  await db.teacherAssignment.create({ data: { offeringId: s.offeringId, teacherId: past, startedById: s.admin, ...days } })
  const FORBIDDEN = 'auth.actionForbidden'
  await bankUnchanged(async () => {
    expect(resultOf(await run(teacher(other), id))).toBe(FORBIDDEN)
    expect(resultOf(await run(teacher(other), randomUUID()))).toBe(FORBIDDEN)
    expect(resultOf(await run(as(past, 'TEACHER', NOW), id))).toBe(FORBIDDEN)
    expect(resultOf(await run(as(s.students[0], 'STUDENT', NOW), id))).toBe(FORBIDDEN)
    expect(resultOf(await run(admin(s), randomUUID()))).toBe('academics.staleData')
  })
}

/** The entry cannot be saved, because PostgreSQL refuses this character, so the change is not saved either (15.1) */
const failsWithItsEntry = (ctx: ChangeContext, run: (ctx: ChangeContext) => Promise<unknown>) =>
  bankUnchanged(() => expect(run({ ...ctx, ipAddress: '\0' })).rejects.toThrow())

describe('createQuestion', () => {
  it('saves the question exactly, with one entry that has no text', async () => {
    const s = await school(0)
    const id = randomUUID()
    const c: ContentInput = {
      text: '  ما حُكْمُ النِّيَّةِ؟\n\n  <b>سطر</b>  ٤٥ و 45 \\ % _\n', options: [' سُنَّة ', 'سنة', 'فرض', 'e\u0301 é'], correct: 2, difficulty: 'HARD',
    }
    const { data, entries } = await entriesOf(async () => dataOf(await create(teacher(s), s, c, { id })))
    expect(data).toEqual({ id })
    expect(entries).toEqual([
      { userId: s.teacher, action: 'question_created', details: { subjectId: s.subjectId, questionId: id } },
    ])
    const saved = (await loadVersion(db, id))!
    expect(saved).toMatchObject({
      version: 1, hidden: false, difficulty: 'HARD', text: c.text.trim(), options: ['سُنَّة', 'سنة', 'فرض', 'e\u0301 é'],
    })
    expect(saved.optionKeys.indexOf(saved.correctKey)).toBe(2)
    expect(await db.question.findUnique({ where: { id } })).toMatchObject({ addedById: s.teacher, createdAt: NOW, importId: null })
  })

  it('checks the values in the order of 3.3', async () => {
    const s = await school(0)
    const c = content()
    const wrong: [Partial<ContentInput>, string][] = [
      [{ text: ' \u200F\n', options: ['', '', '', ''] }, 'questionBank.textRequired'],
      [{ options: ['1', '2', '\u200F', '4'], correct: null }, 'questionBank.optionsRequired'],
      [{ options: ['1', '1', '3', '4'], correct: null }, 'questionBank.correctRequired'],
      [{ options: ['1', ' 1\u200F', '3', '4'], text: 'ا'.repeat(2001) }, 'questionBank.equalOptions'],
      [{ text: 'ا'.repeat(2001) }, 'questionBank.tooLong'],
      [{ text: 'a\0b' }, 'academics.staleData'],
      // Half of a character, which PostgreSQL would change
      [{ text: 'a\ud800b' }, 'academics.staleData'],
    ]
    await bankUnchanged(async () => {
      for (const [change, error] of wrong) expect(resultOf(await create(teacher(s), s, { ...c, ...change }))).toBe(error)
    })
  })

  it('refuses the same question, also a hidden one, and shows it (3.7)', async () => {
    const s = await school(0)
    const c = content('ما حكم النية؟', { options: ['سنة', 'فرض', 'مكروهة', 'مباحة'] })
    const id = await newQuestion(s, c, { hiddenAt: T('09-02T08:00') })
    const same = { ...c, text: ' ما  حكم\u200F النية؟', options: ['مباحة', 'سنة', 'فرض ', 'مكروهة'], correct: 3 }
    for (const addAnyway of [false, true]) {
      const answer = await bankUnchanged(() => create(teacher(s), s, same, { addAnyway }))
      expect(answer).toMatchObject({ success: false, reason: 'duplicate', question: { id, hidden: true, text: c.text } })
    }
    // Another bank knows nothing about it
    expect(resultOf(await create(admin(s), await school(0), c))).toBe('saved')
  })

  it('saves a similar question only after a confirmation (3.8), and options with another tashkeel are not the same (3.4)', async () => {
    const s = await school(0)
    const c = content('ما حكم إفشاء السلام؟', { options: ['سنة', 'فرض', 'مكروه', 'مباح'] })
    const id = await newQuestion(s, c)
    for (const similar of [{ ...c, text: 'مَا حُكمُ افشاء الســلام ؟' }, { ...c, options: ['سُنة', 'فرض', 'مكروه', 'مباح'] }]) {
      expect(await bankUnchanged(() => create(teacher(s), s, similar))).toMatchObject({ reason: 'similar', question: { id } })
      expect(resultOf(await create(teacher(s), s, similar, { addAnyway: true }))).toBe('saved')
    }
  })

  it('saves the same request once, but not another content with the same ID', async () => {
    const s = await school(0)
    const [id, c] = [randomUUID(), content()]
    const send = (more: Partial<ContentInput> = {}) => create(teacher(s), s, { ...c, ...more }, { id })
    const { data, entries } = await entriesOf(() => Promise.all([send(), send(), send()]))
    expect(data.map(resultOf)).toEqual(['saved', 'saved', 'saved'])
    expect(entries).toHaveLength(1)
    // Also when somebody has edited it since then
    await newVersion(s, id, content())
    await bankUnchanged(async () => {
      expect(resultOf(await send())).toBe('saved')
      // The answer was lost, and the person corrected the form: "saved" would be wrong
      expect(resultOf(await send({ correct: 3 }))).toBe('academics.staleData')
      expect(resultOf(await send({ difficulty: 'HARD' }))).toBe('academics.staleData')
      expect(resultOf(await create(admin(s), s, c, { id }))).toBe('academics.staleData')
      expect(resultOf(await create(admin(s), await school(0), c, { id }))).toBe('academics.staleData')
    })
  })

  it('lets only one of several equal or similar questions in, in 30 rounds at the same moment', async () => {
    const s = await school(0)
    for (let round = 0; round < 30; round++) {
      const text = `سؤال متوازٍ ${round}`
      const texts = [text, text, text, `${text}\u064E`]
      const answers = await Promise.all(
        texts.map((t, i) => create(i % 2 ? admin(s) : teacher(s), s, content(t, { options: ['1', '2', '3', '4'] })))
      )
      const others = answers.map(resultOf).filter((answer) => answer !== 'saved')
      expect(others).toHaveLength(3)
      expect(others.every((answer) => answer === 'duplicate' || answer === 'similar')).toBe(true)
    }
    expect(await db.question.count({ where: { subjectId: s.subjectId } })).toBe(30)
  })

  it('refuses everybody else', async () => {
    const s = await school(1)
    const other = await school(0)
    await bankUnchanged(async () => {
      for (const ctx of [teacher(other), as(s.students[0], 'STUDENT', NOW)]) {
        // Also with a wrong content, which would show that the bank exists
        expect(resultOf(await create(ctx, s, { ...content(), text: '' }))).toBe('auth.actionForbidden')
        expect(resultOf(await create(ctx, s, content()))).toBe('auth.actionForbidden')
      }
      expect(resultOf(await create(teacher(s), { ...s, subjectId: randomUUID() }, content()))).toBe('auth.actionForbidden')
      expect(resultOf(await create(admin(s), { ...s, subjectId: randomUUID() }, content()))).toBe('academics.staleData')
    })
  })

  it('refuses a teacher from the moment when the last assignment in the subject ends (14.4)', async () => {
    const s = await school(0)
    expect(resultOf(await create(teacher(s), s, content()))).toBe('saved')
    await db.teacherAssignment.updateMany({
      where: { teacherId: s.teacher }, data: { endedOn: new Date('2026-11-01'), endedById: s.admin },
    })
    expect(resultOf(await bankUnchanged(() => create(teacher(s), s, content())))).toBe('auth.actionForbidden')
  })

  it('saves nothing without its audit entry', async () => {
    const s = await school(0)
    await failsWithItsEntry(teacher(s), (ctx) => create(ctx, s, content()))
  })
})

describe('editQuestion', () => {
  it('adds a version, and keeps the old one and every exam (4.2, 4.3)', async () => {
    const s = await school(0)
    const [id] = await published(s, 1)
    const old = (await loadVersion(db, id))!
    const [a, b, c, d] = old.options
    // Two options change places, one gets a new text
    const wanted: ContentInput = { text: 'نص جديد', options: [c, b, a, `${d} مصحح`], correct: 0, difficulty: 'EASY' }
    const { data, entries } = await entriesOf(async () => dataOf(await edit(teacher(s), id, 1, wanted)))
    expect(data).toEqual({ version: 2 })
    const details = { subjectId: s.subjectId, questionId: id, old: { version: 1 }, new: { version: 2 } }
    expect(entries).toEqual([{ userId: s.teacher, action: 'question_updated', details }])

    const k = old.optionKeys
    const { correct: _, ...texts } = wanted
    expect(await loadVersion(db, id)).toEqual({ id, version: 2, hidden: false, ...texts, optionKeys: [k[2], k[1], k[0], k[3]], correctKey: k[2] })
    expect(await loadVersion(db, id, 1)).toEqual(old)
    expect(await db.examQuestion.findFirst({ where: { questionId: id } })).toMatchObject({ version: 1 })
    expect(await db.questionVersion.findFirst({ where: { questionId: id, number: 2 } })).toMatchObject({
      savedById: s.teacher, createdAt: NOW, onlyForExamId: null,
    })
    // The bank finds the new text, and no longer the old one
    const { exactKey, searchText } = await db.question.findUniqueOrThrow({ where: { id } })
    expect(exactKey).toBe((await db.questionVersion.findFirst({ where: { questionId: id, number: 2 } }))!.exactKey)
    expect(searchText).toContain('نص جديد')
    expect(resultOf(await create(admin(s), s, { ...content(old.text), options: old.options }))).toBe('saved')
  })

  it('counts on from a version that only an exam has', async () => {
    const s = await school(0)
    const id = await newQuestion(s)
    await newVersion(s, id, content(), s.midterm)
    expect(dataOf(await edit(admin(s), id, 1, content()))).toEqual({ version: 3 })
  })

  it('creates no version without a difference (15.3)', async () => {
    const s = await school(0)
    const c = content()
    const id = await newQuestion(s, c)
    await bankUnchanged(async () => {
      expect(dataOf(await edit(teacher(s), id, 1, { ...c, text: ` ${c.text}\n` }))).toEqual({ version: 1 })
      // The same edit sent twice: the page still knows the version before
      expect(dataOf(await edit(teacher(s), id, 7, c))).toEqual({ version: 1 })
    })
    for (const [i, change] of [{ correct: 2 }, { difficulty: 'HARD' as const }].entries()) {
      expect(dataOf(await edit(teacher(s), id, i + 1, { ...c, ...change, ...(i > 0 && { correct: 2 }) }))).toEqual({ version: i + 2 })
    }
  })

  it('stops the second of two editors, and shows the version of the first (4.8)', async () => {
    const s = await school(0)
    const c = content()
    const id = await newQuestion(s, c)
    const answers = await Promise.all([
      edit(admin(s), id, 1, { ...c, text: 'نص أول' }),
      edit(teacher(s), id, 1, { ...c, text: 'نص ثان' }),
    ])
    expect(answers.map(resultOf).sort()).toEqual(['changed', 'saved'])
    const winner = resultOf(answers[0]) === 'saved' ? 'نص أول' : 'نص ثان'
    expect(answers.find((answer) => !answer.success)).toMatchObject({ question: { version: 2, text: winner } })
    expect(await db.questionVersion.count({ where: { questionId: id } })).toBe(2)
  })

  it('compares with the other questions of the bank (4.1)', async () => {
    const s = await school(0)
    const [a, b] = [content('ما حكم الوضوء؟'), content('ما حكم الغسل؟')]
    const first = await newQuestion(s, a)
    const id = await newQuestion(s, b)
    const similar = { ...b, text: 'ما حُكم الوضوء ؟' }
    await bankUnchanged(async () => {
      expect(await edit(teacher(s), id, 1, a, true)).toMatchObject({ reason: 'duplicate', question: { id: first } })
      expect(await edit(teacher(s), id, 1, similar)).toMatchObject({ reason: 'similar', question: { id: first } })
      expect(resultOf(await edit(teacher(s), id, 1, { ...b, text: '' }))).toBe('questionBank.textRequired')
    })
    expect(resultOf(await edit(teacher(s), id, 1, similar, true))).toBe('saved')
    // The pair is known now, so another edit is not stopped again
    expect(resultOf(await edit(teacher(s), id, 2, { ...similar, difficulty: 'HARD' }))).toBe('saved')
  })

  it('refuses everybody else, and saves nothing without its audit entry', async () => {
    const s = await school(1)
    await refusesStrangers(s, (ctx, id) => edit(ctx, id, 1, content()))
    const id = await newQuestion(s)
    await failsWithItsEntry(teacher(s), (ctx) => edit(ctx, id, 1, content()))
  })
})

describe('setHidden', () => {
  it('hides and shows a question once', async () => {
    const s = await school(0)
    const [id] = await published(s, 1)
    const change = async (hidden: boolean) => dataOf(await setHidden(admin(s), { id, hidden }))
    const details = { subjectId: s.subjectId, questionId: id }
    const hide = await entriesOf(() => Promise.all([change(true), change(true)]))
    expect(hide.entries).toEqual([{ userId: s.admin, action: 'question_hidden', details }])
    expect(await db.question.findUnique({ where: { id } })).toMatchObject({ hiddenAt: NOW, version: 1 })
    expect(await db.examQuestion.count({ where: { questionId: id, state: 'IN' } })).toBe(1) // 4.6
    const show = await entriesOf(() => change(false))
    expect(show.entries).toEqual([{ userId: s.admin, action: 'question_shown', details }])
    expect((await entriesOf(() => change(false))).entries).toEqual([])
  })

  it('lets a teacher do it only with own questions (4.5)', async () => {
    const s = await school(0)
    const own = dataOf(await create(teacher(s), s, content())).id
    const foreign = await newQuestion(s)
    expect(resultOf(await setHidden(teacher(s), { id: own, hidden: true }))).toBe('saved')
    expect(resultOf(await bankUnchanged(() => setHidden(teacher(s), { id: foreign, hidden: true })))).toBe('auth.actionForbidden')
    // The question stays, but the right ends with the assignment
    await db.teacherAssignment.updateMany({
      where: { teacherId: s.teacher }, data: { endedOn: new Date('2026-11-01'), endedById: s.admin },
    })
    expect(resultOf(await bankUnchanged(() => setHidden(teacher(s), { id: own, hidden: false })))).toBe('auth.actionForbidden')
  })

  it('refuses everybody else, and saves nothing without its audit entry', async () => {
    const s = await school(1)
    await refusesStrangers(s, (ctx, id) => setHidden(ctx, { id, hidden: true }))
    const id = await newQuestion(s)
    await failsWithItsEntry(admin(s), (ctx) => setHidden(ctx, { id, hidden: true }))
  })
})

it('no version, answer or question can be changed or deleted in the database (4.7)', async () => {
  const id = await newQuestion(await school(0))
  await expect(ownerDb.questionVersion.updateMany({ where: { questionId: id }, data: { text: 'x' } })).rejects.toThrow(/History/)
  await expect(ownerDb.answerKey.updateMany({ where: { questionId: id }, data: { correctKey: 1 } })).rejects.toThrow(/History/)
  await expect(ownerDb.question.deleteMany({ where: { id } })).rejects.toThrow(/History/)
})

it('no audit entry has a text or an option (12.7)', async () => {
  const s = await school(0)
  const secret = 'نصسريجدا'
  const c = content(secret)
  const id = dataOf(await create(teacher(s), s, c)).id
  await create(teacher(s), s, c)
  dataOf(await edit(teacher(s), id, 1, { ...c, text: `${secret} ٢`, correct: 0 }))
  dataOf(await setHidden(teacher(s), { id, hidden: true }))
  const entries = (await db.auditLog.findMany()).filter(({ details }) => JSON.stringify(details).includes(id))
  expect(entries).toHaveLength(3)
  expect(JSON.stringify(entries)).not.toMatch(/نصسريجدا|correct|difficulty|HARD|EASY|MEDIUM/)
})

describe('the actions', () => {
  beforeEach(() => {
    clearCookies()
    vi.mocked(refresh).mockClear()
  })

  type Case = { action: (raw: unknown) => Promise<SaveOutcome<unknown>>; input: object }
  const all = (s: School, id: string): Case[] => [
    { action: createQuestionAction, input: { id: randomUUID(), subjectId: s.subjectId, content: content(), addAnyway: false } },
    { action: editQuestionAction, input: { id, seenVersion: 1, content: content(), addAnyway: false } },
    { action: setHiddenAction, input: { id, hidden: true } },
  ]

  it('save for admin and for the teacher of the subject', async () => {
    const s = await school(0)
    for (const who of [s.admin, s.teacher]) {
      await logIn(who)
      const id = dataOf(await create(as(who, who === s.admin ? 'ADMIN' : 'TEACHER', NOW), s, content())).id
      for (const { action, input } of all(s, id)) expect(resultOf(await action(input))).toBe('saved')
    }
    expect(refresh).toHaveBeenCalledTimes(6)
  })

  it('refuse a student, a teacher without this subject and a visitor, and answer them nothing', async () => {
    const s = await school(1)
    const id = await newQuestion(s)
    for (const who of [s.students[0], (await logInAs('TEACHER')).id]) {
      await logIn(who)
      for (const { action, input } of all(s, id)) {
        expect(await bankUnchanged(() => action(input))).toEqual({ success: false, error: 'auth.actionForbidden' })
      }
    }
    clearCookies()
    for (const { action, input } of all(s, id)) {
      expect(await bankUnchanged(() => redirectOf(() => action(input)))).toBe('/login')
    }
    expect(refresh).not.toHaveBeenCalled()
  })

  it('refuse input that no form sends', async () => {
    const s = await school(0)
    const id = await newQuestion(s)
    await logIn(s.admin)
    const [creation, change, hiding] = all(s, id)
    const c = content()
    const wrong = [
      ...[
        { subjectId: 'x' }, { id: null }, { addAnyway: 'yes' }, { actorId: s.teacher }, { content: { ...c, correct: 4 } },
        { content: { ...c, correct: '1' } }, { content: { ...c, options: ['1', '2', '3'] } }, { content: { ...c, difficulty: 'X' } },
        { content: { ...c, text: 'ا'.repeat(10_001) } }, { content: { ...c, optionKeys: [1, 2, 3, 4] } },
      ].map((extra) => ({ action: creation.action, input: { ...creation.input, ...extra } })),
      ...[{ seenVersion: 0 }, { seenVersion: 1.5 }, { subjectId: s.subjectId }].map((extra) => ({
        action: change.action, input: { ...change.input, ...extra },
      })),
      ...[{ hidden: null }, { id: [id] }].map((extra) => ({ action: hiding.action, input: { ...hiding.input, ...extra } })),
      ...[creation, change, hiding].flatMap(({ action }) => [undefined, 'x', []].map((input) => ({ action, input }))),
    ]
    await bankUnchanged(async () => {
      for (const { action, input } of wrong) expect([input, resultOf(await action(input))]).toEqual([input, 'academics.staleData'])
      // A little too long gets the message of 3.3
      expect(resultOf(await creation.action({ ...creation.input, content: { ...c, text: 'ا'.repeat(2001) } }))).toBe('questionBank.tooLong')
    })
  })

  it('name the whole question in the audit log, also when the ID was sent in capital letters (15.2)', async () => {
    const s = await school(0)
    await logIn(s.teacher)
    // So many digits in a text are hidden, because they could be a phone number
    const id = 'a2345678-1234-4234-8234-1234567890ab'
    const [creation, change, hiding] = all(s, id.toUpperCase())
    for (const { action, input } of [{ ...creation, input: { ...creation.input, id: id.toUpperCase() } }, change, hiding]) {
      expect(resultOf(await action(input))).toBe('saved')
    }
    const entries = await db.auditLog.findMany({ where: { userId: s.teacher } })
    expect(entries.map(({ details }) => (details as { questionId: string }).questionId)).toEqual([id, id, id])
  })

  it('write no text into the log when the database fails (12.7)', async () => {
    const s = await school(0)
    await logIn(s.admin)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(db, '$transaction').mockRejectedValueOnce(new Error('INSERT نصسريجدا'))
    const [{ action, input }] = all(s, randomUUID())
    expect(resultOf(await action(input))).toBe('auth.busy')
    expect(log).toHaveBeenCalledOnce()
    expect(log.mock.calls.join()).not.toContain('نصسريجدا')
    vi.restoreAllMocks()
  })
})

it.each(['create', 'edit', 'hide'])('a teacher cannot %s a question when the assignment ends while the request waits', async (action) => {
  const s = await school(0)
  const id = await newQuestion(s)
  await db.question.update({ where: { id }, data: { addedById: s.teacher } })
  const answer = await duringTheWait(
    (tx) => tx.$queryRaw`SELECT 1 FROM subjects WHERE id = ${s.subjectId}::uuid FOR UPDATE`,
    async () => action === 'create' ? create(teacher(s), s, content())
      : action === 'edit' ? edit(teacher(s), id, 1, content()) : setHidden(teacher(s), { id, hidden: true }),
    () => db.teacherAssignment.updateMany({ where: { teacherId: s.teacher }, data: { endedOn: new Date('2026-11-20'), endedById: s.admin } })
  )
  expect(resultOf(answer as SaveOutcome<unknown>)).toBe('auth.actionForbidden')
  expect(await db.question.findMany({ where: { subjectId: s.subjectId } })).toMatchObject([{ id, version: 1, hiddenAt: null }])
})
