import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AddSubjectForm } from '@/components/academics/AddSubjectForm'
import { ClassPeriod } from '@/components/academics/ClassName'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { getAddSubjectData } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.new.addSubject }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function AddSubjectPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const data = await getAddSubjectData((await params).id)
  if (!data) notFound()
  const { semester, subject } = await searchParams
  const { id, name } = data.class
  const texts = messages.academics

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href={`/admin/classes/${id}`}>{texts.pages.toClass}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{texts.new.addSubject}</h1>
          <p className="text-muted">
            {name} · <ClassPeriod {...data.class} />
          </p>
        </div>
        <AddSubjectForm
          classId={id}
          subjects={data.subjects}
          taken={data.taken}
          offerings={data.offerings}
          students={data.students}
          initial={{
            semester: semester === 'SECOND' ? 'SECOND' : 'FIRST',
            // Checked in the form: only a subject that can be added is chosen
            subjectId: typeof subject === 'string' ? subject : '',
          }}
        />
      </main>
    </>
  )
}
