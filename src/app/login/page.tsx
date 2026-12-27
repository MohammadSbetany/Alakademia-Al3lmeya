import type { Metadata } from 'next'
import { LoginForm } from '@/components/auth/LoginForm'
import { Logo } from '@/components/layout/Logo'
import { redirectLoggedIn } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.login.title }

type Props = { searchParams: Promise<{ expired?: string | string[] }> }

export default async function LoginPage({ searchParams }: Props) {
  const { expired } = await searchParams
  await redirectLoggedIn()

  return (
    <main className="mx-auto flex max-w-md flex-col gap-6 px-4 py-10">
      <header className="flex flex-col items-center gap-1 text-center">
        <Logo className="mb-2 h-24" />
        <p className="font-bold text-primary">{messages.app.name}</p>
        <h1 className="text-2xl font-bold">{messages.login.title}</h1>
      </header>
      <LoginForm notice={expired === undefined ? undefined : messages.auth.sessionExpired} />
    </main>
  )
}
