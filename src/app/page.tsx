import { redirect } from 'next/navigation'
import { dashboardPath, requireAuth } from '@/lib/auth'

export default async function HomePage() {
  const { user } = await requireAuth()
  redirect(dashboardPath(user.role))
}
