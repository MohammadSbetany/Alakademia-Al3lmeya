import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { OfferingSheets } from '@/components/lectures/OfferingSheets'
import { Navigation } from '@/components/layout/Navigation'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { getOfferingSheets } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.lectures.sheet.title }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function AdminSheetPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { id } = await params
  const sheets = await getOfferingSheets(null, id, await searchParams)
  if (!sheets) notFound()

  return (
    <>
      <Navigation user={user} />
      <OfferingSheets sheets={sheets} offering={`/admin/offerings/${id}`} />
    </>
  )
}
