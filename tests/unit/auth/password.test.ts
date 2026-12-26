import * as argon2 from '@node-rs/argon2'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hashPassword, runDummyPasswordCheck, verifyPassword } from '@/lib/auth'

// The real functions, with their calls recorded
vi.mock('@node-rs/argon2', { spy: true })

const PASSWORD = 'correct horse battery'
const DESIGN = {
  algorithm: 2, // argon2id
  version: 1, // 19
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
  saltLen: 16,
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('hashPassword', () => {
  it('uses argon2id with the parameters of the design', async () => {
    const hash = await hashPassword(PASSWORD)
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/)
    expect(argon2.parseOptions(hash)).toEqual(DESIGN)
  })

  it('gives different hashes for the same password', async () => {
    expect(await hashPassword(PASSWORD)).not.toBe(await hashPassword(PASSWORD))
  })
})

describe('verifyPassword', () => {
  it.each([PASSWORD, 'كلمة مرور ١٢٣', 'x'.repeat(128), ' spaces '])('accepts %j', async (password) => {
    expect(await verifyPassword(await hashPassword(password), password)).toBe(true)
  })

  it.each(['pass 0123456789', 'pass ٠١٢٣٤٥٦٧٨٩', 'pass ۰۱۲۳۴۵۶۷۸۹', 'pass 01٢٣۴۵67٨۹'])(
    'takes digits of every keyboard as the same password (%s)',
    async (password) => {
      const hash = await hashPassword(password)
      for (const typed of ['pass 0123456789', 'pass ٠١٢٣٤٥٦٧٨٩', 'pass ۰۱۲۳۴۵۶۷۸۹']) {
        expect(await verifyPassword(hash, typed)).toBe(true)
      }
      expect(await verifyPassword(hash, 'pass ٠١٢٣٤٥٦٧٨٨')).toBe(false)
    }
  )

  // Only digits are converted: other characters that look alike stay different
  it.each([
    ['كلمة السر', 'كلمه السر'],
    ['علي 12345', 'على 12345'],
    ['password', 'passwörd'],
    ['two  spaces', 'two spaces'],
    ['Password', 'password'],
  ])('keeps %j and %j different', async (password, other) => {
    expect(await verifyPassword(await hashPassword(password), other)).toBe(false)
  })

  it.each(['', 'correct horse batterY', `${PASSWORD} `, PASSWORD.slice(0, -1)])(
    'refuses %j for another password',
    async (wrong) => {
      expect(await verifyPassword(await hashPassword(PASSWORD), wrong)).toBe(false)
    }
  )

  // Made with OpenSSL, not with this code:
  // openssl kdf -keylen 32 -kdfopt pass:'...' -kdfopt hexsalt:000102030405060708090a0b0c0d0e0f \
  //   -kdfopt lanes:1 -kdfopt threads:1 -kdfopt iter:2 -kdfopt memcost:19456 ARGON2ID
  it.each([
    [PASSWORD, 'quyusfeeuAGbpiw09i+j4VKJ+I/5h3mugd4HghmS/x8'],
    ['كلمة مرور 123', 'xZmoKe4VuKUqcts99vItlSXosFmkPDAEyPwbN31l8vc'],
    // Converted to 123 before the check
    ['كلمة مرور ١٢٣', 'xZmoKe4VuKUqcts99vItlSXosFmkPDAEyPwbN31l8vc'],
  ])('accepts the hash that OpenSSL makes for %j', async (password, output) => {
    const hash = `$argon2id$v=19$m=19456,t=2,p=1$AAECAwQFBgcICQoLDA0ODw$${output}`
    expect(await verifyPassword(hash, password)).toBe(true)
    expect(await verifyPassword(hash, `${password}x`)).toBe(false)
  })
})

describe('a stored hash that cannot be used', () => {
  const good =
    '$argon2id$v=19$m=19456,t=2,p=1$AAECAwQFBgcICQoLDA0ODw$quyusfeeuAGbpiw09i+j4VKJ+I/5h3mugd4HghmS/x8'

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.mocked(console.error).mockRestore()
  })

  it.each([
    ['empty', ''],
    ['plain text', PASSWORD],
    ['cut', good.slice(0, -1)],
    ['without its output', good.slice(0, -43)],
    ['of another algorithm', '$2b$10$abcdefghijklmnopqrstuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuu'],
    ['of argon2i', good.replace('argon2id', 'argon2i')],
    // Without the check of the prefix, verify() tries to use 4 TiB of memory
    ['with a damaged memory cost', good.replace('m=19456', 'm=4294967295')],
  ])('counts as a wrong password when it is %s', async (_case, broken) => {
    expect(await verifyPassword(broken, PASSWORD)).toBe(false)

    // The same work as for a normal wrong password
    const [checked] = vi.mocked(argon2.verify).mock.lastCall!
    expect(argon2.parseOptions(checked)).toEqual(DESIGN)

    const logged = JSON.stringify(vi.mocked(console.error).mock.calls)
    expect(logged).toContain('counts as wrong')
    expect(logged).not.toContain(PASSWORD)
    expect(logged).not.toMatch(/\$argon2|\$2b/)
  })
})

describe('runDummyPasswordCheck', () => {
  it('does one check with the same parameters as a real one, also on its first call', async () => {
    vi.resetModules()
    const fresh = await import('@/lib/auth')
    await fresh.runDummyPasswordCheck()

    expect(argon2.hash).not.toHaveBeenCalled()
    expect(argon2.verify).toHaveBeenCalledOnce()
    const [hash] = vi.mocked(argon2.verify).mock.calls[0]
    expect(argon2.parseOptions(hash)).toEqual(DESIGN)
  })
})
