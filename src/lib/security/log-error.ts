import { countError } from '@/lib/operations/error-count'

// The message of an error is left out, because an error of Prisma can contain the values of the query
export function describeError(error: unknown): string {
  const { name, message, code, stack } = (error ?? {}) as Partial<Error & { code: unknown }>
  // The stack begins with the message, and a value in it can look like a place.
  // A stack with another message is left out: nobody knows where that message ends.
  const text = String(stack)
  const first = String(message ?? '')
  const start = text.indexOf(first)
  const places = start < 0 ? [] : text.slice(start + first.length).split('\n').filter((line) => /^\s+at /.test(line))
  return [`${name} ${typeof code === 'string' ? code : ''}`, ...places].join('\n')
}

/** Logs what is safe to know about an unexpected error: its name, its code and where it happened. Counts it for the alarm */
export function logUnexpectedError(what: string, error: unknown): void {
  countError()
  console.error(`${what} ${describeError(error)}`)
}

/** Other code, for example Next.js, prints whole errors: after this call it prints only the safe part */
export function hideErrorDetails(target: Pick<Console, 'error' | 'warn' | 'log'>): void {
  for (const method of ['error', 'warn', 'log'] as const) {
    const print = target[method].bind(target)
    target[method] = (...values: unknown[]) =>
      print(...values.map((value) => (value instanceof Error ? describeError(value) : value)))
  }
}
