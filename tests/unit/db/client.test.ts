import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('the database client', () => {
  beforeEach(() => {
    vi.resetModules()
    delete (globalThis as { db?: unknown }).db
    vi.stubEnv('DATABASE_URL', undefined)
    vi.stubEnv('HMAC_SECRET', undefined)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('is imported without any environment variable, and needs them on the first query', async () => {
    const { db } = await import('@/lib/db')
    await expect(db.user.count()).rejects.toThrow('DATABASE_URL is missing')
  })

  it('stays the same when hot reload runs the file again', async () => {
    const first = await import('@/lib/db')
    vi.resetModules()
    const second = await import('@/lib/db')
    expect(second).not.toBe(first)
    expect(second.db).toBe(first.db)
  })

  it('is not kept on globalThis in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    await import('@/lib/db')
    expect(globalThis).not.toHaveProperty('db')
  })
})
