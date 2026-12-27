import { refresh } from 'next/cache'
import { headers } from 'next/headers'
import type { z } from 'zod'
import type { Role } from '@/generated/prisma/client'
import { requireAuth } from '@/lib/auth'
import { getTrustedIpAddress, logUnexpectedError } from '@/lib/security'
import { fail, type Outcome, type UserContext } from './change'

/**
 * The first line of every Server Action of the academic structure. Visitors are redirected to the login.
 * Null: this role may not run the action, so it returns fail('auth.actionForbidden') at once (20.2).
 * The person always comes from the session, never from the input.
 */
export async function authorizeChange(allowedRoles: Role[]): Promise<UserContext | null> {
  const { user } = await requireAuth()
  if (!allowedRoles.includes(user.role)) return null
  return {
    actor: { id: user.id, role: user.role, fromSession: true },
    ipAddress: getTrustedIpAddress(await headers()),
    clock: () => new Date(),
  }
}

/**
 * The rest of every Server Action: checks the input, runs the operation, and shows the new data on the page.
 * `then` replaces the last step, for example with a redirect to a new page.
 * An operation can have more answers than an Outcome, for example SaveOutcome of the question bank.
 */
export async function runAction<S extends z.ZodType, A extends Outcome<unknown> | { success: false }>(
  ctx: UserContext,
  schema: S,
  raw: unknown,
  operation: (ctx: UserContext, input: z.output<S>) => Promise<A>,
  then: (data: Extract<A, { success: true }>['data']) => void = () => refresh()
): Promise<A | ReturnType<typeof fail>> {
  const input = schema.safeParse(raw)
  // The forms of the site send only what these schemas allow
  if (!input.success) return fail('academics.staleData')
  let outcome: A
  try {
    outcome = await operation(ctx, input.data)
  } catch (error) {
    // Nothing was saved, and the form keeps its values
    logUnexpectedError('A change of the academic structure failed:', error)
    return fail('auth.busy')
  }
  if (outcome.success) then(outcome.data)
  return outcome
}
