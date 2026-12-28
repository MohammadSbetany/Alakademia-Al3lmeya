import { expect, it } from 'vitest'
import { readSource, sourceFiles } from '../source-files'

/** What stands in the brackets of each Promise.all() and the like */
function parallelCalls(source: string): string[] {
  return [...source.matchAll(/\bPromise\s*\.\s*(?:all|allSettled|race|any)\s*\(/g)].map(({ index, 0: call }) => {
    const from = index + call.length
    let open = 1
    let end = from
    while (open > 0 && end < source.length) open += { '(': 1, ')': -1 }[source[end++]] ?? 0
    return source.slice(from, end - 1)
  })
}

// A transaction has one connection. When one of several queries at once fails, Prisma 7 never sends the ones after it, and they
// still end well, with `undefined`: a change would be lost without an error
it('no code sends several queries of one transaction at once', () => {
  const calls = sourceFiles.flatMap((file) => parallelCalls(readSource(file)).map((call) => ({ file, call })))
  expect(calls.length).toBeGreaterThan(5)
  expect(calls.filter(({ call }) => /\btx\b/.test(call)).map(({ file }) => file)).toEqual([])
  expect(parallelCalls('await Promise.all([tx.user.count(), f(tx)]); tx.x()')).toEqual(['[tx.user.count(), f(tx)]'])
})
