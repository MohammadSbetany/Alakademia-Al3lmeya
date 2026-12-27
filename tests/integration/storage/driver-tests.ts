import { randomBytes, randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { PART_BYTES, StorageError, type BookStorage, type ByteRange } from '@/lib/storage'

const some = (size: number) => new Uint8Array(randomBytes(size))
const newKey = () => `books/${randomUUID()}/original.pdf`
const parts = [some(PART_BYTES), some(PART_BYTES), some(1234)]
const whole = Buffer.concat(parts)

/** Every key that could lead somewhere else, for example in a path or an address */
export const BAD_KEYS = [
  '', '/', '.', '..', '../x', '/etc/passwd', 'books/../../x', 'books/../x', 'books/./x', 'books//x', 'books/',
  'books/..', '..\\x', 'books\\x', 'books/%2e%2e/x', 'books/x\0.pdf', 'books/x\n', 'books/x?uploads', 'books/x#y', 'books/a b',
]

/** One set of tests for both drivers. `storage` is a function, because it exists only when the tests run */
export function driverTests(storage: () => BookStorage): void {
  const read = async (key: string, range?: ByteRange) => {
    const { body, size } = await storage().open(key, range)
    return { bytes: Buffer.from(await new Response(body).arrayBuffer()), size }
  }
  const refused = (run: Promise<unknown>) => expect(run).rejects.toBeInstanceOf(StorageError)
  const send = async (key: string, id: string, numbers: number[]) => {
    const etags = new Map<number, string>()
    for (const part of numbers) etags.set(part, await storage().putPart(key, id, part, parts[part - 1]))
    return [...etags].map(([part, etag]) => ({ part, etag }))
  }

  describe('an upload in parts', () => {
    it('gives the same bytes, with parts in any order and sent again', async () => {
      const key = newKey()
      const id = await storage().startUpload(key)
      // Replaced by the next one
      await storage().putPart(key, id, 2, some(PART_BYTES))
      const sent = await send(key, id, [3, 1, 2, 1])
      // Nobody sees the file before the end
      expect(await storage().size(key)).toBeNull()
      await storage().finishUpload(key, id, sent)
      expect(await storage().size(key)).toBe(whole.length)
      expect((await read(key)).bytes.equals(whole)).toBe(true)
    })

    it('accepts parts that arrive at the same time', async () => {
      const key = newKey()
      const id = await storage().startUpload(key)
      const etags = await Promise.all(parts.map((bytes, i) => storage().putPart(key, id, i + 1, bytes)))
      await storage().finishUpload(key, id, etags.map((etag, i) => ({ part: i + 1, etag })))
      expect((await read(key)).bytes.equals(whole)).toBe(true)
    })

    it('is not finished with a part that is missing or wrong, and can be finished after it', async () => {
      const key = newKey()
      const id = await storage().startUpload(key)
      const [first, third] = await send(key, id, [1, 3])
      const invented = { part: 2, etag: first.etag }
      for (const list of [[], [first, third], [first, invented, third], [first, first]]) {
        await refused(storage().finishUpload(key, id, list))
      }
      expect(await storage().size(key)).toBeNull()

      const [old] = [{ part: 2, etag: await storage().putPart(key, id, 2, some(PART_BYTES)) }]
      const [second] = await send(key, id, [2])
      await refused(storage().finishUpload(key, id, [first, old, third]))
      await storage().finishUpload(key, id, [first, second, third])
      expect((await read(key)).bytes.equals(whole)).toBe(true)
    })

    it('stays complete when it is finished twice', async () => {
      const key = newKey()
      const id = await storage().startUpload(key)
      const sent = await send(key, id, [1, 2, 3])
      await storage().finishUpload(key, id, sent)
      await refused(storage().finishUpload(key, id, sent))
      expect((await read(key)).bytes.equals(whole)).toBe(true)
    })

    it('can be removed, also twice, and takes no part after that', async () => {
      const key = newKey()
      const id = await storage().startUpload(key)
      const sent = await send(key, id, [1])
      await storage().abortUpload(key, id)
      await storage().abortUpload(key, id)
      await refused(storage().putPart(key, id, 2, parts[1]))
      await refused(storage().finishUpload(key, id, sent))
      expect(await storage().size(key)).toBeNull()
    })

    it('does not touch another upload of the same key', async () => {
      const key = newKey()
      const [one, two] = [await storage().startUpload(key), await storage().startUpload(key)]
      expect(one).not.toBe(two)
      const etag = await storage().putPart(key, two, 1, parts[2])
      await storage().abortUpload(key, one)
      await storage().finishUpload(key, two, [{ part: 1, etag }])
      expect((await read(key)).bytes.equals(parts[2])).toBe(true)
    })

    it('refuses parts with a wrong number or size', async () => {
      const key = newKey()
      const id = await storage().startUpload(key)
      for (const part of [0, -1, 1.5, NaN]) await refused(storage().putPart(key, id, part, some(1)))
      await refused(storage().putPart(key, id, 1, new Uint8Array(0)))
      await refused(storage().putPart(key, id, 1, new Uint8Array(PART_BYTES + 1)))
    })
  })

  describe('a file', () => {
    it('is saved, replaced, read and removed', async () => {
      const key = newKey()
      const [old, bytes] = [some(100), some(2000)]
      await storage().put(key, old)
      await storage().put(key, bytes)
      expect(await storage().size(key)).toBe(2000)
      expect(await read(key)).toEqual({ bytes: Buffer.from(bytes), size: 2000 })
      await storage().remove(key)
      expect(await storage().size(key)).toBeNull()
      await refused(storage().open(key))
    })

    it('is read in parts, with the size of the whole file', async () => {
      const key = newKey()
      const bytes = Buffer.from(some(1000))
      await storage().put(key, new Uint8Array(bytes))
      const cases: [ByteRange, Buffer][] = [
        [{ start: 0, end: 0 }, bytes.subarray(0, 1)],
        [{ start: 100, end: 299 }, bytes.subarray(100, 300)],
        [{ start: 999, end: 999 }, bytes.subarray(999)],
        [{ start: 990, end: 5000 }, bytes.subarray(990)],
      ]
      for (const [range, expected] of cases) expect(await read(key, range)).toEqual({ bytes: expected, size: 1000 })
      await refused(storage().open(key, { start: 1000, end: 1001 }))
    })

    it('that does not exist has no size, cannot be opened, and can be removed', async () => {
      const key = newKey()
      expect(await storage().size(key)).toBeNull()
      await refused(storage().open(key))
      await refused(storage().open(key, { start: 0, end: 1 }))
      await storage().remove(key)
    })
  })

  it.each(BAD_KEYS)('refuses the key %j everywhere', async (key) => {
    const bytes = some(10)
    const runs = [
      () => storage().startUpload(key),
      () => storage().putPart(key, randomUUID(), 1, bytes),
      () => storage().finishUpload(key, randomUUID(), [{ part: 1, etag: 'x' }]),
      () => storage().abortUpload(key, randomUUID()),
      () => storage().put(key, bytes),
      () => storage().open(key),
      () => storage().size(key),
      () => storage().remove(key),
    ]
    for (const run of runs) await expect(run()).rejects.toMatchObject({ name: 'StorageError', code: 'BAD_KEY' })
  })
}
