import { Navigation } from '@/components/layout/Navigation'
import { NotFound } from '@/components/layout/NotFound'
import { findVisitor } from '@/lib/auth'

/**
 * For notFound() in the pages of admin. The other roles get the 403 page, which does not say whether a thing exists.
 * Next.js sends this page along with every answer under /admin, so a refused one gets no navigation
 */
export default async function AdminNotFoundPage() {
  const user = await findVisitor()

  return (
    <>
      {user?.role === 'ADMIN' && <Navigation user={user} />}
      <NotFound />
    </>
  )
}
