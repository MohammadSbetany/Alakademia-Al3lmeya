import type { Metadata } from 'next'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { dashboardPath, requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.tab.bookProblem }

// The reasons of the download route. Anything else gets the general text
const TEXTS: Record<string, string> = {
  hidden: messages.books.hidden,
  updated: messages.books.updated,
  storage: messages.books.openFailed,
}

type Props = { searchParams: Promise<{ reason?: string | string[] }> }

/** After a refused download. It says nothing about any book */
export default async function BookProblemPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN', 'TEACHER', 'STUDENT'])

  const { reason } = await searchParams
  const text = typeof reason === 'string' && Object.hasOwn(TEXTS, reason) ? TEXTS[reason] : messages.books.openFailed

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-10 text-center">
        <h1 className="text-xl font-bold">{text}</h1>
        <TextLink href={dashboardPath(user.role)}>{messages.forbidden.toDashboard}</TextLink>
      </main>
    </>
  )
}
