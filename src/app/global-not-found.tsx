import type { Metadata } from 'next'
import { Navigation } from '@/components/layout/Navigation'
import { NotFound } from '@/components/layout/NotFound'
import { findVisitor } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import RootLayout from './layout'

export const metadata: Metadata = { title: messages.notFound.title }

/** For an address that no page has. Next.js draws it without the layout */
export default async function GlobalNotFoundPage() {
  // Reading the cookie also keeps this page out of the build. There it would get no nonce, and the browser would block its scripts
  const user = await findVisitor()

  return (
    <RootLayout>
      {user && <Navigation user={user} />}
      <NotFound />
    </RootLayout>
  )
}
