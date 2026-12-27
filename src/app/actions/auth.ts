'use server'

import { headers } from 'next/headers'
import { redirect, RedirectType } from 'next/navigation'
import { z } from 'zod'
import {
  activateWithCode,
  clearSessionCookie,
  dashboardPath,
  deleteSession,
  loginWithPassword,
  readSessionCookie,
  setSessionCookie,
  type AuthError,
  type LoginResult,
} from '@/lib/auth'
import { getTrustedIpAddress, logUnexpectedError } from '@/lib/security'

// A field that is missing, or that is a file, counts as empty
const text = z.string().catch('')

const loginForm = z.object({
  phoneNumber: text,
  idNumber: text,
  password: text,
  // A checkbox is only in the form when it is checked
  rememberMe: z.string().optional().catch(undefined).transform((value) => value !== undefined),
})

const activationForm = z.object({
  phoneNumber: text,
  idNumber: text,
  code: text,
  password: text,
  passwordConfirmation: text,
})

export async function loginUser(_previous: AuthError | null, form: FormData): Promise<AuthError> {
  const input = loginForm.parse(Object.fromEntries(form))
  const ipAddress = getTrustedIpAddress(await headers())
  const result = await orBusy('Login failed:', () => loginWithPassword({ ...input, ipAddress }))
  if (!result.success) return result
  await setSessionCookie(result.data.token, input.rememberMe)
  // Replace, so the back button does not return to the form
  redirect(dashboardPath(result.data.role), RedirectType.replace)
}

export async function activateAccount(_previous: AuthError | null, form: FormData): Promise<AuthError> {
  const input = activationForm.parse(Object.fromEntries(form))
  const ipAddress = getTrustedIpAddress(await headers())
  const result = await orBusy('Activation failed:', () => activateWithCode({ ...input, ipAddress }))
  if (!result.success) return result
  await setSessionCookie(result.data.token, false)
  redirect(dashboardPath(result.data.role), RedirectType.replace)
}

/** Public, so it also works when the session has expired. It can only end the session of this browser. */
export async function logoutUser(): Promise<void> {
  const token = await readSessionCookie()
  try {
    if (token) await deleteSession(token)
  } catch (error) {
    // The browser still forgets the token, and nobody else knows it
    logUnexpectedError('Logout could not delete the session:', error)
  }
  await clearSessionCookie()
  redirect('/login', RedirectType.replace)
}

// When the database fails or is too slow, nobody is logged in, and the form stays usable
async function orBusy(what: string, run: () => Promise<LoginResult>): Promise<LoginResult> {
  try {
    return await run()
  } catch (error) {
    logUnexpectedError(what, error)
    return { success: false, error: 'auth.busy' }
  }
}
