import { cancelBookUpload, startBookUpload } from '@/app/actions/books'
import type { Outcome } from '@/lib/academics'
import { getMessage, messages, type MessageKey } from '@/lib/i18n'

// Sends one file to the server: the parts one after the other, then the check step by step. A request without
// an answer is sent again, so a lost connection never starts the upload over

/** Why nothing moves at the moment. The job tries again by itself, except after the end of the session */
export type Trouble = 'offline' | 'storage' | 'session' | null
export type Progress = { phase: 'uploading' | 'checking'; percent: number; trouble: Trouble }

type Reply<T> = { trouble: Exclude<Trouble, null> } | { outcome: Outcome<T> }

const LONGEST_WAIT = 30_000
/** A dead connection can swallow a request without an error. Longer than one step of the check takes */
export const NOTHING_MOVES = 60_000

class Stopped extends Error {}

export function uploadJob(subjectId: string, file: File, show: (progress: Progress) => void) {
  let progress: Progress = { phase: 'uploading', percent: 0, trouble: null }
  let stopped = false
  let uploadId: string | null = null
  let request: XMLHttpRequest | null = null
  let wake = () => {}

  function update(change: Partial<Progress>) {
    if (stopped) return
    progress = { ...progress, ...change }
    show(progress)
  }

  function send<T>(method: string, url: string, body?: Blob, onBytes?: (bytes: number) => void): Promise<Reply<T>> {
    return new Promise((resolve) => {
      const xhr = (request = new XMLHttpRequest())
      let timer: ReturnType<typeof setTimeout>
      const moves = () => {
        clearTimeout(timer)
        timer = setTimeout(() => xhr.abort(), NOTHING_MOVES)
      }
      xhr.open(method, url)
      xhr.upload.onprogress = (event) => {
        moves()
        onBytes?.(event.loaded)
      }
      // Also after abort(), an error and a time limit, with the status 0
      xhr.onloadend = () => {
        clearTimeout(timer)
        resolve(readReply<T>(xhr))
      }
      moves()
      xhr.send(body)
    })
  }

  /** Waits, or less: until the connection is back, the admin asks to go on, or the job stops */
  const pause = (time: number | null) =>
    new Promise<void>((resolve) => {
      const timer = time === null ? undefined : setTimeout(() => wake(), time)
      wake = () => {
        clearTimeout(timer)
        resolve()
      }
    })

  async function insist<T>(ask: () => Promise<Reply<T>>): Promise<Outcome<T>> {
    for (let wait = 1000; ; wait = Math.min(wait * 2, LONGEST_WAIT)) {
      const reply = await ask()
      if (stopped) throw new Stopped()
      if ('outcome' in reply) {
        update({ trouble: null })
        return reply.outcome
      }
      update({ trouble: reply.trouble })
      await pause(reply.trouble === 'session' ? null : wait)
      if (stopped) throw new Stopped()
    }
  }

  const discard = () => {
    // A failure does no harm: the server removes an unfinished upload after a day
    if (uploadId) void cancelBookUpload({ uploadId }).catch(() => {})
  }

  /** The error as Arabic text, or the ID of the checked upload. Null: the job was stopped */
  async function run(): Promise<{ uploadId: string } | { error: string } | null> {
    const refused = (outcome: Outcome<unknown>) => ({
      error: 'error' in outcome ? getMessage(outcome.error) : messages.books.saveFailed,
    })
    try {
      let started: Awaited<ReturnType<typeof startBookUpload>>
      try {
        started = await startBookUpload({ subjectId, fileName: file.name, sizeBytes: file.size })
      } catch (error) {
        if (isRedirect(error)) throw error
        return { error: messages.books.admin.noConnection }
      }
      if (!started.success) return refused(started)
      const { partBytes } = started.data
      uploadId = started.data.uploadId
      if (stopped) {
        discard()
        return null
      }

      for (let part = 1; (part - 1) * partBytes < file.size; part++) {
        const from = (part - 1) * partBytes
        const bytes = file.slice(from, from + partBytes)
        const outcome = await insist(() =>
          send<null>('PUT', `/api/books/uploads/${uploadId}/parts/${part}`, bytes, (loaded) =>
            update({ percent: percentOf(from + loaded, file.size), trouble: null })
          )
        )
        if (!outcome.success) {
          discard()
          return refused(outcome)
        }
        update({ percent: percentOf(from + bytes.size, file.size) })
      }

      update({ phase: 'checking', percent: 0 })
      for (;;) {
        const outcome = await insist(() =>
          send<{ pageCount: number; pagesReady: number }>('POST', `/api/books/uploads/${uploadId}/check`)
        )
        // A refused file is removed by the server
        if (!outcome.success) return refused(outcome)
        const { pageCount, pagesReady } = outcome.data
        if (pagesReady >= pageCount) return { uploadId }
        update({ percent: percentOf(pagesReady, pageCount) })
      }
    } catch (error) {
      if (error instanceof Stopped) return null
      throw error
    }
  }

  return {
    run,
    /** Tries again at once */
    goOn: () => wake(),
    /** The connection is gone: do not wait until the browser notices it */
    lose: () => request?.abort(),
    /** Ends the job. With `remove`, also its data on the server */
    stop(remove: boolean) {
      stopped = true
      request?.abort()
      wake()
      if (remove) discard()
    },
  }
}

const percentOf = (part: number, whole: number) => Math.min(100, Math.floor((part / whole) * 100))

// A redirect of a Server Action, for example to the login, is thrown and must go on to Next.js
const isRedirect = (error: unknown) => String((error as { digest?: unknown } | null)?.digest).startsWith('NEXT_')

function readReply<T>(xhr: XMLHttpRequest): Reply<T> {
  if (xhr.status === 0) return { trouble: 'offline' }
  // The browser follows the redirect of an ended session to the login page
  if (URL.parse(xhr.responseURL, location.href)?.pathname === '/login') return { trouble: 'session' }
  if (xhr.status >= 500) return { trouble: 'storage' }
  try {
    const outcome = JSON.parse(xhr.responseText) as Outcome<T>
    if (typeof outcome.success === 'boolean') return { outcome }
  } catch {
    // Not an answer of the site, for example of a proxy that refuses the size
  }
  return { outcome: { success: false, error: 'books.saveFailed' satisfies MessageKey } }
}
