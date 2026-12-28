import { unstable_rethrow } from 'next/navigation'
import { failureKey } from '@/components/connection/patient-fetch'
import type { AccountError, SaveResult } from '@/lib/accounts'

/**
 * Without a connection there is no answer, and the page would crash.
 * This way the form or dialog stays open with what was typed, so admin can try again.
 */
export async function send<R extends SaveResult<unknown>>(action: () => Promise<R>): Promise<R | AccountError> {
  try {
    return await action()
  } catch (error) {
    unstable_rethrow(error) // A redirect, for example to the login page
    return { success: false, error: failureKey(error, 'connection.maybeSaved') }
  }
}
