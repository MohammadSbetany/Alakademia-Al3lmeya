import type { Metadata } from 'next'
import { AuthPage } from '@/components/auth/AuthPage'
import { LoginForm } from '@/components/auth/LoginForm'
import { TextLink } from '@/components/ui/TextLink'
import { redirectLoggedIn } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.login.title }

type Props = { searchParams: Promise<{ expired?: string | string[] }> }

export default async function LoginPage({ searchParams }: Props) {
  const { expired } = await searchParams
  await redirectLoggedIn()

  return (
    <AuthPage title={messages.login.title}>
      <LoginForm notice={expired === undefined ? undefined : messages.auth.sessionExpired} />
      <p className="text-center">
        {messages.login.firstTime} <TextLink href="/activate">{messages.activate.title}</TextLink>
      </p>
    </AuthPage>
  )
}
