import type { Metadata } from 'next'
import { CreateAccountForm } from '@/components/accounts/CreateAccountForm'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.accounts.create.title }

export default async function CreateAccountPage() {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href="/admin/accounts">{messages.accounts.toList}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{messages.accounts.create.title}</h1>
        </div>
        <CreateAccountForm />
      </main>
    </>
  )
}
