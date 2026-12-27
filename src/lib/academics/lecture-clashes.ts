import type { Prisma } from '@/generated/prisma/client'
import { findOfferingClashes } from '@/lib/db/queries/lectures'
import type { Now } from './calendar'
import type { OfferingState } from './state'
import type { Warning } from './warnings'

/** The offerings that the action gives, reopens or moves, and every other one that the person has afterwards */
export type Taken = { touched: string[]; others: string[] }

/** `counting` are the offerings that count for the student after the action, also the touched ones */
export const offeringsTaken = (touched: OfferingState[], counting: OfferingState[]): Taken => ({
  touched: touched.map((o) => o.id),
  others: counting.map((o) => o.id),
})

/**
 * W24, also for many people with one query. The result has the same order as `people`.
 * Each pair of subjects is there once, with the number of lectures (1.5). For an operation that gives a student
 * or teacher another offering (1.6).
 */
export async function clashWarnings(
  tx: Prisma.TransactionClient,
  people: Taken[],
  now: Now
): Promise<Warning[][]> {
  const touched = [...new Set(people.flatMap((p) => p.touched))]
  if (touched.length === 0) return people.map(() => [])
  const all = [...new Set([...touched, ...people.flatMap((p) => p.others)])]
  const clashes = await findOfferingClashes(tx, touched, all, now)
  return people.map((person) => {
    const place = (id: string) => person.touched.indexOf(id)
    const theirs = clashes.filter(({ offeringId, otherId }) => {
      if (place(offeringId) < 0) return false
      // Two touched offerings meet twice in the query, so only the first one counts
      return place(otherId) < 0 ? person.others.includes(otherId) : place(offeringId) < place(otherId)
    })
    const bySubjects = Map.groupBy(theirs, (c) => JSON.stringify([c.subject, c.otherSubject]))
    return [...bySubjects.values()].map((list): Warning => {
      const { subject, otherSubject: other } = list[0]
      return { code: 'W24', params: { subject, other, count: new Set(list.flatMap((c) => c.lectures)).size } }
    })
  })
}
