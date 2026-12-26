'use server'

import { headers } from 'next/headers'
import { redirect, RedirectType } from 'next/navigation'
import { z } from 'zod'
import { activateWithCode, dashboardPath, setSessionCookie, type AuthError, type LoginResult } from '@/lib/auth'
import { getTrustedIpAddress, logUnexpectedError } from '@/lib/security'

// A field that is missing, or that is a file, counts as empty
const text = z.string().catch('')
const trimmed = z.string().trim().catch('')

const activationForm = z.object({
  phoneNumber: trimmed,
  idNumber: trimmed,
  code: trimmed,
  // Exactly as typed: a space can be part of a password
  password: text,
  passwordConfirmation: text,
})

export async function activateAccount(_previous: AuthError | null, form: FormData): Promise<AuthError> {
  const input = activationForm.parse(Object.fromEntries(form))
  const ipAddress = getTrustedIpAddress(await headers())
  const result = await orBusy('Activation failed:', () => activateWithCode({ ...input, ipAddress }))
  if (!result.success) return result
  await setSessionCookie(result.data.token, false)
  // Replace, so the back button does not return to the form
  redirect(dashboardPath(result.data.role), RedirectType.replace)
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
