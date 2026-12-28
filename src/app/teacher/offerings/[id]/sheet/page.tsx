import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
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

export default async function TeacherSheetPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const { id } = await params
  const sheets = await getOfferingSheets(user.id, id, await searchParams)
  // A wrong ID and the offering of another teacher give the same answer (11.4)
  if (!sheets) redirect('/403')

  return (
    <>
      <Navigation user={user} />
      <OfferingSheets sheets={sheets} offering={`/teacher/offerings/${id}`} />
    </>
  )
}
