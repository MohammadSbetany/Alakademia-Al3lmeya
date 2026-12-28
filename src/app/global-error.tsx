'use client'

import { Button } from '@/components/ui/Button'
import { messages } from '@/lib/i18n'
import './globals.css'

/**
 * Replaces the whole document when the layout fails.
 * The buttons are plain forms: they load the page again, or the start page, with a new layout.
 */
export default function GlobalErrorPage() {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <title>{messages.failed.title}</title>
      </head>
      <body>
        <main className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-10 text-center">
          <h1 className="text-2xl font-bold">{messages.failed.title}</h1>
          <p role="alert">{messages.failed.text}</p>
          <form>
            <Button type="submit">{messages.failed.retry}</Button>
          </form>
          <form action="/">
            <Button type="submit" variant="secondary">{messages.notFound.toStart}</Button>
          </form>
        </main>
      </body>
    </html>
  )
}
