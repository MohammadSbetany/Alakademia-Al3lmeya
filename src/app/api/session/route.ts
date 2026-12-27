import { requireAuth } from '@/lib/auth'

/** Every open page asks this (SessionWatch). Only the account ID of the person who asks, so the page knows if it is still theirs */
export async function GET(): Promise<Response> {
  const { user } = await requireAuth()
  return Response.json({ user: user.id })
}
