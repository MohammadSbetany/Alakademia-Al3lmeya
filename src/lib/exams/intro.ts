import { randomUUID } from 'node:crypto'
import { fail, runChange, type Op } from '@/lib/academics/change'
import { answeredIntro } from '@/lib/db/queries/exam-attempts'
import { insertIntro, introQuestions, moveIntro, removeIntro } from '@/lib/db/queries/exam-intro'
import { logExam, openExam } from './access'
import { checkIntro, MAX_INTRO, type IntroContent } from './intro-rules'

/** `id`: the row that the page showed. Null: a new question, also one that was copied from another exam (16.5) */
export type IntroInput = IntroContent & { id: string | null }

const sameContent = (a: IntroContent, b: IntroContent) =>
  a.type === b.type && a.text === b.text && a.required === b.required && a.boxes.join('\0') === b.boxes.join('\0')

/**
 * Saves the whole list in its order (16.1 to 16.7). `seen`: the rows that the page showed.
 * After the first start there is no warning: the change is only for later starts.
 */
export const saveIntro: Op<{ examId: string; seen: string[]; questions: IntroInput[] }, { ids: string[] }> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const opened = await openExam(c, input.examId, { adminOnly: true })
    if (opened.stop) return opened.stop
    const { exam } = opened.x
    if (input.questions.length > MAX_INTRO) return fail('examIntro.tooMany')
    const wanted: { id: string | null; content: IntroContent }[] = []
    for (const [i, { id, ...question }] of input.questions.entries()) {
      const checked = checkIntro(question)
      if (!checked.ok) return fail(checked.error, String(i))
      wanted.push({ id, content: checked.content })
    }

    const rows = new Map((await introQuestions(c.tx, exam.id)).map((row) => [row.id, row]))
    const old = [...rows.keys()]
    const kept = wanted.flatMap(({ id }) => id ?? [])
    const oldPage = old.join() !== input.seen.join() || new Set(kept).size < kept.length || kept.some((id) => !rows.has(id))
    if (oldPage) return fail('academics.staleData')

    const unchanged = new Set(wanted.flatMap(({ id, content }) => (id && sameContent(rows.get(id)!, content) ? id : [])))
    if (unchanged.size === wanted.length && kept.join() === old.join()) return { success: true, data: { ids: old } } // 15.3

    // A row never changes its content, so an edit is a new row of the same series
    const gone = old.filter((id) => !unchanged.has(id))
    await removeIntro(c.tx, gone, await answeredIntro(c.tx, gone), c.now)
    const ids: string[] = []
    for (const [position, { id, content }] of wanted.entries()) {
      if (id && unchanged.has(id)) {
        await moveIntro(c.tx, id, position)
        ids.push(id)
      } else {
        const seriesId = (id && rows.get(id)?.seriesId) || randomUUID()
        ids.push(await insertIntro(c.tx, { ...content, examId: exam.id, seriesId, position, createdAt: c.now }))
      }
    }
    await logExam(c, 'exam_intro_changed', exam, { old, new: ids }) // 16.9: never a text
    return { success: true, data: { ids } }
  }, null)
