import { once } from 'node:events'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, expect, it } from 'vitest'
import { startPhoneProxy } from '../../../scripts/phone-site'

const open: { close: () => void; closeAllConnections: () => void }[] = []
afterEach(() => open.splice(0).forEach((server) => (server.close(), server.closeAllConnections())))

it('lets a phone log in without https, and tells the site the address of the phone', async () => {
  let seen: IncomingHttpHeaders = {}
  let body = ''
  const site = createServer(async (request, response) => {
    seen = request.headers
    for await (const chunk of request) body += chunk
    response.setHeader('Set-Cookie', ['session=abc; Path=/; HttpOnly; Secure; SameSite=lax', 'other=1; Path=/'])
    response.writeHead(303, { Location: '/admin/dashboard' }).end('done')
  }).listen(0, '127.0.0.1')
  await once(site, 'listening')
  const proxy = await startPhoneProxy(0, (site.address() as AddressInfo).port, '127.0.0.1')
  open.push(site, proxy)
  const { port } = proxy.address() as AddressInfo

  const answer = await fetch(`http://127.0.0.1:${port}/login`, {
    method: 'POST', body: 'text', redirect: 'manual', headers: { 'x-real-ip': '1.2.3.4', 'x-forwarded-host': 'other.example' },
  })

  expect(answer.status).toBe(303)
  expect(answer.headers.get('location')).toBe('/admin/dashboard')
  expect(answer.headers.getSetCookie()).toEqual(['session=abc; Path=/; HttpOnly; SameSite=lax', 'other=1; Path=/'])
  expect(await answer.text()).toBe('done')
  expect(body).toBe('text')
  // The site compares Host with Origin
  expect(seen.host).toBe(`127.0.0.1:${port}`)
  expect(seen['x-real-ip']).toBe('127.0.0.1')
  expect(seen).not.toHaveProperty('x-forwarded-host')
})
