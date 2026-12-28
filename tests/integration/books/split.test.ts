import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SPLIT_LIMITS, splitPages, type SplitInput } from '@/lib/books/split'
import { env } from '@/lib/config/env'
import { brokenPage, cutPdf, deepPdf, endlessPages, longListPdf, noPages, picturePdf, testPdf, unpackingBomb, wrongStartxref } from '../../../scripts/test-pdf'

const { processes } = vi.hoisted(() => ({ processes: { file: '', options: [] as object[] } }))
vi.mock('node:child_process', async (original) => {
  const real = await original<typeof import('node:child_process')>()
  const fork = (file: string, args: string[], options: import('node:child_process').ForkOptions) => {
    processes.options.push(options)
    return real.fork(processes.file || file, args, options)
  }
  return { ...real, fork }
})
/** This program runs in place of the real one */
function useProgram(code: string) {
  processes.file = join(env.STORAGE_LOCAL_DIR, 'program.mjs')
  writeFileSync(processes.file, code)
}
/** The IDs of the processes that this test started */
const running = () => execFileSync('ps', ['-ax', '-o', 'pid=,command='], { encoding: 'utf8' }).split('\n')
  .filter((line) => line.includes('split-process.mjs') && line.includes(`"site":${process.pid},`)).map((line) => parseInt(line))

/** Splits a file in memory and keeps what the worker asked for */
function split(pdf: Buffer, input: Partial<SplitInput> = {}, limits: Partial<typeof SPLIT_LIMITS> = {}) {
  const pages = new Map<number, Buffer>()
  const events: string[] = []
  const result = splitPages(
    {
      size: pdf.length,
      firstPage: 1,
      opened: async (count) => void events.push(`opened ${count}`),
      read: async (begin, end) => {
        events.push('read')
        return new Uint8Array(pdf.subarray(begin, end))
      },
      save: async (page, bytes) => {
        events.push('page')
        pages.set(page, Buffer.from(bytes))
      },
      ...input,
    },
    { ...SPLIT_LIMITS, ...limits }
  )
  return { result, pages, events }
}
async function textOf(pdf: Buffer) {
  const file = await getDocument({ data: new Uint8Array(pdf), verbosity: 0 }).promise
  const { items } = await (await file.getPage(1)).getTextContent()
  return { pages: file.numPages, text: items.map((item) => ('str' in item ? item.str : '')).join('') }
}
const fixture = (name: string) => readFileSync(join(import.meta.dirname, '../../fixtures/books', name))
const good = testPdf({ pages: 12 })

beforeEach(() => {
  processes.file = ''
  processes.options = []
})

describe('cutting a PDF into page files', () => {
  it('makes one file for each page, and each opens alone', async () => {
    const { result, pages, events } = split(testPdf({ pages: 12, imageBytes: 100_000 }))
    expect(await result).toEqual({ pageCount: 12, nextPage: 13 })
    expect([...pages.keys()].sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1))
    for (const [page, bytes] of pages) {
      expect(await textOf(bytes)).toEqual({ pages: 1, text: `PAGE ${page}` })
      expect(bytes.length).toBeGreaterThan(100_000)
      expect(bytes.length).toBeLessThan(103_000)
    }
    expect(events.indexOf('opened 12')).toBeLessThan(events.indexOf('page'))
  })

  it('continues at a page', async () => {
    const { result, pages } = split(good, { firstPage: 11 })
    expect(await result).toEqual({ pageCount: 12, nextPage: 13 })
    expect([...pages.keys()].sort()).toEqual([11, 12])
  })

  it.each([
    ['a wrong place of the page list', wrongStartxref(good), 12],
    ['only an owner password', testPdf({ pages: 3, lock: { password: '' } }), 3],
  ])('accepts a file with %s', async (_, pdf, count) => {
    const { result, pages } = split(pdf)
    expect(await result).toEqual({ pageCount: count, nextPage: count + 1 })
    expect(await textOf(pages.get(count)!)).toEqual({ pages: 1, text: `PAGE ${count}` })
  })

  it.each(['jpx.pdf', 'jbig2.pdf'])('copies the picture of %s without a change', async (name) => {
    const pdf = fixture(name)
    const { result, pages } = split(pdf)
    expect(await result).toEqual({ pageCount: 1, nextPage: 2 })
    const start = pdf.lastIndexOf('stream\n', pdf.lastIndexOf('endstream') - 1) + 7
    const picture = pdf.subarray(start, pdf.lastIndexOf('\nendstream'))
    expect(picture.length).toBeGreaterThan(50)
    expect(pages.get(1)!.includes(picture)).toBe(true)
  })

  it.each([
    ['a file that is cut', cutPdf(good), 'damaged'],
    ['a large file that is cut', cutPdf(testPdf({ pages: 20, imageBytes: 100_000 })), 'damaged'],
    ['a file with one broken page', brokenPage(good, 7), 'damaged'],
    ['a file without pages', noPages(), 'damaged'],
    ['a file that is not a PDF', Buffer.from('Only text. '.repeat(500)), 'damaged'],
    ['only the first line of a PDF', Buffer.from('%PDF-1.7\n'), 'damaged'],
    ['an empty file', Buffer.alloc(0), 'damaged'],
    ['a file with a password', testPdf({ pages: 3, lock: { password: 'test' } }), 'password'],
  ])('refuses %s', async (_, pdf, refused) => {
    expect(await split(pdf).result).toEqual({ refused })
  })
})

describe('the limits', () => {
  it('ends a step after 64 MB', async () => {
    const pdf = testPdf({ pages: 75, imageBytes: 1024 * 1024 })
    let bytes = 0
    const { result, pages } = split(pdf, {
      opened: async () => void (bytes = 0),
      read: async (begin, end) => {
        bytes += end - begin
        return new Uint8Array(pdf.subarray(begin, end))
      },
    }, { stepMs: 60_000 }) // Only the bytes may end this step, also on a busy computer
    const { nextPage } = (await result) as { nextPage: number }
    // Read or written, whatever comes first
    const written = [...pages.values()].reduce((sum, page) => sum + page.length, 0)
    expect(Math.max(bytes, written)).toBeGreaterThan(64 * 1024 * 1024)
    expect(Math.max(bytes, written)).toBeLessThan(66 * 1024 * 1024)
    expect(nextPage).toBeLessThan(75)
    expect(pages.size).toBe(nextPage - 1)
  }, 60_000)

  it('counts the written bytes too, because a picture of all pages is read only once', async () => {
    const pdf = testPdf({ pages: 20, imageBytes: 1_000_000, sharedImage: true })
    const { result, pages } = split(pdf, {}, { stepBytes: 4_500_000, stepMs: 60_000 })
    expect(await result).toEqual({ pageCount: 20, nextPage: 6 })
    expect(pages.size).toBe(5)
  })

  it('ends a step after its time, but always makes one page', async () => {
    expect(SPLIT_LIMITS).toMatchObject({ stepMs: 15_000, patienceMs: 30_000 })
    const slow = { save: () => wait(60) }
    const { nextPage } = (await split(testPdf({ pages: 60 }), slow, { stepMs: 300 }).result) as { nextPage: number }
    expect(nextPage).toBeGreaterThan(1)
    expect(nextPage).toBeLessThan(60)
    expect(await split(good, { firstPage: 4 }, { stepMs: -1 }).result).toEqual({ pageCount: 12, nextPage: 5 })
  })

  it('refuses a file that keeps the process busy', async () => {
    useProgram(`process.send({ type: 'started' }, () => { while (true); })`)
    const start = Date.now()
    expect(await split(good, {}, { patienceMs: 500 }).result).toEqual({ refused: 'damaged' })
    expect(Date.now() - start).toBeLessThan(3000)
  })

  it('refuses a file that needs too much memory, and the site goes on', async () => {
    useProgram(`process.send({ type: 'started' }, () => {
      const all = []
      while (true) all.push(Array.from({ length: 1000 }, (_, i) => ({ i })))
    })`)
    expect(await split(good, {}, { heapMb: 32 }).result).toEqual({ refused: 'damaged' })
  })

  // In a thread, this file of 100 KB ended the whole site
  it('goes on after a file that ends the process with too much memory', async () => {
    expect(await split(longListPdf()).result).toEqual({ refused: 'damaged' })
  }, 60_000)

  it('counts unpacked bytes, which V8 does not limit', async () => {
    const start = Date.now()
    expect(await split(unpackingBomb(1500), {}, { memoryMb: 600 }).result).toEqual({ refused: 'damaged' })
    expect(Date.now() - start).toBeLessThan(SPLIT_LIMITS.patienceMs - 5000) // Not the limit of the time
    expect(await split(unpackingBomb(1)).result).toEqual({ pageCount: 1, nextPage: 2 })
  }, 60_000)

  it('refuses a file with more than 10,000 pages before it saves one', async () => {
    const { result, pages, events } = split(testPdf({ pages: 10_001 }))
    expect(await result).toEqual({ refused: 'damaged' })
    expect([pages.size, events.filter((event) => event !== 'read')]).toEqual([0, []])
    expect(await split(testPdf({ pages: 10_000 }), {}, { stepMs: -1 }).result).toEqual({ pageCount: 10_000, nextPage: 2 })
  }, 60_000)

  it('refuses a small file with a million pages', async () => {
    expect(await split(endlessPages(10)).result).toEqual({ pageCount: 1024, nextPage: 1025 })
    const { result, pages } = split(endlessPages(20))
    expect(await result).toEqual({ refused: 'damaged' })
    expect(pages.size).toBe(0)
  }, 60_000)

  it('refuses a file with a million lists inside each other', async () => {
    expect(await split(deepPdf(1_000_000)).result).toEqual({ refused: 'damaged' })
    expect(await split(deepPdf(10)).result).toEqual({ pageCount: 1, nextPage: 2 })
  }, 60_000)

  it('does not believe a wrong number of pages', async () => {
    const wrong = Buffer.from(good.toString('latin1').replace('/Count 12/', '/Count 99/'), 'latin1')
    expect(wrong.equals(good)).toBe(false)
    expect(await split(wrong).result).toEqual({ pageCount: 12, nextPage: 13 })
  })

  it('reads a large picture in pieces', async () => {
    const picture = randomBytes(30_000_000)
    const pdf = picturePdf(picture, 'DCTDecode', 5000, 6000, 8)
    let largest = 0
    const { result, pages } = split(pdf, {
      read: async (begin, end) => {
        largest = Math.max(largest, end - begin)
        return new Uint8Array(pdf.subarray(begin, end))
      },
    })
    expect(await result).toEqual({ pageCount: 1, nextPage: 2 })
    expect(largest).toBe(4 * 1024 * 1024)
    const place = pages.get(1)!.indexOf(picture.subarray(0, 100))
    expect(pages.get(1)!.subarray(place, place + picture.length).equals(picture)).toBe(true)
  })

  it('leaves no process behind, also when the site is gone', async () => {
    await split(good).result
    await vi.waitFor(() => expect(running()).toEqual([]), 5000)
    // The site ends while the process waits for bytes
    const task = JSON.stringify({ site: 1_000_000_000, size: 1000, firstPage: 1, maxBytes: 1, maxMs: 1, maxMemory: 1e9 })
    const program = join(import.meta.dirname, '../../../src/lib/books/split-process.mjs')
    const alone = spawn(process.execPath, [program, task], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
    const signal = await new Promise((resolve) => alone.on('exit', (_code, name) => resolve(name)))
    expect(signal).toBe('SIGKILL')
  }, 20_000)

  it('does not count slow reads and saves', async () => {
    const pdf = testPdf({ pages: 3 })
    const slow = {
      read: async (begin: number, end: number) => {
        await wait(1500)
        return new Uint8Array(pdf.subarray(begin, end))
      },
      opened: () => wait(1500),
      save: () => wait(1500),
    }
    expect(await split(pdf, slow, { patienceMs: 1200 }).result).toEqual({ pageCount: 3, nextPage: 4 })
  }, 20_000)
})

describe('failures that are not the fault of the file', () => {
  it.each([
    ['cannot be loaded', 'import "node:does-not-exist"'],
    ['stops at once', 'process.exit()'],
    ['hangs before it starts', 'while (true);'],
  ])('throws when the process %s', async (_, file) => {
    useProgram(file)
    await expect(split(good, {}, { patienceMs: 500 }).result).rejects.toThrow()
  })

  // The memory killer of Linux: another program, for example PostgreSQL, needed the memory
  it('throws when the system stops the process, because the book is good', async () => {
    const opened = async () => process.kill(running()[0], 'SIGKILL') && wait(100)
    await expect(split(good, { opened: async () => void (await opened()) }).result).rejects.toThrow('stopped')
  })

  it.each(['opened', 'read', 'save'])('throws the error of %s', async (call) => {
    await expect(split(good, { [call]: () => Promise.reject(new Error('storage off')) }).result).rejects.toThrow('storage off')
  })

  it('saves nothing after the answer, and waits for what is on its way', async () => {
    let [running, calls] = [0, 0]
    const save = async (page: number) => {
      running += 1
      calls += 1
      await wait(page === 1 ? 5 : 100)
      running -= 1
      if (page === 1) throw new Error('storage off')
    }
    await expect(split(good, { save }).result).rejects.toThrow('storage off')
    expect(running).toBe(0)
    const before = calls
    await wait(200)
    expect(calls).toBe(before)
  })

  it('does not call a book damaged when the server is stopped', async () => {
    const opened = async () => {
      const [id] = running()
      for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.kill(id, signal)
      await wait(300)
    }
    expect(await split(good, { opened }).result).toEqual({ pageCount: 12, nextPage: 13 })
  })

  it('gives the process no variables of the site', async () => {
    await split(good).result
    expect(processes.options).toMatchObject([{ env: {}, execArgv: ['--max-old-space-size=1024'] }])
  })
})
