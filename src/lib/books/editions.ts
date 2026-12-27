import { createHash } from 'node:crypto'
import type { Day } from '@/lib/academics'

export type Edition = {
  id: string
  title: string | null
  /** Null: the first edition, for all classes before the second one */
  startYear: { id: string; startDate: Day; endDate: Day } | null
  hiddenAt: Date | null
  currentFileId: string
}

/** The edition with the latest start year that is not after the year of the class (4.5). Also when it is hidden */
export function editionFor<E extends { startYear: { startDate: Day } | null }>(
  editions: E[],
  yearStart: Day
): E | undefined {
  // '' is before every day
  const start = (edition: E) => edition.startYear?.startDate ?? ''
  return editions
    .filter((edition) => start(edition) <= yearStart)
    .reduce<E | undefined>((best, edition) => (best && start(best) >= start(edition) ? best : edition), undefined)
}

/** Another text as soon as anything about the book of a subject changed (13.6). It is no secret and no permission */
export function bookVersion(editions: Edition[]): string {
  const facts = editions
    .map((e) => [e.id, e.title, e.startYear?.id ?? null, e.hiddenAt !== null, e.currentFileId] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1))
  return createHash('sha256').update(JSON.stringify(facts)).digest('hex')
}
