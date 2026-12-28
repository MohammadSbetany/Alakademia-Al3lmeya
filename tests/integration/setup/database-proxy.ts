import { once } from 'node:events'
import { connect, createServer, type AddressInfo, type Socket } from 'node:net'

/** `silent`: the server accepts the connection and never says anything, like a frozen computer */
type Mode = 'forward' | 'refuse' | 'silent'

/** The first message of a connection: its length, the version, and names with their values */
function withoutOptions(message: Buffer): Buffer {
  const parts = message.subarray(8).toString().split('\0')
  const place = parts.indexOf('options')
  if (place < 0 || place % 2 === 1) return message
  parts.splice(place, 2)
  const body = Buffer.from(parts.join('\0'))
  const head = Buffer.from(message.subarray(0, 8))
  head.writeInt32BE(8 + body.length)
  return Buffer.concat([head, body])
}

/**
 * Stands between the site and PostgreSQL, so that a test can switch the database off and on without touching it.
 * `dropOptions`: like a connection pooler that forgets the settings of the connection.
 */
export async function startDatabaseProxy({ mode = 'forward', dropOptions = false }: { mode?: Mode; dropOptions?: boolean } = {}) {
  const open = new Set<Socket>()
  const lost = new WeakSet<Socket>()
  let port = 0
  /** At which query from now on the connections end */
  let cut = 0
  const server = createServer((socket) => {
    open.add(socket)
    socket.on('error', () => {}).on('close', () => open.delete(socket))
    if (mode === 'refuse') return socket.destroy()
    if (mode === 'silent') return socket.resume()
    const database = connect(port, '127.0.0.1')
    database.on('error', () => socket.destroy()).on('close', () => socket.destroy())
    socket.on('close', () => database.destroy())
    socket.once('data', (first) => {
      database.write(dropOptions ? withoutOptions(first) : first)
      socket.on('data', (data) => {
        if (cut > 0 && --cut === 0) database.removeAllListeners('data').once('data', end)
        if (!lost.has(socket)) database.write(data)
      })
    })
    database.on('data', (data) => { if (!lost.has(socket)) socket.write(data) })
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const end = () => open.forEach((socket) => socket.destroy())

  return {
    /** The same address, through this proxy */
    through(url: string): string {
      const address = new URL(url)
      port = Number(address.port || 5432)
      address.hostname = '127.0.0.1'
      address.port = String((server.address() as AddressInfo).port)
      return address.href
    },
    /** Also ends the open connections */
    set(next: Mode) {
      mode = next
      end()
    },
    /**
     * As when the way to the database is cut, or its computer loses its power: the open connections stay open, but nothing
     * goes through them any more, and nobody is told. New connections work
     */
    loseConnections() {
      open.forEach((socket) => lost.add(socket))
    },
    /**
     * Ends all connections once, at this query of `work`. PostgreSQL gets the query, but its answer is lost.
     * False: `work` needed fewer queries
     */
    async cutAt(query: number, work: () => Promise<void>): Promise<boolean> {
      cut = query
      await work()
      const happened = cut === 0
      cut = 0
      return happened
    },
    async stop() {
      server.close()
      end()
      await once(server, 'close')
    },
  }
}
