/**
 * Logs what is safe to know about an unexpected error: its name, its code and where it happened.
 * Its message is left out, because an error of Prisma can contain the values of the query.
 */
export function logUnexpectedError(what: string, error: unknown): void {
  const { name, code, stack } = (error ?? {}) as Partial<Error & { code: unknown }>
  const places = String(stack).split('\n').filter((line) => /^\s+at /.test(line))
  console.error([`${what} ${name} ${typeof code === 'string' ? code : ''}`, ...places].join('\n'))
}
