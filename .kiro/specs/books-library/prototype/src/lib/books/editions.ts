import { createHash } from 'node:crypto'
import type { Day } from '@/lib/academics/calendar'

export type Edition = {
  id: string
  title: string | null
  /** Null: the first edition */
  startYear: { id: string; startDate: Day; endDate: Day } | null
  hiddenAt: Date | null
  currentFileId: string
}

/** The edition with the latest start year that is not after the year of the class */
export function editionFor<E extends Pick<Edition, 'startYear'>>(editions: E[], yearStart: Day): E | undefined {
  const start = (e: E) => e.startYear?.startDate ?? ''
  return editions.filter((e) => start(e) <= yearStart).sort((a, b) => (start(a) < start(b) ? 1 : -1))[0]
}

/** Different as soon as anything about the book of a subject changed (13.6). It is no secret and no permission */
export function bookVersion(editions: Edition[]): string {
  const facts = editions
    .map((e) => [e.id, e.title, e.startYear?.id ?? null, e.hiddenAt !== null, e.currentFileId])
    .sort((a, b) => (a[0]! < b[0]! ? -1 : 1))
  return createHash('sha256').update(JSON.stringify(facts)).digest('hex')
}
