import { z } from 'zod'
import type { Difficulty } from './content'

export type BankFilter = {
  /** Not in the URL: search-cookie.ts */
  search?: string
  difficulty?: Difficulty
  hidden?: boolean
  /** In an exam that the user may open */
  used?: boolean
  /** Added by the viewer */
  mine?: boolean
}

const yesNo = z.enum(['yes', 'no']).transform((value) => value === 'yes').optional().catch(undefined)

// Unknown values count as "all", and a wrong page number as the first page
const bankView = z.object({
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional().catch(undefined),
  hidden: yesNo,
  used: yesNo,
  mine: yesNo,
  page: z.string().regex(/^[1-9]\d{0,8}$/).transform(Number).catch(1),
})

/** The part of a bank page that is in the URL */
export type BankView = z.infer<typeof bankView>

/** For the query of the URL and for the filter form */
export const readBankView = (query: Record<string, unknown>): BankView => bankView.parse(query)

export function bankPath(area: 'admin' | 'teacher', subjectId: string, view: Partial<BankView> = {}): string {
  const query = new URLSearchParams()
  if (view.difficulty) query.set('difficulty', view.difficulty)
  for (const name of ['hidden', 'used', 'mine'] as const) {
    if (view[name] !== undefined) query.set(name, view[name] ? 'yes' : 'no')
  }
  if (view.page && view.page > 1) query.set('page', String(view.page))
  return `/${area}/question-bank/${subjectId}${query.size > 0 ? `?${query}` : ''}`
}
