import type { Metadata } from 'next'
import { YearSummary } from '@/components/grades/YearSummary'
import { Navigation } from '@/components/layout/Navigation'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { oneState } from '@/lib/db/one-state'
import { lastYearOutcome } from '@/lib/db/queries/year-outcome'
import { fillText, formatDateTime, messages } from '@/lib/i18n'

const texts = messages.grades

export const metadata: Metadata = { title: texts.lastRelease }

/** 10.13: the summary of the last release again, with the numbers of now. Nothing is saved for it */
export default async function LastReleasePage() {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])
  const last = await oneState((tx) => lastYearOutcome(tx, new Date()))

  return (
    <>
      <Navigation user={user} />
      <main className="page-3xl flex flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href="/admin/grades/release">{texts.toRelease}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{texts.lastRelease}</h1>
        </div>
        {last ? (
          <>
            <p>{fillText(texts.releasedAt, { date: formatDateTime(last.releasedAt) })}</p>
            {last.year ? <YearSummary of={last.year} /> : <p>{texts.noYearEnded}</p>}
          </>
        ) : (
          <EmptyNote text={texts.noRelease} hint={messages.emptyHint.lastRelease} />
        )}
      </main>
    </>
  )
}
