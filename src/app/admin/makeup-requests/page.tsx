import type { Metadata } from 'next'
import { RequestCard } from '@/components/exams/RequestCard'
import { shownRequest } from '@/components/exams/request-view'
import { Navigation } from '@/components/layout/Navigation'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Pagination } from '@/components/ui/Pagination'
import { requireAuth, requireRole } from '@/lib/auth'
import { getMakeupRequests } from '@/lib/exams'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.makeups.requestsTitle }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export default async function MakeupRequestsPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { rows, page, pages } = await getMakeupRequests({ id: user.id, role: 'ADMIN' }, await searchParams)

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
        <h1 className="text-2xl font-bold">{messages.makeups.requestsTitle}</h1>
        {rows.length === 0 && <EmptyNote text={messages.makeups.noRequests} hint={messages.emptyHint.requests} />}
        <ul className="grid gap-3 lg:grid-cols-2">
          {rows.map((row) => (
            <li key={row.id}>
              <RequestCard request={shownRequest(row, true)} />
            </li>
          ))}
        </ul>
        <Pagination
          page={page}
          pages={pages}
          href={(number) => (number > 1 ? `/admin/makeup-requests?page=${number}` : '/admin/makeup-requests')}
        />
      </main>
    </>
  )
}
