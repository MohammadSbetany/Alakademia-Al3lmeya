import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { lines, makeDocx, t as emptyLine } from '../tests/unit/question-import/make-docx'
import { visit } from './gw'

export const QUESTIONS = [
  ['ما حكم النية في الوضوء عند جمهور الفقهاء؟', 'سنة', 'فرض', 'مكروهة', 'مباحة', 'سهل'],
  ['ما أول أركان الإسلام؟', 'الصلاة', 'الشهادتان', 'الزكاة', 'الحج', 'سهل'],
  ['كم عدد ركعات صلاة الفجر المفروضة؟', 'ثلاث', 'ركعتان', 'أربع', 'ركعة', 'سهل'],
  ['في أي شهر يجب الصيام على المسلمين؟', 'شعبان', 'رمضان', 'شوال', 'رجب', 'متوسط'],
  ['ما الذي يُبطل الوضوء من الآتي؟', 'الأكل', 'النوم المستغرق', 'الكلام', 'المشي', 'متوسط'],
  ['كم عدد الصلوات المفروضة في اليوم والليلة؟', 'ثلاث', 'خمس', 'أربع', 'ست', 'صعب'],
  ['ما حكم صلاة الجمعة على الرجل المقيم؟', 'سنة', 'فرض عين', 'مباحة', 'فرض كفاية', 'صعب'],
] as const

const body = QUESTIONS.map(([text, a, b, c, d, level]) => lines([text, `أ) ${a}`, `ب) ${b}`, `ج) ${c}`, `د) ${d}`, 'الإجابة: ب', `الصعوبة: ${level}`].join('\n')))
// One with a mistake: no answer line
body.push(lines(['سؤال بلا إجابة لفحص المراجعة؟', 'أ) الأول', 'ب) الثاني', 'ج) الثالث', 'د) الرابع'].join('\n')))
const docx = join(import.meta.dirname, 'أسئلة الفقه.docx')
writeFileSync(docx, makeDocx(body.join(emptyLine(''))))

if (import.meta.main) await visit('admin', async (r) => {
  await r.click('بنك الأسئلة')
  await r.dump('admin bank list', 600)
  await r.click('الفقه')
  await r.dump('admin bank of fiqh', 1000)
  await r.controls(r.main())
  await r.click('استيراد من Word')
  await r.dump('import page', 2500)
  await r.controls(r.main())
  await r.shot('a18-import-page')
})
