import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { refresh } from 'next/cache'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { hideImportAction, importQuestionsAction } from '@/app/actions/question-import'
import type { ChangeContext } from '@/lib/academics'
import { db } from '@/lib/db'
import { findImports } from '@/lib/db/queries/question-imports'
import { loadVersion } from '@/lib/db/queries/question-versions'
import { createQuestion } from '@/lib/question-bank'
import {
  deleteOldPreviews, getPreview, hideImport, importQuestions, prepareImport, readPreviewView, type PreviewItem,
} from '@/lib/question-import'
import { lines, makeDocx, Q } from '../../unit/question-import/make-docx'
import { entriesOf, user } from '../academics/world'
import { as, content, newQuestion, newVersion, school, T, type School } from '../exams/world'
import { logIn, logInAs } from '../setup/log-in'
import { bankUnchanged, dataOf, resultOf } from '../question-bank/bank'

const NOW = T('11-20T09:00')
const admin = (s: School, now = NOW) => as(s.admin, 'ADMIN', now)

/** One question of the format of 5.1. The options are the same each time, so only the text decides */
const q = (text: string, { options = ['سنة', 'فرض', 'مكروهة', 'مباحة'], answer = 'ب', difficulty = 'سهل' } = {}) =>
  [text, ...options.map((option, i) => `${'أبجد'[i]}) ${option}`), `الإجابة: ${answer}`, `الصعوبة: ${difficulty}`].join('\n')
const file = (...questions: string[]) => makeDocx(lines(questions.join('\n\n')))
const prepare = (s: School, data: Buffer, by = s.admin, now = NOW) =>
  prepareImport({ id: by }, { subjectId: s.subjectId, fileName: 'أسئلة الفقه.docx', file: data }, now)
const preview = async (s: School, ...questions: string[]) => dataOf(await prepare(s, file(...questions))).previewId
const confirm = (ctx: ChangeContext, previewId: string, changed: number[] = []) => importQuestions(ctx, { previewId, changed })

const codesOf = (items: PreviewItem[]) =>
  items.map((item) => (item.kind === 'other' ? 'other' : [...item.problems.map(({ code }) => code), ...item.notes].join(' ')))
const show = async (s: School, id: string, query: Record<string, unknown> = {}, by = s.admin) =>
  (await getPreview({ id: by }, id, readPreviewView(query)))!

describe('prepareImport', () => {
  it('saves only a preview, without the file and without an entry (6.4, 6.12)', async () => {
    const s = await school(0)
    const data = file(q('ما حُكْمُ النِّيَّةِ؟'), q('ما حكم الغسل؟', { answer: 'هـ' }))
    const before = { questions: await db.question.count(), audit: await db.auditLog.count() }
    const id = dataOf(await prepare(s, data)).previewId
    expect({ questions: await db.question.count(), audit: await db.auditLog.count() }).toEqual(before)
    const row = await db.importPreview.findUniqueOrThrow({ where: { id } })
    expect(row).toMatchObject({ subjectId: s.subjectId, createdById: s.admin, fileName: 'أسئلة الفقه.docx', createdAt: NOW })
    expect(row.fileHash).toMatch(/^[0-9a-f]{64}$/)
    expect(await show(s, id)).toEqual({
      subject: { id: s.subjectId, name: expect.any(String) }, fileName: 'أسئلة الفقه.docx', importedBefore: null,
      page: 1, pages: 1, totals: { valid: 1, errors: 1, duplicates: 0, notes: 0 }, selected: 1, allInBank: false,
      items: [
        {
          kind: 'question', number: 1, text: 'ما حُكْمُ النِّيَّةِ؟', correct: 1, difficulty: 'EASY', problems: [], notes: [],
          options: ['سنة', 'فرض', 'مكروهة', 'مباحة'].map((text, letter) => ({ letter, text })),
        },
        expect.objectContaining({ number: 2, problems: [{ code: 'answerNotOneLetter' }] }),
      ],
    })
  })

  it('refuses a file without questions, with more than 5,000 and one that is no Word file, and saves nothing (6.2)', async () => {
    const s = await school(0)
    await bankUnchanged(async () => {
      expect(resultOf(await prepare(s, makeDocx(lines(''))))).toBe('questionImport.noQuestions')
      expect(resultOf(await prepare(s, Buffer.from('x')))).toBe('questionImport.notDocx')
      const many = Array.from({ length: 5001 }, (_, i) => `${i}?\nأ) 1`)
      expect(resultOf(await prepare(s, file(...many)))).toBe('questionImport.tooMany')
    })
  })

  it('finds the questions that the bank has, also hidden or as an earlier version (5.11), and similar ones (5.12)', async () => {
    const s = await school(0)
    const c = (text: string) => content(text, { options: ['سنة', 'فرض', 'مكروهة', 'مباحة'] })
    await newQuestion(s, c('في البنك'))
    await newQuestion(s, c('مخفي في البنك'), { hiddenAt: NOW })
    const edited = await newQuestion(s, c('نسخة سابقة'))
    await newVersion(s, edited, c('نسخة جديدة'))
    await newQuestion(await school(0), c('في بنك آخر'))
    const id = await preview(
      s, q('في  البنك', { options: ['فرض', 'سنة', 'مباحة', 'مكروهة'] }), q('مخفي في البنك'), q('نسخة سابقة'), q('نسخة جديدة'),
      q('فِي البنك'), q('في بنك آخر'), q('نسخة سابقه')
    )
    const all = await show(s, id)
    expect(codesOf(all.items)).toEqual(['inBank', 'inBankHidden', 'inBank', 'inBank', 'similar', '', ''])
    expect(all).toMatchObject({ totals: { valid: 3, errors: 0, duplicates: 4, notes: 1 }, selected: 2, allInBank: false })
  })

  it('compares the questions of the file with earlier ones that have no other error', async () => {
    const s = await school(0)
    const id = await preview(s, q('أول', { answer: 'س' }), q('أول'), q('أول'), q('أَول'), q('أول', { options: ['1', '2', '3', '4'] }))
    expect(codesOf((await show(s, id)).items)).toEqual(['answerNotOneLetter', '', 'inFile', 'similar', 'similar'])
  })

  it('says when the same file was imported before into this bank (6.10)', async () => {
    const [s, other] = [await school(0), await school(0)]
    const data = file(Q, q('سؤال ثان'))
    const first = dataOf(await prepare(s, data)).previewId
    expect((await show(s, first)).importedBefore).toBeNull()
    dataOf(await confirm(admin(s), first))
    const again = await show(s, dataOf(await prepare(s, data)).previewId)
    expect(again).toMatchObject({ importedBefore: NOW, allInBank: true, selected: 0 })
    const elsewhere = dataOf(await prepare(other, data)).previewId
    expect(await show(other, elsewhere)).toMatchObject({ importedBefore: null, allInBank: false, selected: 2 })
  })
})

describe('the preview', () => {
  it('has 20 questions per page in the order of the file, with the other texts between them', async () => {
    const s = await school(0)
    const questions = Array.from({ length: 45 }, (_, i) => q(`سؤال رقم ${i + 1}`, i % 10 === 0 ? { answer: 'س' } : {}))
    // Two texts that belong to no question: before the first one, and before number 21
    questions.splice(20, 0, 'الفصل الثاني')
    const id = await preview(s, 'الفصل الأول', ...questions)
    const pages = await Promise.all(['1', '2', '3', '999999999'].map((page) => show(s, id, { page })))
    const numbers = pages.map(({ items }) => items.map((item) => (item.kind === 'other' ? item.text : item.number)))
    expect(numbers).toEqual([
      ['الفصل الأول', ...Array.from({ length: 20 }, (_, i) => i + 1)],
      ['الفصل الثاني', ...Array.from({ length: 20 }, (_, i) => i + 21)],
      [41, 42, 43, 44, 45],
      [41, 42, 43, 44, 45],
    ])
    expect(pages.map(({ page, pages: all }) => [page, all])).toEqual([[1, 3], [2, 3], [3, 3], [3, 3]])
    const wrong = await show(s, id, { filter: 'errors' })
    expect(wrong.items.map((item) => item.kind === 'question' && item.number)).toEqual([1, 11, 21, 31, 41])
    expect(wrong).toMatchObject({ pages: 1, totals: { valid: 40, errors: 5 }, selected: 40 })
    expect((await show(s, id, { filter: 'valid', page: '2' })).items).toHaveLength(20)
    expect((await show(s, id, { filter: 'duplicates' })).items).toEqual([])
    expect((await show(s, id, { filter: 'x', page: '-1' })).items).toHaveLength(21)
  })

  it('is not one endless page when somebody uploads a book instead of questions', async () => {
    const s = await school(0)
    const texts = Array.from({ length: 1000 }, (_, i) => `فقرة رقم ${i + 1}`)
    const id = await preview(s, ...texts, q('سؤال'))
    const { pages } = await show(s, id)
    const all = []
    for (let page = 1; page <= pages; page++) all.push((await show(s, id, { page: String(page) })).items)
    expect(Math.max(...all.map((items) => items.length))).toBeLessThanOrEqual(100)
    expect(all.flat().map((item) => item.text)).toEqual([...texts, 'سؤال'])
  })

  it('opens only for the admin who uploaded the file', async () => {
    const s = await school(0)
    const id = await preview(s, Q)
    for (const other of [await user('ADMIN'), s.teacher]) expect(await getPreview({ id: other }, id, { page: 1 })).toBeNull()
    expect(await getPreview({ id: s.admin }, randomUUID(), { page: 1 })).toBeNull()
  })
})

describe('importQuestions', () => {
  it('saves the chosen questions exactly, with one entry, and deletes the preview (6.6, 6.7)', async () => {
    const s = await school(0)
    const id = await preview(
      s, q('مَا حُكْمُ «النِّيَّةِ»؟ \\ " % {1}', { answer: 'د', difficulty: 'صعب' }), q('ثان'), q('ثَان'), q('خطأ', { answer: 'س' }), q('ثالث')
    )
    // Without number 2, with the similar number 3. Number 4 has an error, so nobody can choose it
    const { data, entries } = await entriesOf(async () => dataOf(await confirm(admin(s), id, [2, 3, 4])))
    expect(data).toEqual({ imported: 3, skipped: 0 })
    const details = { subjectId: s.subjectId, importId: id, count: 3 }
    expect(entries).toEqual([{ userId: s.admin, action: 'questions_imported', details }])
    const saved = await db.question.findMany({ where: { importId: id }, orderBy: { importNumber: 'asc' } })
    expect(saved.map(({ importNumber }) => importNumber)).toEqual([1, 3, 5])
    expect(saved[0]).toMatchObject({ subjectId: s.subjectId, version: 1, addedById: s.admin, createdAt: NOW, hiddenAt: null })
    const first = (await loadVersion(db, saved[0].id))!
    expect(first).toMatchObject({
      text: 'مَا حُكْمُ «النِّيَّةِ»؟ \\ " % {1}', options: ['سنة', 'فرض', 'مكروهة', 'مباحة'], difficulty: 'HARD',
    })
    expect(first.optionKeys.toSorted()).toEqual([1, 2, 3, 4])
    expect(first.optionKeys.indexOf(first.correctKey)).toBe(3)
    expect(await db.importPreview.count({ where: { id } })).toBe(0)
    expect(await findImports(db, s.subjectId)).toEqual([
      { id, fileName: 'أسئلة الفقه.docx', createdAt: NOW, count: 3, admin: expect.stringMatching(/^ADMIN/), visible: 3 },
    ])
    // The keys are those of a question that somebody writes
    const twin = { ...content('ثالث', { options: ['فرض', 'سنة', 'مكروهة', 'مباحة'] }) }
    const input = { id: randomUUID(), subjectId: s.subjectId, content: twin, addAnyway: true }
    expect(resultOf(await createQuestion(admin(s), input))).toBe('duplicate')
  })

  it('imports once when it is confirmed several times at once, and later again', async () => {
    const s = await school(0)
    const id = await preview(s, Q, q('ثان'))
    const { data, entries } = await entriesOf(() => Promise.all(Array.from({ length: 4 }, () => confirm(admin(s), id))))
    expect(data.map(dataOf)).toEqual(Array.from({ length: 4 }, () => ({ imported: 2, skipped: 0 })))
    expect(entries).toHaveLength(1)
    expect(dataOf(await bankUnchanged(() => confirm(admin(s), id)))).toEqual({ imported: 2, skipped: 0 })
    expect(await db.question.count({ where: { subjectId: s.subjectId } })).toBe(2)
  })

  it('leaves out and counts what entered the bank in the meantime (6.9), also when it is everything', async () => {
    const s = await school(0)
    const data = file(Q, q('ثان'))
    const [first, second] = [dataOf(await prepare(s, data)).previewId, dataOf(await prepare(s, data)).previewId]
    const more = await preview(s, Q, q('ثان'), q('ثالث'))
    // The same file twice at the same moment: every question enters once
    const both = (await Promise.all([confirm(admin(s), first), confirm(admin(s), second)])).map(dataOf)
    expect(both.sort((a, b) => a.imported - b.imported)).toEqual([{ imported: 0, skipped: 2 }, { imported: 2, skipped: 0 }])
    const left = (await db.importPreview.findFirstOrThrow({ where: { id: { in: [first, second] } } })).id
    expect(dataOf(await bankUnchanged(() => confirm(admin(s), left)))).toEqual({ imported: 0, skipped: 2 })
    expect(dataOf(await confirm(admin(s), more))).toEqual({ imported: 1, skipped: 2 })
    expect(await db.question.count({ where: { subjectId: s.subjectId } })).toBe(3)
  })

  it('saves all or nothing', async () => {
    const s = await school(0)
    const id = await preview(s, Q, q('ثان'))
    await bankUnchanged(() => expect(confirm({ ...admin(s), ipAddress: '\0' }, id)).rejects.toThrow())
    // Nothing is chosen
    expect(resultOf(await bankUnchanged(() => confirm(admin(s), id, [1, 2])))).toBe('academics.staleData')
    expect(dataOf(await confirm(admin(s), id))).toEqual({ imported: 2, skipped: 0 })
  })

  it('refuses everybody except the admin who uploaded the file (14.1)', async () => {
    const s = await school(1)
    const id = await preview(s, Q)
    const done = await preview(s, q('ثان'))
    dataOf(await confirm(admin(s), done))
    const other = as(await user('ADMIN'), 'ADMIN', NOW)
    await bankUnchanged(async () => {
      for (const previewId of [id, done]) {
        expect(resultOf(await confirm(as(s.teacher, 'TEACHER', NOW), previewId))).toBe('auth.actionForbidden')
        expect(resultOf(await confirm(as(s.students[0], 'STUDENT', NOW), previewId))).toBe('auth.actionForbidden')
        expect(resultOf(await confirm(other, previewId))).toBe('academics.staleData')
      }
      expect(resultOf(await confirm(admin(s), randomUUID()))).toBe('academics.staleData')
    })
  })
})

describe('hideImport', () => {
  it('hides the visible questions of one import, once (6.13)', async () => {
    const s = await school(1)
    const [id, other] = [await preview(s, Q, q('ثان'), q('ثالث')), await preview(s, q('رابع'))]
    for (const one of [id, other]) dataOf(await confirm(admin(s), one))
    const [{ id: hidden }] = await db.question.findMany({ where: { importId: id }, take: 1 })
    await db.question.update({ where: { id: hidden }, data: { hiddenAt: T('11-01T08:00') } })
    const hide = (ctx: ChangeContext, importId = id) => hideImport(ctx, { importId })
    await bankUnchanged(async () => {
      expect(resultOf(await hide(as(s.teacher, 'TEACHER', NOW)))).toBe('auth.actionForbidden')
      expect(resultOf(await hide(as(s.students[0], 'STUDENT', NOW)))).toBe('auth.actionForbidden')
      expect(resultOf(await hide(admin(s), randomUUID()))).toBe('academics.staleData')
      await expect(hide({ ...admin(s), ipAddress: '\0' })).rejects.toThrow()
    })
    const colleague = as(await user('ADMIN'), 'ADMIN', NOW)
    const { data, entries } = await entriesOf(async () => (await Promise.all([hide(admin(s)), hide(colleague)])).map(dataOf))
    expect(data.map((answer) => answer.hidden).sort()).toEqual([0, 2])
    expect(entries).toMatchObject([
      { action: 'questions_import_hidden', details: { subjectId: s.subjectId, importId: id, count: 2 } },
    ])
    expect(await db.question.findUnique({ where: { id: hidden } })).toMatchObject({ hiddenAt: T('11-01T08:00') })
    expect((await findImports(db, s.subjectId)).map(({ visible }) => visible).sort()).toEqual([0, 1])
  })
})

it('deletes previews after 23 hours, and no other one (6.12)', async () => {
  const s = await school(0)
  const at = async (now: Date) => dataOf(await prepare(s, file(Q), s.admin, now)).previewId
  await deleteOldPreviews(new Date('2100-01-01'))
  await at(T('11-19T09:59'))
  const kept = [await at(T('11-19T10:00')), await at(NOW)]
  expect(await deleteOldPreviews(NOW)).toBe(1)
  expect((await db.importPreview.findMany()).map(({ id }) => id).sort()).toEqual(kept.sort())
})

it('no entry has a text, an answer or the name of the file (12.7)', async () => {
  const s = await school(0)
  const id = await preview(s, q('نصسريجدا'))
  dataOf(await confirm(admin(s), id))
  dataOf(await hideImport(admin(s), { importId: id }))
  const entries = (await db.auditLog.findMany()).filter(({ details }) => JSON.stringify(details).includes(id))
  expect(entries).toHaveLength(2)
  expect(JSON.stringify(entries)).not.toMatch(/نصسريجدا|أسئلة الفقه|docx|EASY/)
})

describe('the actions', () => {
  beforeEach(() => {
    clearCookies()
    vi.mocked(refresh).mockClear()
  })

  it('import and hide for admin, and the preview page stays until the answer is read', async () => {
    const s = await school(0)
    await logIn(s.admin)
    const id = await preview(s, Q)
    expect(await importQuestionsAction({ previewId: id, changed: [] })).toEqual({ success: true, data: { imported: 1, skipped: 0 } })
    expect(refresh).not.toHaveBeenCalled()
    expect(await hideImportAction({ importId: id })).toEqual({ success: true, data: { hidden: 1 } })
    expect(refresh).toHaveBeenCalledOnce()
  })

  it('refuse everybody else, and input that no form sends', async () => {
    const s = await school(1)
    const id = await preview(s, Q)
    const calls = [
      (extra = {}) => importQuestionsAction({ previewId: id, changed: [], ...extra }),
      (extra = {}) => hideImportAction({ importId: id, ...extra }),
    ]
    await bankUnchanged(async () => {
      for (const call of calls) {
        clearCookies()
        expect(await redirectOf(call)).toBe('/login')
        for (const who of [s.teacher, s.students[0]]) {
          await logIn(who)
          expect(await call()).toEqual({ success: false, error: 'auth.actionForbidden' })
          expect(await call({ x: 1 })).toEqual({ success: false, error: 'auth.actionForbidden' })
        }
        await logInAs('ADMIN')
        expect(resultOf(await call())).toBe('academics.staleData') // Not the own preview, and no import
        for (const extra of [{ adminId: s.admin }, { previewId: 'x', importId: 'x' }]) {
          expect(resultOf(await call(extra))).toBe('academics.staleData')
        }
      }
      await logIn(s.admin)
      for (const changed of [undefined, [0], [5001], ['1'], [1.5], Array(5001).fill(1)]) {
        expect(resultOf(await calls[0]({ changed }))).toBe('academics.staleData')
      }
    })
    expect(refresh).not.toHaveBeenCalled()
  })
})
