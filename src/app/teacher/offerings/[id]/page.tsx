import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { OfferingStudents } from '@/components/academics/OfferingStudents'
import { BookButtons } from '@/components/books/BookButtons'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { getTeacherOffering } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { bookFinder } from '@/lib/books'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.page.myOfferings }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const texts = messages.academics

export default async function TeacherOfferingPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const offering = await getTeacherOffering(user.id, (await params).id, await searchParams)
  // A wrong ID and the offering of another teacher give the same answer (20.4)
  if (!offering) redirect('/403')
  const bookOf = await bookFinder(user)

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href="/teacher/offerings">{texts.pages.toOfferings}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{offering.subject}</h1>
          <p className="text-muted">
            {texts.semester[offering.semester]} · <bdi dir="ltr">{offering.year}</bdi>
          </p>
        </div>
        <BookButtons book={bookOf(offering.subject, offering.year)} />
        <OfferingStudents offering={offering} />
      </main>
    </>
  )
}
