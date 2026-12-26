import { inspect } from 'node:util'
import { vi } from 'vitest'
import { env } from '@/lib/config/env'
import { db } from '@/lib/db'
import { computeIdNumberHmac, convertArabicDigits } from '@/lib/security'

/** The secrets that a test used. The search also finds things that only look like a secret. */
export type Secrets = { idNumbers?: string[]; passwords?: string[]; codes?: string[] }

const UUID = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi

/** Collects everything written to the console. Undo it with vi.restoreAllMocks(). */
export function captureOutput(): unknown[] {
  const output: unknown[] = []
  for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void output.push(...args))
  }
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, 'write').mockImplementation((chunk) => {
      output.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString())
      return true
    })
  }
  return output
}

/** Names what was found, never the secret itself */
export function findSecrets(value: unknown, secrets: Secrets = {}): string[] {
  // The numbers inside a UUID can look like an ID number
  const text = readableText(value).replace(UUID, '')
  const digits = convertArabicDigits(text)
  const found: string[] = []

  // Looks at what is in the text first: searching it once for each ID number is slow with many of them
  const idNumbers = secrets.idNumbers ?? []
  const possibleIds = overlapping(digits, /(?=((?:\d[\s-]?){8}\d))/g).map((id) => id.replace(/[\s-]/g, ''))
  if (possibleIds.some((id) => idNumbers.includes(id))) found.push('an ID number')
  const possibleHmacs = [
    ...overlapping(text.toLowerCase(), /(?=([0-9a-f]{64}))/g),
    ...overlapping(text, /(?=([A-Za-z0-9+/]{43}=))/g).map((value) => Buffer.from(value, 'base64').toString('hex')),
  ]
  if (possibleHmacs.length > 0 && idNumbers.some((id) => possibleHmacs.includes(computeIdNumberHmac(id)))) {
    found.push('an HMAC value')
  }
  for (const password of secrets.passwords ?? []) {
    if (text.includes(password)) found.push('a password')
  }
  for (const code of secrets.codes ?? []) {
    if (new RegExp(`(?<!\\d)${[...code].join('[\\s-]?')}(?!\\d)`).test(digits)) found.push('an activation code')
  }
  if (text.includes(env.HMAC_SECRET)) found.push('HMAC_SECRET')
  if (/(?<!\d)\d{9}(?!\d)/.test(digits)) found.push('9 digits like an ID number')
  if (/[0-9a-f]{64}/i.test(text)) found.push('64 hex characters like an HMAC value')
  if (text.includes('$argon2')) found.push('a password hash')
  return [...new Set(found)]
}

/** Fails if a secret is in any audit entry, or in the output from captureOutput() */
export async function expectNoSecrets(output: unknown[], secrets: Secrets): Promise<void> {
  const problems = output.flatMap((value) =>
    findSecrets(value, secrets).map((name) => `the output contains ${name}`)
  )
  for (const entry of await db.auditLog.findMany()) {
    const names = findSecrets(entry, secrets)
    problems.push(...names.map((name) => `the audit entry ${entry.id} contains ${name}`))
  }
  if (problems.length > 0) throw new Error(`Secrets found:\n${problems.join('\n')}`)
}

function overlapping(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)].map(([, match]) => match)
}

// inspect() shows errors with their cause, but escapes some characters.
// So the plain strings inside the value are added too.
function readableText(value: unknown): string {
  const all = { depth: Infinity, maxArrayLength: Infinity, maxStringLength: Infinity }
  const texts = [inspect(value, all)]
  const seen = new Set<unknown>()

  function collect(part: unknown) {
    if (typeof part === 'string') texts.push(part)
    if (typeof part !== 'object' || part === null || seen.has(part)) return
    seen.add(part)
    for (const key of Reflect.ownKeys(part)) {
      collect(key)
      collect(Reflect.get(part, key))
    }
  }
  collect(value)
  return texts.join('\n')
}
