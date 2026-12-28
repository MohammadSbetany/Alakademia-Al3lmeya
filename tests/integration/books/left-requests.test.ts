import { clearCookies } from '../setup/next-mocks'
import { breakStorage } from './storages'
import type { NextApiRequest, NextApiResponse } from 'next'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/books/files/[fileId]/pages/[page]/route'
import { createSession, SESSION_COOKIE } from '@/lib/auth'
import { db } from '@/lib/db'
import download from '@/pages/api/books/files/[fileId]/download'
import { user, year } from '../academics/world'
import { logInAs } from '../setup/log-in'
import { newBook } from './world'

// A browser that goes away before the answer starts. Nobody reads the file then, so the route has to close it:
// Next.js and pipeline() leave it open until the garbage collector, which is an uncaught exception in Node 26

const openFile = () => {
  const cancel = vi.fn()
  const open = vi.fn(async () => ({ body: new ReadableStream<Uint8Array<ArrayBuffer>>({ cancel }), size: 1000 }))
  breakStorage({ open })
  return { open, cancel }
}

afterEach(clearCookies)

describe('a request that was left', () => {
  it('closes the file of a page', async () => {
    const { fileId } = await newBook(await year(2040))
    await logInAs('ADMIN')
    const { open, cancel } = openFile()
    const request = new Request('https://academy.example/api', { signal: AbortSignal.abort() })
    await GET(request, { params: Promise.resolve({ fileId, page: '1' }) })
    expect(open).toHaveBeenCalledOnce()
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('closes the file of a download', async () => {
    const { fileId } = await newBook(await year(2041))
    const admin = await user('ADMIN')
    const { token } = await db.$transaction((tx) => createSession(tx, admin, null, false))
    const { open, cancel } = openFile()
    const writeHead = vi.fn()
    const request = { method: 'GET', cookies: { [SESSION_COOKIE]: token }, headers: {}, query: { fileId } }
    const response = { destroyed: true, setHeader: vi.fn(), writeHead }
    await download(request as unknown as NextApiRequest, response as unknown as NextApiResponse)
    expect(open).toHaveBeenCalledOnce()
    expect(cancel).toHaveBeenCalledOnce()
    expect(writeHead).not.toHaveBeenCalled()
  }, 3000)
})
