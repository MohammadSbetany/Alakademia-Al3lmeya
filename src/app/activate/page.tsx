import type { Metadata } from 'next'
import { ActivationForm } from '@/components/auth/ActivationForm'
import { AuthPage } from '@/components/auth/AuthPage'
import { TextLink } from '@/components/ui/TextLink'
import { redirectLoggedIn } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.activate.title }

export default async function ActivatePage() {
  await redirectLoggedIn()

  return (
    <AuthPage title={messages.activate.title}>
      <p>{messages.activate.intro}</p>
      <ActivationForm />
      <p className="text-center">
        {messages.activate.haveAccount} <TextLink href="/login">{messages.login.title}</TextLink>
      </p>
    </AuthPage>
  )
}
