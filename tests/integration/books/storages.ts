import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, vi } from 'vitest'
import { env } from '@/lib/config/env'
import type { BookStorage } from '@/lib/storage'
import { createLocalStorage } from '@/lib/storage/local'
import { createS3Storage } from '@/lib/storage/s3'
import { startS3Server } from '../storage/s3-server'

// Import this file before the code that is tested, like next-mocks.ts.
// Then bookStorage() gives the storage that the test chose, and a test can break it.

const { chosen } = vi.hoisted(() => ({ chosen: { storage: null as unknown, broken: {} as object } }))

vi.mock('@/lib/storage', async (original) => ({
  ...(await original<typeof import('@/lib/storage')>()),
  bookStorage: () => ({ ...(chosen.storage as BookStorage), ...chosen.broken }),
}))

/** Replaces calls of the storage until the end of the test. The others stay as they are */
export function breakStorage(calls: Partial<BookStorage>): void {
  chosen.broken = calls
}
export function repairStorage(): void {
  chosen.broken = {}
}
/** The storage itself, also while it is "broken" */
export const realStorage = () => chosen.storage as BookStorage

/** Runs the tests once for each driver. `files` gives the keys of all complete and unfinished files */
export function withEachStorage(tests: (files: () => Promise<string[]>) => void): void {
  afterEach(repairStorage)

  describe('with the local driver', () => {
    const root = join(env.STORAGE_LOCAL_DIR, randomUUID())
    beforeAll(() => void (chosen.storage = createLocalStorage(root)))
    tests(async () => {
      const { readdir } = await import('node:fs/promises')
      const all = await readdir(root, { recursive: true, withFileTypes: true }).catch(() => [])
      return all.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name).slice(root.length + 1))
    })
  })

  describe('with the S3 driver', () => {
    let server: Awaited<ReturnType<typeof startS3Server>>
    beforeAll(async () => {
      server = await startS3Server()
      chosen.storage = createS3Storage(server.config)
    })
    afterAll(() => server?.stop())
    tests(async () => [...server.files.keys(), ...[...server.uploads.values()].map(({ key }) => key)])
  })
}
