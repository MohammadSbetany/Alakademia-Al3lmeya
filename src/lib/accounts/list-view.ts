import { z } from 'zod'
import { Role } from '@/generated/prisma/enums'

// Unknown values count as "all", and a wrong page number as the first page
const listView = z.object({
  role: z.enum(Role).optional().catch(undefined),
  status: z.enum(['active', 'inactive']).optional().catch(undefined),
  page: z.string().regex(/^[1-9]\d{0,8}$/).transform(Number).catch(1),
})

/** The part of the account list that is in the URL. The search text is not, because it can be a phone number. */
export type ListView = z.infer<typeof listView>

/** For the query of the URL and for the filter form */
export function readListView(query: Record<string, unknown>): ListView {
  return listView.parse(query)
}

export function accountListPath({ role, status, page = 1 }: Partial<ListView>): string {
  const query = new URLSearchParams()
  if (role) query.set('role', role)
  if (status) query.set('status', status)
  if (page > 1) query.set('page', String(page))
  return query.size > 0 ? `/admin/accounts?${query}` : '/admin/accounts'
}
