import type { Metadata } from 'next'
import { connection } from 'next/server'
import { TextLink } from '@/components/ui/TextLink'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.notFound.title }

export default async function NotFoundPage() {
  // A page made during the build has no nonce, so the browser would block its scripts
  await connection()

  return (
    <main className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-10 text-center">
      <h1 className="text-2xl font-bold">{messages.notFound.title}</h1>
      <TextLink href="/">{messages.notFound.toStart}</TextLink>
    </main>
  )
}
