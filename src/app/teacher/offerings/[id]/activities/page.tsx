import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { ActivitiesForm } from '@/components/grades/ActivitiesForm'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { oneState } from '@/lib/db/one-state'
import { activitiesPage } from '@/lib/db/queries/grade-pages'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.grades.activitiesTitle }

type Props = { params: Promise<{ id: string }> }

export default async function TeacherActivitiesPage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const { id } = await params
  const found = await oneState((tx) => activitiesPage(tx, { id: user.id, role: 'TEACHER' }, id, new Date()))
  // A wrong ID and the offering of another teacher give the same answer (14.3)
  if (!found) redirect('/403')
  const { offering, percentage, rows } = found

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href={`/teacher/offerings/${offering.id}`}>{messages.grades.toOffering}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{messages.grades.activitiesTitle}</h1>
          <p className="text-muted">
            {offering.subject} · {messages.academics.semester[offering.semester]} · <bdi dir="ltr">{offering.year}</bdi>
          </p>
        </div>
        <ActivitiesForm key={offering.id} offeringId={offering.id} percentage={percentage} rows={rows} />
      </main>
    </>
  )
}
