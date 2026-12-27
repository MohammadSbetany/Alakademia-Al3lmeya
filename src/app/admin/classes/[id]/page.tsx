import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ClassPeriod } from '@/components/academics/ClassName'
import { ClassStudents } from '@/components/academics/ClassStudents'
import { ClassSubjects } from '@/components/academics/ClassSubjects'
import { NextClassForm } from '@/components/academics/NextClassForm'
import { Navigation } from '@/components/layout/Navigation'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { TextLink } from '@/components/ui/TextLink'
import { getClassPage, getClassStudents, hebronDay } from '@/lib/academics'
import { readClassSearch } from '@/lib/accounts'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.new.classes }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function ClassPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const found = await getClassPage((await params).id)
  if (!found) notFound()
  const { id, name } = found.class
  const search = await readClassSearch(id)
  const students = await getClassStudents(id, await searchParams, search)
  const texts = messages.academics

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href="/admin/classes">{texts.pages.toClasses}</TextLink>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold">{name}</h1>
              <p className="text-muted">
                <ClassPeriod {...found.class} />
              </p>
            </div>
            <ButtonLink href={`/admin/classes/${id}/edit`} variant="secondary">
              {texts.pages.editClass}
            </ButtonLink>
          </div>
        </div>
        <ClassSubjects classId={id} subjects={found.subjects} />
        <ClassStudents classId={id} search={search} today={hebronDay(new Date())} {...students} />
        {found.class.studyYear < 4 && (
          <section className="max-w-xl rounded-xl border border-line bg-surface p-4">
            <NextClassForm key={id} classId={id} nextClasses={found.nextClasses} nextClassId={found.nextClassId} />
          </section>
        )}
      </main>
    </>
  )
}
