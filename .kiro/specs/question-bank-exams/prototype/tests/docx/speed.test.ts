import { appendFileSync } from 'node:fs'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import mammoth from 'mammoth'
import { it } from 'vitest'
import { questionKeys } from '@/lib/question-bank/text'
import { parseQuestions } from '@/lib/question-import/parse-questions'
import { readDocx } from '@/lib/question-import/read-docx'
import { documentXml, makeDocx, p, r } from './make-docx'

const say = (x: string) => appendFileSync('measurements.txt', `${x}\n`)
/** Runs of three words, as Word splits them after spelling checks */
const line = (text: string) => p(text.split(' ').reduce<string[]>((a, w, i) => { if (i % 3) a[a.length - 1] += ` ${w}`; else a.push((i ? ' ' : '') + w); return a }, []).map((x) => r(x)).join(''))
const LONG = 'قَالَ رَسُولُ اللَّهِ ﷺ إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى'
const make = (n: number) => Array.from({ length: n }, (_, i) => [`${i + 1}. ${LONG} فما حكم المسألة رقم ${i}؟`,
  `أ) سنة مؤكدة عند جمهور الفقهاء ${i}`, `ب) فرض عين على كل مسلم ${i}`, `ج) مكروهة كراهة تنزيه ${i}`, `د) مباحة ${i}`, 'الإجابة: ب', 'الصعوبة: سهل', ''].map(line).join('')).join('')

it('5,000 questions', async () => {
  const body = make(5000), file = makeDocx(body)
  say(`file ${(file.length / 1048576).toFixed(1)} MB, document.xml ${(Buffer.byteLength(documentXml(body)) / 1048576).toFixed(0)} MB`)
  for (let round = 0; round < 3; round++) {
    const delay = monitorEventLoopDelay({ resolution: 1 }); delay.enable()
    const rss = process.memoryUsage().rss, a = performance.now()
    const read = await readDocx(file)
    const b = performance.now()
    if (!read.success) throw new Error(read.error)
    const items = await parseQuestions(read.data)
    const c = performance.now()
    for (const q of items) if (q.kind === 'question') questionKeys({ text: q.text, options: q.options.map((o) => o.text) })
    const d = performance.now()
    await new Promise((x) => setTimeout(x, 5)); delay.disable()
    say(`round ${round}: read ${(b - a).toFixed(0)} ms, parse ${(c - b).toFixed(0)} ms, keys ${(d - c).toFixed(0)} ms, questions ${items.length}, errors ${items.filter((i) => i.kind === 'question' && i.problems.length).length}, longest block ${(delay.max / 1e6).toFixed(0)} ms, p99 ${(delay.percentile(99) / 1e6).toFixed(1)} ms, memory +${((process.memoryUsage().rss - rss) / 1048576).toFixed(0)} MB`)
  }
  const a = performance.now()
  const html = await mammoth.convertToHtml({ buffer: file })
  say(`mammoth: ${(performance.now() - a).toFixed(0)} ms, ${html.value.length} characters`)
}, 120_000)
