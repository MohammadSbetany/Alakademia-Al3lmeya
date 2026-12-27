import { randomUUID } from 'node:crypto'
import { StorageError, type BookStorage } from './types'

/** Writes, reads and removes a test file. Returns null, or the step and the code of the failure: never a key, a path or an address */
export async function checkStorage(open: () => BookStorage): Promise<string | null> {
  const bytes = new TextEncoder().encode(`storage check ${randomUUID()}`)
  const key = `storage-check-${randomUUID()}.txt`
  let step = 'writing'
  let written: BookStorage | undefined
  try {
    const storage = open()
    await storage.put(key, bytes)
    written = storage

    step = 'reading'
    const { body } = await storage.open(key)
    if (!Buffer.from(await new Response(body).arrayBuffer()).equals(bytes)) throw new StorageError('OTHER_CONTENT')

    step = 'removing'
    await storage.remove(key)
    written = undefined
    if ((await storage.size(key)) !== null) throw new StorageError('STILL_THERE')
    return null
  } catch (error) {
    // The first failure is the one to report, also when the removal fails too
    await written?.remove(key).catch(() => {})
    return `${step} the test file: ${codeOf(error)}`
  }
}

/**
 * Writes a test file and tries to remove it: the key of the server for the backups may add files and nothing else
 * (security-operations 6.4). A file that stays is in `hourly/`, which the storage empties by itself
 */
export async function checkAddOnlyStorage(open: () => BookStorage): Promise<{ problem: string | null; canDelete: boolean }> {
  const key = `hourly/storage-check-${randomUUID()}.txt`
  let step = 'writing the test file'
  try {
    const storage = open()
    await storage.put(key, new TextEncoder().encode('storage check'))
    step = 'removing the test file, which must be refused'
    await storage.remove(key)
    return { problem: null, canDelete: true }
  } catch (error) {
    const code = codeOf(error)
    // The storage refused it because of the rights of the key
    if (/^DELETE_40[13]_/.test(code)) return { problem: null, canDelete: false }
    return { problem: `${step}: ${code}`, canDelete: false }
  }
}

const codeOf = (error: unknown): string => (error instanceof StorageError ? error.code : 'FAILED')
