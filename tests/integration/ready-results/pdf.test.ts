import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_OPTION, MAX_TEXT } from '@/lib/question-bank'
import { answersData, type AnswersFacts } from '@/lib/ready-results/answers'
import { answersPdf, AnswersTooLong } from '@/lib/ready-results/answers-pdf'
import { packed, readPdf } from './helpers/pdf'

const { programs } = vi.hoisted(() => ({ programs: { file: '', maxMs: 0, started: [] as { options: object; pid?: number }[] } }))
vi.mock('node:child_process', async (original) => {
  const real = await original<typeof import('node:child_process')>()
  const spawn = (command: string, [file]: string[], options: import('node:child_process').SpawnOptions) => {
    const program = real.spawn(command, [programs.file || file], { ...options, timeout: programs.maxMs || options.timeout })
    programs.started.push({ options, pid: program.pid })
    return program
  }
  return { ...real, spawn }
})
const folder = mkdtempSync(join(tmpdir(), 'answers-'))
afterAll(() => rmSync(folder, { recursive: true }))
afterEach(() => { Object.assign(programs, { file: '', maxMs: 0, started: [] }) })
/** This program runs in place of the real one */
function useProgram(code: string) {
  programs.file = join(folder, 'program.mjs')
  writeFileSync(programs.file, code)
}
const isRunning = (pid: number) => { try { return process.kill(pid, 0) } catch { return false } }

const words = { academy: 'الأكاديمية', correct: 'الإجابة الصحيحة:', page: 'صفحة {number} من {count}', letters: ['أ', 'ب', 'ج', 'د'] }
type Question = AnswersFacts['questions'][number]
const question = (text: string, options = ['نعم', 'لا', 'ربما', 'غير ذلك'], correct = 0): Question => ({ text, options, correct })
const facts = (questions: Question[], own: Partial<AnswersFacts> = {}) =>
  answersData({ title: 'إجابات امتحان نصفي', facts: [['المادة', 'الفقه']], note: null, day: '2027-05-20', questions, ...own }, words)
async function fileOf(data: ReturnType<typeof facts>) {
  const made = await answersPdf(data)
  if (made === 'BUSY' || !('bytes' in made)) throw new Error(JSON.stringify(made))
  return made.bytes
}
const pdfOf = async (questions: Question[], own?: Partial<AnswersFacts>) => readPdf(await fileOf(facts(questions, own)))

const WORDS = 'وقال أهل العلم في هذه المسألة إن الراجح ما دل عليه الدليل الصحيح '
const VERSES = '﴿قُلْ هُوَ ٱللَّهُ أَحَدٌ ۝١ ٱللَّهُ ٱلصَّمَدُ ۝٢ لَمْ يَلِدْ وَلَمْ يُولَدْ ۝٣ وَلَمْ يَكُن لَّهُۥ كُفُوًا أَحَدُۢ ۝٤﴾ '
/** A text of this length, with a mark at its end that shows whether the end is there */
const fill = (length: number, mark: string, from = WORDS) => `${from.repeat(Math.ceil(length / from.length)).slice(0, length - mark.length - 1)} ${mark}`
/** 200 questions with four options each. Their marks: Q0Z, and O0x1Z for the second option */
const many = (text: number, option: number, from?: string) => Array.from({ length: 200 }, (_, i) =>
  question(fill(text, `Q${i}Z`, from), [0, 1, 2, 3].map((o) => fill(option, `O${i}x${o}Z`, from)), i % 4))

describe('the file', () => {
  it('is an A4 file with its fonts, page numbers and no person in its properties (4.4, 4.5)', async () => {
    const bytes = await fileOf(facts(many(200, 60).slice(0, 12), { note: 'قد يختلف' }))
    const { pages, sizes, info, outside } = await readPdf(bytes)
    expect(pages.length).toBeGreaterThan(1)
    expect(new Set(sizes)).toEqual(new Set(['595x842']))
    expect(outside).toEqual([])
    expect(packed(pages[0])).toContain(`صفحة1من${pages.length}`)
    expect(packed(pages.at(-1)!)).toContain(`صفحة${pages.length}من${pages.length}`)
    expect(Object.keys(info).filter((key) => /author|subject|keyword/i.test(key))).toEqual([])
    // PDF/A-2u has every font inside. Each one is only the part that is used
    const raw = Buffer.from(bytes).toString('latin1')
    expect(raw).toMatch(/pdfaid:part>2<\/pdfaid:part>.*pdfaid:conformance>U</s)
  })

  it('takes texts as texts, never as commands of Typst', async () => {
    const options = ['#pagebreak()', '= T', '$x^2$ \\u{41} @a', '//c /* d */']
    const text = '#read("/etc/passwd") #import "@preview/a:0.1.0": * *b* _i_ `r` <b> #panic("x")'
    const { pages } = await pdfOf([question(text, options, 1)], { title: '#panic()', facts: [['#x', '*a* #eval("1+1")']], note: '#panic()' })
    const all = packed(pages.join(''))
    for (const part of [text, ...options, '*a* #eval("1+1")']) expect(all).toContain(packed(part))
    expect(pages).toHaveLength(1)
  })

  it('has no text outside of its place: long words, every kind of line end, many short lines (4.8)', async () => {
    const lines = (end: string) => `${Array.from({ length: 100 }, (_, i) => `L${i}`).join(end)} Z`
    const questions = [
      question(`${'أ'.repeat(1998)} Z`, [`${'ب'.repeat(498)} Y`, 'ب', 'ج', 'د']),
      question(`${'A'.repeat(1998)} Z`, [`${'a/b'.repeat(166)} Y`, `${'x='.repeat(249)} Y`, 'ج', 'د'], 1),
      question(`${'بَّ'.repeat(666)} Z`, [`${'W'.repeat(498)} Y`, 'ب', 'ج', 'د']),
      ...['\n', '\r', '\u2028', '\u000B'].map((end) => question(lines(end), ['Y', 'ب', 'ج', 'د'])),
    ]
    const { pages, outside } = await pdfOf(questions)
    expect(outside).toEqual([])
    const all = pages.join(' ')
    expect(all.match(/Z/g)).toHaveLength(7)
    expect(all.match(/Y/g)).toHaveLength(15) // Of 8 options, 7 are correct and there twice
    expect(all.match(/L99/g)).toHaveLength(4)
  })
})

describe('a sign without a shape (4.7)', () => {
  it('stops the file, with the number of its question, also for the last of 200', async () => {
    expect(await answersPdf(facts([question('سؤال'), question('سؤال 😀'), question('سؤال 中')]))).toEqual({ unknownSignIn: 2 })
    expect(await answersPdf(facts([question('سؤال'), question('سؤال', ['أ', 'ب', 'ج 中', 'د'])]))).toEqual({ unknownSignIn: 2 })
    const last = many(MAX_TEXT, MAX_OPTION, VERSES)
    last[199].options[3] = '\uE000'
    const start = performance.now()
    expect(await answersPdf(facts(last))).toEqual({ unknownSignIn: 200 })
    expect(performance.now() - start).toBeLessThan(25_000)
  }, 60_000)

  // The compiler itself crashed there, so admin only saw "try again", for ever
  it('is also found where a line ends: a mark that stands alone after a space', async () => {
    const wrong = `${WORDS.repeat(3)} \u0323`
    expect(await answersPdf(facts([question('سؤال'), question(wrong)]))).toEqual({ unknownSignIn: 2 })
    expect(await answersPdf(facts([question('سؤال'), question('سؤال', ['أ', 'ب', wrong, 'د'])]))).toEqual({ unknownSignIn: 2 })
    // Many different signs, so also a short form of the question has more than one line
    const many = Array.from({ length: 200 }, (_, i) => `ب${String.fromCodePoint(0x64B + (i % 8), 0x64B + (i >> 3) % 8)}`).join('')
    expect(await answersPdf(facts([question(`${many} \u0323`)]))).toEqual({ unknownSignIn: 1 })
    const { pages } = await pdfOf([question('Z')], { facts: [['الصفوف', wrong]] })
    expect(pages[0]).toContain('Z')
  })

  it('is left out of the name of a class, and no question is blamed for it', async () => {
    const { pages } = await pdfOf([question('سؤال')], { facts: [['الصفوف', 'الأولى ⭐ - رجال'], ['المادة', '⭐']] })
    expect(pages[0]).toContain('رجال')
    expect(pages[0]).not.toContain('⭐')
  })

  it('is no invisible sign of another program', async () => {
    const { pages } = await pdfOf([question('\uFEFFسؤال\u0002 Z\u00AD', ['\u200Fأ', 'ب\u200C', '\u2060ج', 'د\uFE0F'])])
    expect(pages[0]).toContain('Z')
  })
})

describe('200 questions (4.8, 4.9)', () => {
  it('are ready in time with the longest texts and very many line breaks', async () => {
    const start = performance.now()
    await fileOf(facts(many(MAX_TEXT, MAX_OPTION, 'هذا سطر قصير جدًا\n')))
    expect(performance.now() - start).toBeLessThan(15_000)
  }, 60_000)

  // The last one has 800,000 letters, all of the Quran. No exam is like this: it only must be complete before the program is stopped
  it.each([
    ['usual', 200, 60, undefined, 15_000], ['longest', MAX_TEXT, MAX_OPTION, undefined, 15_000], ['Quran', MAX_TEXT, MAX_OPTION, VERSES, 30_000],
  ] as const)(
    'are ready in time and complete: %s texts', async (name, text, option, from, limit) => {
      const start = performance.now()
      const bytes = await fileOf(facts(many(text, option, from)))
      const time = performance.now() - start
      expect(time).toBeLessThan(limit)

      const { pages, outside } = await readPdf(bytes)
      expect(outside).toEqual([])
      const found = new Map<string, number[]>()
      pages.forEach((page, at) => {
        for (const mark of packed(page).match(/(Q\d+|O\d+x\d)Z/g) ?? []) found.set(mark, [...(found.get(mark) ?? []), at])
      })
      for (let i = 0; i < 200; i++) {
        const places = [found.get(`Q${i}Z`), ...[0, 1, 2, 3].map((o) => found.get(`O${i}x${o}Z`))]
        // The correct option is there twice
        expect([i, places.map((all) => all?.length)]).toEqual([i, [1, ...[0, 1, 2, 3].map((o) => (o === i % 4 ? 2 : 1))]])
        if (name === 'usual') expect(new Set(places.flat()).size).toBe(1) // A question on one page
      }
    }, 90_000)
})

describe('the program', () => {
  it('leaves no memory in the site, also after six files', async () => {
    const before = process.memoryUsage().rss
    for (let i = 0; i < 6; i++) await fileOf(facts(many(200, 60)))
    expect((process.memoryUsage().rss - before) / 1e6).toBeLessThan(250) // In a thread of the site: about 95 MB for each
  }, 60_000)

  it('gets no environment, and nobody reads what it writes about an error', async () => {
    expect(process.env.HMAC_SECRET).toBeTruthy()
    // macOS adds one of its own
    useProgram('process.stdout.write(Object.keys(process.env).filter((name) => !name.startsWith("__CF")).join() || "nothing")')
    expect(Buffer.from(await fileOf(facts([question('سؤال')]))).toString()).toBe('nothing')
    expect(programs.started[0].options).toMatchObject({ env: {}, stdio: ['pipe', 'pipe', 'ignore'], killSignal: 'SIGKILL', timeout: 30_000 })
  })

  it.each([
    ['ends with an error', 'import { readFileSync } from "node:fs"; throw new Error(readFileSync(0, "utf8"))'],
    ['ends before it reads anything', 'process.exit(0)'],
    ['needs too much memory', 'process.stdout.write("%PDF"); process.kill(process.pid, "SIGUSR2")'],
    ['is stopped by the system', 'process.stdout.write("%PDF"); process.kill(process.pid, "SIGKILL")'],
    ['names no question', 'process.exitCode = 2'],
    ['never ends', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)'],
  ])('that %s is an error without any text of a question', async (name, code) => {
    useProgram(code)
    programs.maxMs = 1_500
    const error = await answersPdf(facts(many(MAX_TEXT, MAX_OPTION, 'سري '))).catch((e: Error) => e)
    expect(error).toBeInstanceOf(Error)
    // Admin learns that trying again does not help
    expect(error instanceof AnswersTooLong).toBe(/never ends|too much memory/.test(name))
    expect(`${error} ${(error as Error).stack} ${JSON.stringify(error)}`).not.toContain('سري')
    expect(isRunning(programs.started[0].pid!)).toBe(false)
    // The next one works
    Object.assign(programs, { file: '', maxMs: 0 })
    expect((await fileOf(facts([question('سؤال')]))).length).toBeGreaterThan(1000)
  })

  it('that cannot start is an ordinary error, also when the site has no free file handle', () => {
    const script = `
      import { closeSync, openSync } from 'node:fs'
      import { answersPdf } from ${JSON.stringify(resolve('src/lib/ready-results/answers-pdf.ts'))}
      process.on('uncaughtException', () => console.log('uncaught'))
      const data = { questions: [] }
      const open = []
      try { for (;;) open.push(openSync('/dev/null')) } catch {}
      const answers = await Promise.allSettled([answersPdf(data), answersPdf(data)])
      open.forEach((file) => closeSync(file))
      for (const answer of answers) console.log(answer.reason?.message)
      await new Promise((resolve) => setTimeout(resolve, 100))
      process.exit()`
    const node = [process.execPath, '--import', './scripts/register-ts.mjs', '--input-type=module', '-e', script]
    const output = execFileSync('/bin/sh', ['-c', 'ulimit -n 256; exec "$@"', 'sh', ...node], { encoding: 'utf8' })
    expect(output).toBe('The answers PDF could not be made\n'.repeat(2))
  })

  it('is stopped when strange texts need too much memory', async () => {
    // Each one is different, or the compiler makes it only once
    const strange = (start: string, length: number) => `${start}ب${'\u064E'.repeat(length - start.length - 1)}`
    const questions = Array.from({ length: 200 }, (_, i) =>
      question(strange(`${i}`, MAX_TEXT), [1, 2, 3, 4].map((o) => strange(`${i} ${o}`, MAX_OPTION))))
    const made = await answersPdf(facts(questions)).catch((error: Error) => error)
    expect(made).toBeInstanceOf(AnswersTooLong)
    expect((made as Error).message).toBe('The answers PDF could not be made')
    expect(isRunning(programs.started[0].pid!)).toBe(false)
  }, 60_000)

  it('runs only once at a time, few may wait, and all others are refused at once', async () => {
    const log = join(folder, 'log')
    writeFileSync(log, '')
    useProgram(`import { appendFileSync } from 'node:fs'
      appendFileSync(${JSON.stringify(log)}, '+'); await new Promise((r) => setTimeout(r, 100)); appendFileSync(${JSON.stringify(log)}, '-')
      process.stdout.write('file')`)
    const all = await Promise.all(Array.from({ length: 50 }, () => answersPdf(facts([question('سؤال')]))))
    expect(all.filter((made) => made === 'BUSY')).toHaveLength(44)
    expect(all.slice(0, 6)).not.toContain('BUSY')
    expect(execFileSync('cat', [log], { encoding: 'utf8' })).toBe('+-'.repeat(6))
    expect(await answersPdf(facts([question('سؤال')]))).not.toBe('BUSY')
  })

  it('is stopped when the request ends, and a request that ended while it waited has no place any more', async () => {
    useProgram('setInterval(() => {}, 1000)')
    const make = () => {
      const request = new AbortController()
      return { stop: () => request.abort(), made: answersPdf(facts([question('سؤال')]), request.signal) }
    }
    const [first, ...waiting] = Array.from({ length: 6 }, make)
    await vi.waitFor(() => expect(programs.started).toHaveLength(1))
    expect(await make().made).toBe('BUSY')
    // An admin loads the page again and again
    for (let i = 0; i < 20; i++) {
      waiting[0].stop()
      expect(await waiting.shift()!.made).toBe('BUSY')
      waiting.push(make())
    }
    expect(programs.started).toHaveLength(1)
    for (const request of waiting) request.stop()
    first.stop()
    expect(await first.made).toBe('BUSY')
    await vi.waitFor(() => expect(isRunning(programs.started[0].pid!)).toBe(false))
    programs.file = ''
    expect((await fileOf(facts([question('سؤال')]))).length).toBeGreaterThan(1000)
    expect(programs.started).toHaveLength(2)
  })
})
