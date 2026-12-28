import type { Metadata } from 'next'
import { CreateManyForm } from '@/components/accounts/CreateManyForm'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.accounts.many.title }

export default async function CreateManyAccountsPage() {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href="/admin/accounts">{messages.accounts.toList}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{messages.accounts.many.title}</h1>
        </div>
        <CreateManyForm />
      </main>
    </>
  )
}
