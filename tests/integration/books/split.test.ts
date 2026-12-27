import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SPLIT_LIMITS, splitPages, type SplitInput } from '@/lib/books/split'
import { brokenPage, cutPdf, noPages, testPdf, wrongStartxref } from '../../../scripts/test-pdf'

const { workers } = vi.hoisted(() => ({ workers: { file: '', options: [] as object[] } }))
vi.mock('node:worker_threads', async (original) => {
  const real = await original<typeof import('node:worker_threads')>()
  return {
    ...real,
    Worker: class extends real.Worker {
      constructor(file: URL, options: import('node:worker_threads').WorkerOptions) {
        super(workers.file ? new URL(`data:text/javascript,${encodeURIComponent(workers.file)}`) : file, options)
        workers.options.push(options)
      }
    },
  }
})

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
  workers.file = ''
  workers.options = []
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
    expect(bytes).toBeGreaterThan(64 * 1024 * 1024)
    expect(bytes).toBeLessThan(66 * 1024 * 1024)
    expect(nextPage).toBeLessThan(75)
    expect(pages.size).toBe(nextPage - 1)
  }, 60_000)

  it('ends a step after its time, but always makes one page', async () => {
    expect(SPLIT_LIMITS).toMatchObject({ stepMs: 15_000, patienceMs: 30_000 })
    const slow = { save: () => wait(60) }
    const { nextPage } = (await split(testPdf({ pages: 60 }), slow, { stepMs: 300 }).result) as { nextPage: number }
    expect(nextPage).toBeGreaterThan(1)
    expect(nextPage).toBeLessThan(60)
    expect(await split(good, { firstPage: 4 }, { stepMs: -1 }).result).toEqual({ pageCount: 12, nextPage: 5 })
  })

  it('refuses a file that keeps the worker busy', async () => {
    workers.file = `
      import { parentPort } from 'node:worker_threads'
      parentPort.postMessage({ type: 'started' })
      while (true);`
    const start = Date.now()
    expect(await split(good, {}, { patienceMs: 500 }).result).toEqual({ refused: 'damaged' })
    expect(Date.now() - start).toBeLessThan(3000)
  })

  it('refuses a file that needs too much memory, and the site goes on', async () => {
    workers.file = `
      import { parentPort } from 'node:worker_threads'
      parentPort.postMessage({ type: 'started' })
      const all = []
      while (true) all.push(Array.from({ length: 1000 }, (_, i) => ({ i })))`
    expect(await split(good, {}, { heapMb: 32 }).result).toEqual({ refused: 'damaged' })
  })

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
  })
})

describe('failures that are not the fault of the file', () => {
  it.each([
    ['cannot be loaded', 'import "node:does-not-exist"'],
    ['stops at once', 'process.exit()'],
    ['hangs before it starts', 'while (true);'],
  ])('throws when the worker %s', async (_, file) => {
    workers.file = file
    await expect(split(good, {}, { patienceMs: 500 }).result).rejects.toThrow()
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

  it('gives the worker no variables of the site', async () => {
    await split(good).result
    expect(workers.options).toMatchObject([{ env: {}, resourceLimits: { maxOldGenerationSizeMb: 1024 } }])
  })
})
