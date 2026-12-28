import type { Metadata } from 'next'
import { WaitingList } from '@/components/academics/WaitingList'
import { Navigation } from '@/components/layout/Navigation'
import { TextLink } from '@/components/ui/TextLink'
import { getWaitingPage, hebronDay } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { db } from '@/lib/db'
import { stoppedMoves } from '@/lib/grades/automatic'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.academics.page.waiting }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export default async function WaitingPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const data = await getWaitingPage(await searchParams)
  const texts = messages.academics
  // Spec 8, 10.3: asked here, because pages of students also use the file of getWaitingPage(). A deactivated student is tried again on return (10.4)
  const active = data.students.filter((s) => s.active).map((s) => s.studentId)
  const stopped = Object.fromEntries(await stoppedMoves(db, active, hebronDay(new Date())))

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
        <div>
          <h1 className="text-2xl font-bold">{texts.page.waiting}</h1>
          <div className="-ms-3">
            <TextLink href={data.withInactive ? '/admin/waiting' : '/admin/waiting?inactive=1'}>
              {data.withInactive ? texts.new.hideInactive : texts.new.showInactive}
            </TextLink>
          </div>
        </div>
        {/* A choice made with the deactivated students is not kept without them */}
        <WaitingList key={String(data.withInactive)} {...data} stopped={stopped} />
      </main>
    </>
  )
}
