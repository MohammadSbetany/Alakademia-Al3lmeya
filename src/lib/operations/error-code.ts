/** The code of PostgreSQL, of Prisma or of the network. Never the message */
export function errorCode(error: unknown): string {
  const { name, code, meta } = (error ?? {}) as {
    name?: string
    code?: string
    meta?: { driverAdapterError?: { cause?: { originalCode?: string; kind?: string } } }
  }
  const cause = meta?.driverAdapterError?.cause
  return cause?.originalCode ?? cause?.kind ?? code ?? name ?? 'unknown error'
}
