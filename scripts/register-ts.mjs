// Lets Node.js run the scripts: it removes the types itself, but does not know
// the `@/` alias or imports without a file extension
import { registerHooks } from 'node:module'

const src = new URL('../src/', import.meta.url)
const ENDINGS = ['', '.ts', '/index.ts', '.js']

registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith('@/') ? new URL(specifier.slice(2), src).href : specifier
    let firstError
    for (const ending of ENDINGS) {
      try {
        return nextResolve(target + ending, context)
      } catch (error) {
        firstError ??= error
      }
    }
    throw firstError
  },
})
