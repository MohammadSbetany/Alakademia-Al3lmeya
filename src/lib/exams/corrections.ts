import { DONE, fail, runChange, type ChangeContext, type Confirmed, type Op } from '@/lib/academics/change'
import { examRows, insertRows, saveRow } from '@/lib/db/queries/exam-questions'
import { loadVersion, nextVersion, writeVersion } from '@/lib/db/queries/question-versions'
import {
  checkContent, keepKeys, sameContent, sameTexts, store, type ContentInput, type StoredContent,
} from '@/lib/question-bank/content'
import { addToBank, runSave, saveInBank } from '@/lib/question-bank/operations'
import type { SaveOutcome } from '@/lib/question-bank/outcome'
import { contentWarnings, openExam, stopFor } from './access'
import { idsOf, logContent, newRows } from './questions'

// New and corrected questions inside an exam: the bank and the exam change together, or not at all

type Save<I, T> = (ctx: ChangeContext, input: I) => Promise<SaveOutcome<T>>
type NewQuestion = { examId: string; id: string; content: ContentInput; addAnyway: boolean } & Confirmed

/** 8.5 */
export const addNewQuestion: Save<NewQuestion, { added: number }> = (ctx, input) =>
  runSave(ctx, async (c) => {
    const opened = await openExam(c, input.examId)
    if (opened.stop) return opened.stop
    const checked = checkContent(input.content)
    if (!checked.ok) return fail(checked.error)
    const inBank = await addToBank(c, opened.x.subjectId, input.id, checked.content, input.addAnyway)
    if (!inBank.success) return inBank
    const rows = await newRows(c, opened.x, [{ questionId: input.id, points: '1' }])
    if (!rows.success) return rows
    if (rows.data.length === 0) return { success: true, data: { added: 0 } } // Sent twice
    const groups = contentWarnings(opened.x)
    const stop = stopFor(c, groups, input.confirmed) // It takes the question out of the bank again
    if (stop) return stop
    await insertRows(c.tx, input.examId, rows.data, c.now)
    await logContent(c, opened.x, { added: idsOf(rows.data) }, groups)
    return { success: true, data: { added: 1 } }
  })

type Row = { examId: string; examQuestionId: string; /** The version in the exam that the page showed */ seenVersion: number }

/** 8.9: takes the version of the bank. After the first start only a correction changes a question (10.4) */
export const refreshQuestion: Op<Row & Confirmed> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const opened = await openExam(c, input.examId)
    if (opened.stop) return opened.stop
    const row = (await examRows(c.tx, input.examId)).find(({ id }) => id === input.examQuestionId)
    if (row?.state !== 'IN') return fail('academics.staleData')
    const version = (await loadVersion(c.tx, row.questionId))!.version
    if (version === row.version) return DONE
    if (row.version !== input.seenVersion) return fail('academics.staleData')
    if (opened.x.started && c.role === 'ADMIN') return fail('academics.staleData')
    const groups = contentWarnings(opened.x)
    const stop = stopFor(c, groups, input.confirmed) // A teacher after the first start gets the text of 1.3
    if (stop) return stop
    await saveRow(c.tx, row.id, { version })
    await logContent(c, opened.x, { updated: [{ questionId: row.questionId, old: row.version, new: version }] }, groups)
    return DONE
  }, null)

/** The same for a reader. sameContent() compares the keys of the options, and these can differ for the same text */
const looksTheSame = (a: StoredContent, b: StoredContent) =>
  sameTexts(a, b) && a.difficulty === b.difficulty && a.optionKeys.indexOf(a.correctKey) === b.optionKeys.indexOf(b.correctKey)

type Correction = Row & {
  content: ContentInput
  /** Null: only in this exam (10.4). Otherwise also in the bank, whose version with this number the user has seen */
  bankVersion: number | null
  addAnyway: boolean
} & Confirmed

/** 8.10 before the first start: always also in the bank. 10.4 afterwards. Other exams never change (§5) */
export const correctQuestion: Save<Correction, { version: number }> = (ctx, input) =>
  runSave(ctx, async (c) => {
    const opened = await openExam(c, input.examId)
    if (opened.stop) return opened.stop
    const { exam, subjectId, started } = opened.x
    const row = (await examRows(c.tx, exam.id)).find(({ id }) => id === input.examQuestionId)
    if (row?.state !== 'IN') return fail('academics.staleData')
    const checked = checkContent(input.content)
    if (!checked.ok) return fail(checked.error)
    const old = (await loadVersion(c.tx, row.questionId, row.version))!
    // The keys come from the version of this exam, because the answers of its students have them (10.6)
    const wanted = store(checked.content, keepKeys(old, checked.content.options))
    if (sameContent(old, wanted)) return { success: true, data: { version: row.version } } // 15.3, or sent twice
    if (row.version !== input.seenVersion) return { success: false, reason: 'changed', question: old }

    const bank = (await loadVersion(c.tx, row.questionId))!
    const inBank = looksTheSame(bank, wanted) // The bank was corrected first
    const toBank = !inBank && (!started || input.bankVersion !== null)
    if (toBank && bank.version !== (input.bankVersion ?? input.seenVersion)) {
      return { success: false, reason: 'changedInBank', question: bank }
    }
    const groups = contentWarnings(opened.x)
    const stop = stopFor(c, groups, input.confirmed)
    if (stop) return stop

    let { version } = bank
    if (toBank) {
      const saved = await saveInBank(c, subjectId, bank, wanted, input.addAnyway)
      if (!saved.success) return saved
      version = saved.data.version
    } else if (!inBank || (started && bank.optionKeys.join() !== wanted.optionKeys.join())) {
      version = await nextVersion(c.tx, row.questionId)
      await writeVersion(c, row.questionId, version, wanted, exam.id)
    }
    // Students see a sign only for a new text, never for a new correct answer (exam-taking 8.5)
    await saveRow(c.tx, row.id, { version, ...(started && !sameTexts(old, wanted) && { textCorrectedAt: c.now }) })
    const change = [{ questionId: row.questionId, old: row.version, new: version }]
    await logContent(c, opened.x, { [started ? 'corrected' : 'updated']: change }, groups)
    return { success: true, data: { version } }
  })
