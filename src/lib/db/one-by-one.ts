import { PrismaPg } from '@prisma/adapter-pg'

type Connection = Awaited<ReturnType<PrismaPg['connect']>>
type Transaction = Awaited<ReturnType<Connection['startTransaction']>>

/**
 * PrismaPg that sends the queries of a transaction one after the other.
 * Prisma 7 loads several relations of one query at the same time, also in a transaction, where there is only one connection.
 * `pg` 8 lets them wait and shows a deprecation warning, and says that `pg` 9 will not do that any more.
 * Look again with an update to Prisma 8: it connects in another way.
 */
export class OneByOnePg extends PrismaPg {
  override async connect(): Promise<Connection> {
    const connection = await super.connect()
    const start = connection.startTransaction.bind(connection)
    connection.startTransaction = async (level) => oneByOne(await start(level))
    return connection
  }
}

/** In the order in which they come, as `pg` 8 does it. A query that fails does not stop the next one, for example ROLLBACK */
export function oneByOne(tx: Transaction): Transaction {
  let last: Promise<unknown> = Promise.resolve()
  const inTurn = <Q, A>(send: (query: Q) => Promise<A>) => (query: Q): Promise<A> => {
    const answer = last.then(() => send(query))
    last = answer.catch(() => {})
    return answer
  }
  tx.queryRaw = inTurn(tx.queryRaw.bind(tx))
  tx.executeRaw = inTurn(tx.executeRaw.bind(tx))
  return tx
}
