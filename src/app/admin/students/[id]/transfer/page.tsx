import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ClassName, classText } from '@/components/academics/ClassName'
import { TransferForm } from '@/components/academics/TransferForm'
import { Navigation } from '@/components/layout/Navigation'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { TextLink } from '@/components/ui/TextLink'
import { getTransferPage } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { getMessage, messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.new.transfer }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function TransferPage({ params, searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const query = await searchParams
  const data = await getTransferPage((await params).id, query)
  if (!data) notFound()
  const { student, today, current, classes, classId, date, plan, error } = data
  const texts = messages.academics

  return (
    <>
      <Navigation user={user} />
      <main className="page-xl flex flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href={`/admin/students/${student.id}`}>{texts.pages.toRecord}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{texts.new.transfer}</h1>
          <p className="font-bold">{student.name}</p>
        </div>
        {current ? (
          <>
            <ClassName of={current.class} />
            <form key={`${classId} ${date}`} className="flex flex-col gap-3">
              <Select
                label={texts.pages.targetClass}
                name="class"
                options={[
                  { value: '', label: texts.pages.choose },
                  ...classes.map((row) => ({ value: row.id, label: classText(row) })),
                ]}
                defaultValue={classId}
              />
              <Input label={texts.new.transferDate} type="date" name="date" dir="ltr" max={today} defaultValue={date} />
              <Button type="submit" variant="secondary" className="sm:self-start">
                {texts.pages.showPlan}
              </Button>
            </form>
            <ErrorMessage>{error ? getMessage(error) : undefined}</ErrorMessage>
          </>
        ) : (
          <p className="text-muted">{texts.pages.notInClass}</p>
        )}
        {/* Stays in place after the transfer, to show that it is done */}
        {/* The key is from the address, not from the data: after the transfer the data change, the address not */}
        <TransferForm
          key={`${query.class} ${query.date}`}
          studentId={student.id}
          shown={current && plan ? { membershipId: current.membershipId, classId, date, plan } : null}
        />
      </main>
    </>
  )
}
