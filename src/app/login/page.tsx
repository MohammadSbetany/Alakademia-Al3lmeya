import type { Metadata } from 'next'
import { AuthPage } from '@/components/auth/AuthPage'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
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
      {expired !== undefined && <ErrorMessage>{messages.auth.sessionExpired}</ErrorMessage>}
      <p className="text-center">
        {messages.login.firstTime} <TextLink href="/activate">{messages.activate.title}</TextLink>
      </p>
    </AuthPage>
  )
}
