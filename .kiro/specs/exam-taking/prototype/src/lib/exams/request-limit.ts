const MINUTE = 60_000, MAX = 120

let minute = 0
const counts = new Map<string, number>()

/** 5.8: for each student. In the memory of this server, because it protects the database and nothing depends on it exactly */
export function mayAsk(studentId: string, now: number): boolean {
  if (Math.floor(now / MINUTE) !== minute) { minute = Math.floor(now / MINUTE); counts.clear() }
  const count = (counts.get(studentId) ?? 0) + 1
  counts.set(studentId, count)
  return count <= MAX
}
