// The page files of one book file. Keeps the bytes of the shown page and of at most 2 pages ahead.

export const PAGES_AHEAD = 2
// A request that never ends would leave the reader loading without the button to try again
const TIMEOUT_MS = 90_000

export type PageFailure = 'login' | 'forbidden' | 'hidden' | 'updated' | 'storage' | 'network'
export type PageAnswer = { ok: true; bytes: Uint8Array } | { ok: false; failure: PageFailure }

export const pageAddress = (fileId: string, page: number) => `/api/books/files/${fileId}/pages/${page}`

/** What the answer of the server means, or null for a page */
export async function failureOf(response: Response): Promise<PageFailure | null> {
  if (response.redirected && new URL(response.url).pathname === '/login') return 'login'
  if (response.ok) return response.redirected ? 'network' : null
  const reason = await response.json().then((body) => body?.reason, () => undefined)
  if (response.status === 403) return reason === 'hidden' ? 'hidden' : 'forbidden'
  if (response.status === 409) return 'updated'
  return response.status === 503 ? 'storage' : 'network'
}

async function fetchPage(fileId: string, page: number, signal: AbortSignal): Promise<PageAnswer> {
  try {
    const response = await fetch(pageAddress(fileId, page), {
      cache: 'no-store',
      signal: AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : signal,
    })
    const failure = await failureOf(response)
    if (failure) return { ok: false, failure }
    return { ok: true, bytes: new Uint8Array(await response.arrayBuffer()) }
  } catch {
    return { ok: false, failure: 'network' }
  }
}

export function createPageStore(fileId: string, pageCount: number) {
  const entries = new Map<number, { answer: Promise<PageAnswer>; controller: AbortController }>()
  let shown = 0

  function get(page: number): Promise<PageAnswer> {
    const known = entries.get(page)
    if (known) return known.answer
    const controller = new AbortController()
    const answer = fetchPage(fileId, page, controller.signal).then((result) => {
      // A failed page is asked for again the next time
      if (!result.ok && entries.get(page)?.controller === controller) entries.delete(page)
      return result
    })
    entries.set(page, { answer, controller })
    return answer
  }

  /** Stops and forgets every page outside the given range */
  function keep(first: number, last: number) {
    for (const [page, entry] of entries) {
      if (page >= first && page <= last) continue
      entry.controller.abort()
      entries.delete(page)
    }
  }

  return {
    show(page: number): Promise<PageAnswer> {
      shown = page
      keep(page, page + PAGES_AHEAD)
      return get(page)
    },
    /** Loads the next pages one after another, until another page is shown. Returns a failure it met */
    async loadAhead(page: number): Promise<PageFailure | null> {
      for (let next = page + 1; next <= Math.min(page + PAGES_AHEAD, pageCount); next++) {
        if (shown !== page) break
        const answer = await get(next)
        if (!answer.ok) return shown === page ? answer.failure : null
      }
      return null
    },
    clear() {
      shown = 0
      keep(1, 0)
    },
  }
}
