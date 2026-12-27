import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { EditAccountForm } from '@/components/accounts/EditAccountForm'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { getAccount } from '@/lib/accounts'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.accounts.edit.title }

export default async function EditAccountPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const account = await getAccount((await params).id)
  if (!account) notFound()

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href="/admin/accounts">{messages.accounts.toList}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{messages.accounts.edit.title}</h1>
        </div>
        <p>
          {messages.accounts.role}: {messages.roles[account.role]}
        </p>
        <EditAccountForm account={account} />
      </main>
    </>
  )
}
