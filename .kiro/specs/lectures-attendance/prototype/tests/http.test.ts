import { expect, it } from 'vitest'
import { z } from 'zod'
import { isSameOrigin, readInput } from '@/lib/http/save-route'
const request = (headers: Record<string, string>, body = '{"a":1}') => new Request('http://x/y', { method: 'POST', headers, body })
it('origin', () => {
  expect(isSameOrigin(request({ origin: 'https://a.ps', host: 'a.ps' }))).toBe(true)
  expect(isSameOrigin(request({ origin: 'https://a.ps', host: '10.0.0.1', 'x-forwarded-host': 'a.ps' }))).toBe(true)
  for (const origin of ['null', 'https://a.ps.evil', 'https://evil/a.ps', 'http://a.ps:81']) expect(isSameOrigin(request({ origin, host: 'a.ps' }))).toBe(false)
  expect(isSameOrigin(request({ host: 'a.ps' }))).toBe(false)
})
it('input', async () => {
  const schema = z.strictObject({ a: z.number() }), json = { 'content-type': 'application/json' }
  expect(await readInput(request({ ...json, 'content-length': '7' }), schema)).toEqual({ a: 1 })
  expect(await readInput(request(json), schema)).toBeNull() // No length
  expect(await readInput(request({ ...json, 'content-length': '999999' }), schema)).toBeNull()
  expect(await readInput(request({ 'content-type': 'text/plain', 'content-length': '7' }), schema)).toBeNull()
  expect(await readInput(request({ ...json, 'content-length': '7' }, '{"a":""}'), schema)).toBeNull()
})
