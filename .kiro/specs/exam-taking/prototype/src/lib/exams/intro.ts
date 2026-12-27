import { randomUUID } from 'node:crypto'
import { fail, runChange, type ChangeContext } from '@/lib/academics/change'
import type { MessageKey } from '@/lib/i18n'
import { cleanText, isBlank, lengthOf, MAX_OPTION, MAX_TEXT } from '@/lib/question-bank/text'
import { log, open } from './operations'
import { answeredIntro } from './started'

/** Nothing here has a correct answer or points, so no function for exam questions accepts one of these, or the other way round */
export type IntroContent = { type: 'OPEN' | 'CHECKBOXES'; text: string; boxes: string[]; required: boolean }
/** `id`: the row that the page showed. Null: a new question, also a copied one (16.5) */
export type IntroInput = IntroContent & { id: string | null }

export function checkIntro(q: IntroContent): { ok: true; content: IntroContent } | { ok: false; error: MessageKey } {
  const text = cleanText(q.text), boxes = q.type === 'OPEN' ? [] : q.boxes.map(cleanText)
  if ([text, ...boxes].some((t) => t.includes('\0') || !t.isWellFormed()) || boxes.length > 10) return { ok: false, error: 'academics.staleData' }
  if (isBlank(text)) return { ok: false, error: 'questionBank.textRequired' }
  if (q.type === 'CHECKBOXES' && (boxes.length === 0 || boxes.some(isBlank))) return { ok: false, error: 'examIntro.boxRequired' }
  if (lengthOf(text) > MAX_TEXT || boxes.some((b) => lengthOf(b) > MAX_OPTION)) return { ok: false, error: 'questionBank.tooLong' }
  return { ok: true, content: { type: q.type, text, boxes, required: q.required } }
}

/** Saves the whole list in its order (16.1 to 16.7). `seen`: the rows that the page showed */
export const saveIntro = (ctx: ChangeContext, input: { examId: string; seen: string[]; questions: IntroInput[] }) =>
  runChange<{ ids: string[] }>(ctx, async (c) => {
    const { stop, x } = await open(c, input.examId, { adminOnly: true })
    if (stop) return stop
    if (input.questions.length > 10) return fail('examIntro.tooMany')
    const wanted: { id: string | null; content: IntroContent }[] = []
    for (const [i, q] of input.questions.entries()) {
      const checked = checkIntro(q)
      if (!checked.ok) return fail(checked.error, String(i))
      wanted.push({ id: q.id, content: checked.content })
    }
    const rows = await c.tx.examIntroQuestion.findMany({ where: { examId: x.exam.id, retiredAt: null }, orderBy: { position: 'asc' } })
    const ids = rows.map((r) => r.id)
    if (ids.join() !== input.seen.join()) return fail('academics.staleData')
    const kept = wanted.map((w) => w.id).filter((id) => id !== null)
    if (new Set(kept).size !== kept.length || kept.some((id) => !ids.includes(id))) return fail('academics.staleData')

    const same = (r: (typeof rows)[number], q: IntroContent) =>
      r.type === q.type && r.text === q.text && r.required === q.required && r.boxes.length === q.boxes.length && r.boxes.every((b, i) => b === q.boxes[i])
    const unchanged = new Set(wanted.filter((w) => w.id && same(rows.find((r) => r.id === w.id)!, w.content)).map((w) => w.id!))
    if (unchanged.size === rows.length && wanted.length === rows.length && kept.join() === ids.join()) return { success: true, data: { ids } } // 15.3

    // An edit is a new row. The old one stays only when a student answered it (16.7)
    const old = ids.filter((id) => !unchanged.has(id))
    const answered = await answeredIntro(c.tx, old)
    await c.tx.examIntroQuestion.updateMany({ where: { id: { in: [...answered] } }, data: { retiredAt: c.now } })
    await c.tx.examIntroQuestion.deleteMany({ where: { id: { in: old.filter((id) => !answered.has(id)) } } })
    const now: string[] = []
    for (const [position, w] of wanted.entries()) {
      if (w.id && unchanged.has(w.id)) {
        await c.tx.examIntroQuestion.update({ where: { id: w.id }, data: { position } })
        now.push(w.id)
        continue
      }
      const seriesId = rows.find((r) => r.id === w.id)?.seriesId ?? randomUUID()
      now.push((await c.tx.examIntroQuestion.create({ data: { examId: x.exam.id, seriesId, position, ...w.content, createdAt: c.now } })).id)
    }
    await log(c, 'exam_intro_changed', x.exam, { old: ids, new: now })
    return { success: true, data: { ids: now } }
  }, null)
