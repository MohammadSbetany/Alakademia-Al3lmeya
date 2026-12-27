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

const MINUTE = 60_000
const written = new Map<string, number>()

/** For what a visitor can cause as often as they like: the same line at most once a minute. The line has nothing of the request */
export function logOnceAMinute(line: string, print: (line: string) => void = console.error): void {
  const now = Date.now()
  if (Math.abs(now - (written.get(line) ?? -Infinity)) < MINUTE) return
  written.set(line, now)
  print(line)
}

const placesOutsideNode = (error: unknown) =>
  describeError(error).split('\n').slice(1).filter((place) => !/node:|<anonymous>/.test(place))

/**
 * An error inside Next.js, without one place in our code or in another package. In a POST request it means that the request
 * was made by hand: a broken text or form, an unknown action, too much data
 */
export function isInsideNext(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  // Node.js itself refuses these, and Next.js does not catch it: TRACE, a broken form, a visitor who went away
  if (/^'\w+' HTTP method is unsupported/.test(error.message)) return true
  if (/multipartFormDataParser|abortIncoming/.test(describeError(error))) return true
  const places = placesOutsideNode(error)
  return places.length > 0 && places.every((place) => /node_modules[/_]next[/_]dist/.test(place))
}

/** Other code, for example Next.js, prints whole errors: after this call it prints only the safe part */
export function hideErrorDetails(target: Pick<Console, 'error' | 'warn' | 'log'>): void {
  for (const method of ['error', 'warn', 'log'] as const) {
    const print = target[method].bind(target)
    target[method] = (...values: unknown[]) => {
      const inside = values.find(isInsideNext)
      if (!inside) return print(...values.map((value) => (value instanceof Error ? describeError(value) : value)))
      const [name] = describeError(inside).split('\n')
      const place = placesOutsideNode(inside)[0]?.trim() ?? ''
      logOnceAMinute(`Error inside Next.js, mostly a broken request: ${name.trim()} ${place}`.trim(), print)
    }
  }
}
