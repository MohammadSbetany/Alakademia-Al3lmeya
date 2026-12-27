'use server'

import { headers } from 'next/headers'
import { redirect, RedirectType } from 'next/navigation'
import { z } from 'zod'
// Not from the index, which can reactivate an account and so reaches the grades. The reason is below
import { deletePersonSearches } from '@/lib/accounts/search-cookie'
import {
  clearSessionCookie,
  dashboardPath,
  deleteSession,
  examPath,
  loginWithNumbers,
  readExamId,
  readSessionCookie,
  setSessionCookie,
  type AuthError,
  type LoginResult,
} from '@/lib/auth'
import { asForm } from '@/lib/http/as-form'
// Not from the index: student pages have the logout button, and must not reach the correct answers
import { deleteQuestionSearches } from '@/lib/question-bank/search-cookie'
import { getTrustedIpAddress, logUnexpectedError } from '@/lib/security'

// A field that is missing, or that is a file, counts as empty
const text = z.string().catch('')

const loginForm = z.object({
  phoneNumber: text,
  idNumber: text,
  // A checkbox is only in the form when it is checked
  rememberMe: z.string().optional().catch(undefined).transform((value) => value !== undefined),
})

export async function loginUser(_previous: AuthError | null, raw: FormData): Promise<AuthError> {
  const form = asForm(raw)
  const input = loginForm.parse(Object.fromEntries(form))
  const ipAddress = getTrustedIpAddress(await headers())
  const result = await orBusy(() => loginWithNumbers({ ...input, ipAddress }))
  if (!result.success) return result
  // Also here: the session of the person before can have ended without a logout
  await forgetSearches()
  await setSessionCookie(result.data.token, input.rememberMe)
  const examId = readExamId(form.get('exam'))
  // Replace, so the back button does not return to the form
  redirect(examId ? examPath(examId) : dashboardPath(result.data.role), RedirectType.replace)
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
  await forgetSearches()
  redirect('/login', RedirectType.replace)
}

/** They can be a name or a phone number, and the next person may use the same browser */
async function forgetSearches(): Promise<void> {
  await deletePersonSearches()
  await deleteQuestionSearches()
}

// When the database fails or is too slow, nobody is logged in, and the form stays usable
async function orBusy(run: () => Promise<LoginResult>): Promise<LoginResult> {
  try {
    return await run()
  } catch (error) {
    logUnexpectedError('Login failed:', error)
    return { success: false, error: 'auth.busy' }
  }
}
