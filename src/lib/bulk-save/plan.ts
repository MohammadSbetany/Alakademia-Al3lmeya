/**
 * Many values that one person changes on one page and saves together: attendance, later grades and recitations.
 * `seen` has every value that may be saved now as far as the page knows: the one it showed, and the ones it sent
 * without getting an answer.
 */
export type Choice<V> = { id: string; value: V; seen: V[] }
export type Conflict<V> = { id: string; value: V }

export type BulkPlan<V> = {
  save: { id: string; old: V; value: V }[]
  /** Another person saved something else in the meantime. `value` is what is saved now */
  conflicts: Conflict<V>[]
  /** Not in `stored`: may not be changed here */
  unknown: string[]
}

/** Pure. `stored` is read after the lock, and has only what this person may change */
export function planBulk<V>(stored: ReadonlyMap<string, V>, choices: Choice<V>[]): BulkPlan<V> {
  const plan: BulkPlan<V> = { save: [], conflicts: [], unknown: [] }
  for (const { id, value, seen } of choices) {
    if (!stored.has(id)) { plan.unknown.push(id); continue }
    const old = stored.get(id)!
    if (old === value) continue // Already so, for example after a lost answer
    if (seen.includes(old)) plan.save.push({ id, old, value })
    else plan.conflicts.push({ id, value: old })
  }
  return plan
}
