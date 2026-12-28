import type { Metadata } from 'next'
import { NotFound } from '@/components/layout/NotFound'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.notFound.title }

/** For notFound() in a page. Next.js sends it along with every page of the site, so it has no navigation and asks nothing */
export default function NotFoundPage() {
  return <NotFound />
}
