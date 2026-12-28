import { MAX_WAIT_MS } from '@/lib/db/session-settings'

// The site has ten database connections. Logins get only some of them, so a visitor who sends hundreds of logins at once
// slows down other logins, and never the pages and exams of the people who are already inside
const MAX_AT_ONCE = 4

let running = 0
/** The first one in has the next turn */
const waiting = new Set<() => void>()

/** Runs it when it has its turn. Returns null when that takes too long */
export async function inLoginQueue<T>(run: () => Promise<T>): Promise<T | null> {
  if (running < MAX_AT_ONCE) running++
  else if (!(await waitForTurn())) return null
  try {
    return await run()
  } finally {
    const [next] = waiting
    if (next) next() // It takes this place, so the number stays
    else running--
  }
}

function waitForTurn(): Promise<boolean> {
  return new Promise((resolve) => {
    const end = (isTurn: boolean) => {
      clearTimeout(timer)
      waiting.delete(start)
      resolve(isTurn)
    }
    const start = () => end(true)
    const timer = setTimeout(() => end(false), MAX_WAIT_MS)
    waiting.add(start)
  })
}
