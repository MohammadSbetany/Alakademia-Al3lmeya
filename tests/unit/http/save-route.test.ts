import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { answer, forbidden, readInput } from '@/lib/http/save-route'

const schema = z.strictObject({ a: z.number() })
const read = (headers: Record<string, string>, body = '{"a":1}') =>
  readInput(new Request('http://site.example/x', { method: 'POST', headers, body }), schema)
const json = { 'content-type': 'application/json', 'content-length': '7' }

describe('readInput', () => {
  it('reads a correct input up to 256 KB', async () => {
    expect(await read(json)).toEqual({ a: 1 })
    expect(await read({ ...json, 'content-length': String(256 * 1024) })).toEqual({ a: 1 })
  })

  it.each([
    ['a form', { ...json, 'content-type': 'application/x-www-form-urlencoded' }],
    ['plain text', { ...json, 'content-type': 'text/plain' }],
    ['no known length', { 'content-type': 'application/json' }],
    ['a broken length', { ...json, 'content-length': 'x' }],
    ['more than 256 KB', { ...json, 'content-length': String(256 * 1024 + 1) }],
  ])('refuses %s', async (_, headers) => {
    expect(await read(headers)).toBeNull()
  })

  it.each([
    ['broken JSON', '{"a":'], ['an empty body', ''], ['a wrong type', '{"a":"1"}'], ['an extra field', '{"a":1,"role":"ADMIN"}'],
  ])('refuses %s', async (_, body) => {
    expect(await read(json, body)).toBeNull()
  })
})

describe('answer', () => {
  it('has status 403 only for a missing permission', async () => {
    expect(answer({ success: true, data: 1 }).status).toBe(200)
    expect(answer({ success: false, error: 'academics.staleData' }).status).toBe(200)
    expect(answer({ success: false, warnings: [] }).status).toBe(200)
    expect(answer({ success: false, error: 'auth.actionForbidden' }).status).toBe(403)
    expect(forbidden().status).toBe(403)
    expect(await forbidden().json()).toEqual({ success: false, error: 'auth.actionForbidden' })
  })

  it('is never kept by the browser or a proxy', () => {
    for (const response of [answer({ success: true, data: 1 }), forbidden()]) {
      expect(response.headers.get('cache-control')).toBe('no-store')
    }
  })
})
