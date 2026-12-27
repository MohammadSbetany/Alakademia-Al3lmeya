import type { Choice } from '@/lib/exams/attempts'

// The choices on this device that the server has not confirmed (6.3, 6.4): only IDs and numbers, for each attempt alone.
// Every use of the storage can fail, for example in a private window. Then the open page still has them (6.10).
// Several tabs share it, so each change touches only the questions that it is about

const key = (attemptId: string) => `exam-choices:${attemptId}`

/** By the page and the place in it, never by a clock */
export const isNewer = (a: Choice, b: Choice) => a[2] > b[2] || (a[2] === b[2] && a[3] > b[3])

const isChoice = (value: unknown): value is Choice =>
  Array.isArray(value) && value.length === 4 && typeof value[0] === 'string' &&
  value.slice(1).every((number) => Number.isInteger(number) && number > 0) && value[1] <= 4

export function readKept(attemptId: string): Choice[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(key(attemptId)) ?? '[]')
    return Array.isArray(list) ? list.filter(isChoice) : []
  } catch {
    return []
  }
}

/** False when the device does not keep it */
function write(attemptId: string, choices: Choice[]): boolean {
  try {
    if (choices.length > 0) localStorage.setItem(key(attemptId), JSON.stringify(choices))
    else localStorage.removeItem(key(attemptId))
    return true
  } catch {
    return false
  }
}

export function keep(attemptId: string, choice: Choice): boolean {
  const kept = readKept(attemptId)
  if (kept.some((other) => other[0] === choice[0] && isNewer(other, choice))) return true
  return write(attemptId, [...kept.filter((other) => other[0] !== choice[0]), choice])
}

/** The server has these or newer ones */
export function forget(attemptId: string, saved: ReadonlyMap<string, Choice>): void {
  const kept = readKept(attemptId)
  const left = kept.filter((choice) => {
    const answer = saved.get(choice[0])
    return !answer || isNewer(choice, answer)
  })
  if (left.length < kept.length) write(attemptId, left)
}

export const forgetAll = (attemptId: string) => void write(attemptId, [])
