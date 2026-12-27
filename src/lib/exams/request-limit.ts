const MINUTE = 60_000
const MAX = 120

type Counter = { minute: number; counts: Map<string, number> }
// One counter for all routes, however they are built
const shared = globalThis as typeof globalThis & { examRequests?: Counter }

/**
 * 5.8: for each student, over the three routes of an attempt and the makeup request. In the memory of this server,
 * because it protects the database and nothing depends on it exactly
 */
export function mayAsk(studentId: string, now: number): boolean {
  const minute = Math.floor(now / MINUTE)
  // Checking the session can take a request over the edge of a minute. It counts in the new one, and does not empty it.
  // Anything else means that the clock of the server was changed
  const passed = shared.examRequests ? shared.examRequests.minute - minute : NaN
  if (passed !== 0 && passed !== 1) shared.examRequests = { minute, counts: new Map() }
  const { counts } = shared.examRequests!
  const count = (counts.get(studentId) ?? 0) + 1
  counts.set(studentId, count)
  return count <= MAX
}
