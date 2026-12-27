import { expect, it } from 'vitest'
import { getPreview, importQuestions, prepareImport } from '@/lib/question-import'
import { makeDocx, p, r } from '../../unit/question-import/make-docx'
import { as, school, T } from '../exams/world'
import { dataOf } from '../question-bank/bank'

const NOW = T('11-20T09:00')
/** Runs of three words, as Word splits them */
const line = (text: string) => p((text.match(/(?:\S+\s*){1,3}/g) ?? []).map((words) => r(words)).join(''))
const LONG = 'قَالَ الْمُؤَلِّفُ فِي أَوَّلِ الْكِتَابِ إِنَّ الْمَسْأَلَةَ فِيهَا أَقْوَالٌ كَثِيرَةٌ عِنْدَ أَهْلِ الْعِلْمِ'

it('shows the preview of 5,000 questions, and saves them, within 30 seconds each (6.11)', { timeout: 90_000 }, async () => {
  const s = await school(0)
  const body = Array.from({ length: 5000 }, (_, i) =>
    [
      `${i + 1}. ${LONG} فما حكم المسألة رقم ${i}؟`, `أ) سنة مؤكدة عند جمهور الفقهاء ${i}`, `ب) فرض عين على كل مسلم ${i}`,
      `ج) مكروهة كراهة تنزيه ${i}`, `د) مباحة ${i}`, 'الإجابة: ب', 'الصعوبة: سهل', '',
    ].map(line).join('')
  ).join('')
  const file = makeDocx(body)
  const time = async <R>(run: () => Promise<R>) => {
    const start = performance.now()
    return [await run(), performance.now() - start] as const
  }
  const prepare = () => prepareImport({ id: s.admin }, { subjectId: s.subjectId, fileName: 'x.docx', file }, NOW)

  const [first, prepared] = await time(prepare)
  const { previewId } = dataOf(first)
  const [page, opened] = await time(() => getPreview({ id: s.admin }, previewId, { page: 250 }))
  const [saved, imported] = await time(() => importQuestions(as(s.admin, 'ADMIN', NOW), { previewId, changed: [] }))
  const [second, preparedAgain] = await time(prepare)
  console.info(`ms: preview ${prepared | 0}, page ${opened | 0}, import ${imported | 0}, same file ${preparedAgain | 0}`)
  expect(page).toMatchObject({ pages: 250, selected: 5000 })
  expect(dataOf(saved)).toEqual({ imported: 5000, skipped: 0 })
  expect(await getPreview({ id: s.admin }, dataOf(second).previewId, { page: 1 })).toMatchObject({ allInBank: true, importedBefore: NOW })
  expect(Math.max(prepared, preparedAgain)).toBeLessThan(30_000)
  // Prisma ends a transaction after 10 seconds, so much less than the 30 seconds of 6.11
  expect(imported).toBeLessThan(5_000)
  expect(opened).toBeLessThan(2_000)
})
