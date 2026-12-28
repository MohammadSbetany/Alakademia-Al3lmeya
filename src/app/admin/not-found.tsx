import { Navigation } from '@/components/layout/Navigation'
import { NotFound } from '@/components/layout/NotFound'
import { findVisitor } from '@/lib/auth'

/** For notFound() in the pages of admin. The other roles get the 403 page, which does not say whether a thing exists */
export default async function AdminNotFoundPage() {
  const user = await findVisitor()

  return (
    <>
      {user && <Navigation user={user} />}
      <NotFound />
    </>
  )
}
