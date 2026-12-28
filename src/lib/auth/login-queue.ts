// The site has ten database connections. Logins get only some of them, so a visitor who sends hundreds of logins at once
// slows down other logins, and never the pages and exams of the people who are already inside
const MAX_AT_ONCE = 4
/**
 * A class that logs in at the same moment waits here, and nobody of it is refused: 500 students need 4 to 7 seconds. Waiting
 * takes no connection. The login form gives up after 30 seconds, and the login itself needs some of them
 */
const MAX_QUEUE_MS = 20_000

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
    const timer = setTimeout(() => end(false), MAX_QUEUE_MS)
    waiting.add(start)
  })
}
