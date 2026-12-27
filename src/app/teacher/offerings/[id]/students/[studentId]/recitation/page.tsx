import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { dayText } from '@/components/academics/DateRange'
import { RecitationForm } from '@/components/academics/RecitationForm'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { getTeacherRecitation, hebronDay } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { fillText, messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.pages.recitationLink }

type Props = { params: Promise<{ id: string; studentId: string }> }

const texts = messages.academics

export default async function TeacherRecitationPage({ params }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const { id, studentId } = await params
  const student = await getTeacherRecitation(user.id, id, studentId)
  if (!student) redirect('/403')
  const { recitation } = student

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href={`/teacher/offerings/${id}`}>{texts.pages.toOfferingStudents}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{student.name}</h1>
          <p className="text-muted">{texts.recitation.title}</p>
        </div>
        <p className="rounded-xl border border-line bg-surface p-4 font-bold">
          {recitation
            ? fillText(texts.pages.endedBy, {
                what: texts.recitation[recitation.result],
                date: dayText(recitation.recitedOn),
              })
            : texts.new.noRecitation}
        </p>
        <RecitationForm
          key={studentId}
          studentId={studentId}
          today={hebronDay(new Date())}
          closed={recitation?.result === 'PASSED'}
        />
      </main>
    </>
  )
}
