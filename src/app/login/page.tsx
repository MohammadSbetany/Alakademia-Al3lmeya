import type { Metadata } from 'next'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.login.title }

type Props = { searchParams: Promise<{ expired?: string | string[] }> }

export default async function LoginPage({ searchParams }: Props) {
  const { expired } = await searchParams

  return (
    <main className="mx-auto flex max-w-md flex-col gap-6 px-4 py-10">
      <header className="flex flex-col gap-1 text-center">
        <p className="font-bold text-primary">{messages.app.name}</p>
        <h1 className="text-2xl font-bold">{messages.login.title}</h1>
      </header>
      {expired !== undefined && <ErrorMessage>{messages.auth.sessionExpired}</ErrorMessage>}
    </main>
  )
}
