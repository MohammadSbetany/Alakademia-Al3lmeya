import type { Metadata } from 'next'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { dashboardPath, requireAuth } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.forbidden.title }

export default async function ForbiddenPage() {
  const { user } = await requireAuth()

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-10 text-center">
        <h1 className="text-2xl font-bold">{messages.forbidden.title}</h1>
        <p>{messages.auth.forbidden}</p>
        <TextLink href={dashboardPath(user.role)}>{messages.forbidden.toDashboard}</TextLink>
      </main>
    </>
  )
}
