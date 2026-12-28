import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { LectureForm } from '@/components/lectures/LectureForm'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { getAdminLecture } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.lectures.new.edit }

type Props = { params: Promise<{ id: string }> }

export default async function EditLecturePage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const found = await getAdminLecture((await params).id)
  if (!found) notFound()
  const { id, day, start, end, status, subject } = found.lecture
  // A cancelled lecture and a mistake cannot be changed (4.7)
  if (status !== 'SCHEDULED') redirect(`/admin/lectures/${id}`)

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-md flex-col gap-4 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href={`/admin/lectures/${id}`}>{messages.lectures.new.toLecture}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{messages.lectures.new.edit}</h1>
          <p className="font-bold wrap-anywhere">{subject}</p>
        </div>
        <LectureForm lecture={{ id, day, start, end, status }} />
      </main>
    </>
  )
}
