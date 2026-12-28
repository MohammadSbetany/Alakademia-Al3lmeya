import { TextLink } from '@/components/ui/TextLink'
import { messages } from '@/lib/i18n'

/** The text for an address without a page */
export function NotFound() {
  return (
    <main className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-10 text-center">
      <h1 className="text-2xl font-bold">{messages.notFound.title}</h1>
      <TextLink href="/">{messages.notFound.toStart}</TextLink>
    </main>
  )
}
