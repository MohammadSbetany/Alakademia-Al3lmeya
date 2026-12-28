import { PrismaClient } from '@/generated/prisma/client'

/**
 * A transaction has one connection, so its queries must run one after the other. Two faults make a test fail:
 * the warning of `pg` (it comes once in each test file, and only when three queries meet), and two queries of our own code
 * at once in one transaction, for example with Promise.all. Prisma 7.10 puts these in a row, but when one fails, it never sends
 * the ones after it, and they still end well, with `undefined`.
 */
const faults: string[] = []

/** In the log of another process, such as the built server or a script */
export const PG_WARNING = /client\.query\(\) when the client is already executing/

process.on('warning', ({ message }) => {
  if (PG_WARNING.test(message)) faults.push(message)
})

type Request = { clientMethod: string; transaction?: { kind: string; id: string } }
type Requests = { _request?: (request: Request) => Promise<unknown> }

// Every query of a client comes through here, also those of a transaction. one-query-at-a-time.test.ts proves that it still does
const requests = PrismaClient.prototype as Requests
const send = requests._request
if (!send) throw new Error('Prisma has changed: find a new way to see the queries of a transaction')
const running = new Map<string, string[]>()
requests._request = async function (request) {
  const { clientMethod: name, transaction } = request
  if (transaction?.kind !== 'itx') return send.call(this, request)
  const others = running.get(transaction.id) ?? []
  if (others.length > 0) faults.push(`${name} was sent while ${others.join(', ')} still ran in the same transaction`)
  running.set(transaction.id, [...others, name])
  try {
    return await send.call(this, request)
  } finally {
    const left = running.get(transaction.id)!
    left.splice(left.indexOf(name), 1)
    if (left.length === 0) running.delete(transaction.id)
  }
}

/** Empties the list */
export const queryFaults = () => faults.splice(0)

export function checkOutput(output: string): void {
  if (PG_WARNING.test(output)) throw new Error('Another process sent two queries at once on one connection:\n' + output)
}
