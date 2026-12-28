import type { Metadata } from 'next'
import { AccountFilters } from '@/components/accounts/AccountFilters'
import { AccountList } from '@/components/accounts/AccountList'
import { Navigation } from '@/components/layout/Navigation'
import { FoundNews } from '@/components/ui/Announcer'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { Pagination } from '@/components/ui/Pagination'
import { accountListPath, listAccounts, readAccountSearch, readListView } from '@/lib/accounts'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.accounts.title }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export default async function AccountsPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const view = readListView(await searchParams)
  const search = await readAccountSearch()
  const active = view.status && view.status === 'active'
  const { accounts, total, page, pages } = await listAccounts({ search, role: view.role, active }, view.page)

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">{messages.accounts.title}</h1>
          <div className="flex flex-wrap gap-3">
            <ButtonLink href="/admin/accounts/create">{messages.accounts.create.title}</ButtonLink>
            <ButtonLink href="/admin/accounts/create-many" variant="secondary">{messages.accounts.many.title}</ButtonLink>
          </div>
        </div>
        <AccountFilters search={search} view={view} />
        <FoundNews view={[search, view.role, view.status].join('|')} count={accounts.length} />
        <p className="text-muted">
          {messages.accounts.list.count} {total}
        </p>
        {/* A new list forgets the message of the last change */}
        <AccountList key={JSON.stringify([search, view])} accounts={accounts} ownId={user.id} />
        <Pagination page={page} pages={pages} href={(number) => accountListPath({ ...view, page: number })} />
      </main>
    </>
  )
}
