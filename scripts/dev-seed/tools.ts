import { createHash } from 'node:crypto'
import { hebronMoment, type ChangeContext, type Day, type Outcome } from '@/lib/academics'
import type { People, Person } from './people'
import type { School } from './academics'

/** What every part of the seed gets */
export type World = School & {
  now: Date
  today: Day
  people: People
  /** Parts that were left out, with the reason. Shown at the end */
  skipped: string[]
}

/** An operation refused. The message is a key of the messages file, so it holds no personal data */
export class SeedError extends Error {}

/** What an operation gave. The warnings of the academic rules are accepted: this is only test data */
export async function done<T>(run: (confirmed: string[]) => Promise<Outcome<T>>): Promise<T> {
  let outcome = await run([])
  if (!outcome.success && 'warnings' in outcome) outcome = await run(outcome.warnings.map((w) => w.fingerprint))
  if (!outcome.success) throw new SeedError('error' in outcome ? outcome.error : 'warnings')
  return outcome.data
}

/** At the same time, because it is faster. All of them come to their end, also when one is refused */
export async function together(runs: Promise<void>[]): Promise<void> {
  const refused = (await Promise.allSettled(runs)).filter((run) => run.status === 'rejected').map((run) => run.reason)
  if (refused.length > 0) throw refused.find((error) => !(error instanceof SeedError)) ?? refused[0]
}

/** This person, at this moment */
export const as = ({ id, role }: Person, moment: Date): ChangeContext =>
  ({ actor: { id, role }, ipAddress: null, clock: () => moment })

const MINUTE = 60_000
export const minutesAfter = (moment: Date, minutes: number): Date => new Date(moment.getTime() + minutes * MINUTE)
export const hoursAfter = (moment: Date, hours: number): Date => minutesAfter(moment, hours * 60)
/** The start of this hour. The clock in Hebron is always a full number of hours away */
export const fullHour = (moment: Date): Date => new Date(Math.floor(moment.getTime() / (60 * MINUTE)) * 60 * MINUTE)

export const addDays = (day: Day, days: number): Day =>
  new Date(Date.parse(day) + days * 24 * 60 * MINUTE).toISOString().slice(0, 10)
export const earlier = (a: Day, b: Day): Day => (a < b ? a : b)
export const later = (a: Day, b: Day): Day => (a > b ? a : b)

/** This time of a day that has passed or is today, but never after now: a seed in the night must not write into the future */
export function pastMoment(now: Date, day: Day, time = '09:00'): Date {
  const moment = hebronMoment(day, time)
  return moment < now ? moment : now
}

/** The same ID in every run, for the operations that take the ID from the form. So a second run finds what the first one made */
export function seedId(...parts: string[]): string {
  const hex = createHash('sha256').update(['dev-seed', ...parts].join(' ')).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}
