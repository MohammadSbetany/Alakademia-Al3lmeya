'use client'

import { Button } from '@/components/ui/Button'
import { TextLink } from '@/components/ui/TextLink'
import { messages } from '@/lib/i18n'

/** Shows no details of the error: the server has them in its log */
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-10 text-center">
      <h1 className="text-2xl font-bold">{messages.failed.title}</h1>
      <p role="alert">{messages.failed.text}</p>
      <Button onClick={() => retry()}>{messages.failed.retry}</Button>
      <TextLink href="/">{messages.notFound.toStart}</TextLink>
    </main>
  )
}
