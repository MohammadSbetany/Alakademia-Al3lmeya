import type { Metadata } from 'next'
import { Suspense } from 'react'
import { SkeletonCards } from '@/components/grades/SkeletonCards'
import { Navigation } from '@/components/layout/Navigation'
import { SiteStatus } from '@/components/operations/SiteStatus'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'

export const metadata: Metadata = { title: messages.siteStatus.title }

export default async function SiteStatusPage() {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-2xl flex-col gap-5 px-4 py-6">
        <h1 className="text-2xl font-bold">{messages.siteStatus.title}</h1>
        {/* A slow database can take 5 seconds */}
        <Suspense fallback={<SkeletonCards />}>
          <SiteStatus />
        </Suspense>
      </main>
    </>
  )
}
