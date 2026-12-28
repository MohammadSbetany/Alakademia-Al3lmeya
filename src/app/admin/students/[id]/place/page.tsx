import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ClassName, classText } from '@/components/academics/ClassName'
import { PlacementForm } from '@/components/academics/PlacementForm'
import { Navigation } from '@/components/layout/Navigation'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Select } from '@/components/ui/Select'
import { TextLink } from '@/components/ui/TextLink'
import { getPlacementPage } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { getFailedStarts } from '@/lib/grades/placement-start'
import { getMessage, messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.new.place }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function PlacementPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const query = await searchParams
  const data = await getPlacementPage((await params).id, query)
  if (!data) notFound()
  const { student, waiting } = data
  const failed = waiting ? await getFailedStarts(student.id, waiting) : {}
  const texts = messages.academics

  return (
    <>
      <Navigation user={user} />
      <main className="page-xl flex flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3 flex flex-wrap">
            <TextLink href="/admin/waiting">{texts.new.toWaiting}</TextLink>
            <TextLink href={`/admin/students/${student.id}`}>{texts.pages.toRecord}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{texts.new.place}</h1>
          <p className="font-bold">
            {student.name}
            {!student.active && <span className="ms-2 text-sm font-normal text-muted">({texts.inactive})</span>}
          </p>
        </div>
        {waiting ? (
          <>
            <div>
              <span className="text-sm text-muted">
                {texts.new.oldClass} · {texts.status[waiting.result]}
              </span>
              <ClassName of={waiting.oldClass} />
            </div>
            {waiting.noFittingClass && <p className="font-bold text-danger">{texts.note.noFittingClass}</p>}
            <form key={waiting.classId} className="flex flex-col gap-3">
              <Select
                label={texts.pages.targetClass}
                name="class"
                options={[
                  { value: '', label: texts.pages.choose },
                  ...waiting.classes.map((row) => ({ value: row.id, label: classText(row) })),
                ]}
                defaultValue={waiting.classId}
              />
              <Button type="submit" variant="secondary" className="sm:self-start">
                {texts.pages.showPlan}
              </Button>
            </form>
            <ErrorMessage>{waiting.error ? getMessage(waiting.error) : undefined}</ErrorMessage>
          </>
        ) : null}
        {/* Stays in place after the placement, to show that it is done */}
        {/* The key is from the address, not from the data: after the placement the data change, the address not */}
        <PlacementForm
          key={String(query.class)}
          studentId={student.id}
          waiting={Boolean(waiting)}
          shown={
            waiting?.plan
              ? { membershipId: waiting.membershipId, classId: waiting.classId, plan: waiting.plan, failed }
              : null
          }
        />
      </main>
    </>
  )
}
