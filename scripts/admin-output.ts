import type { CreateAdminResult } from '@/lib/accounts'

type Problem = Extract<CreateAdminResult, { success: false }>['error']

const PROBLEMS: Record<Problem, string> = {
  name: 'The name is missing, longer than 100 characters or contains a phone or ID number.',
  phone: 'The phone number is missing or invalid. Use 05XXXXXXXX.',
  id: 'The ID number is missing or invalid. It has 9 digits.',
  duplicate: 'An account with this ID number already exists.',
  'admin-exists': 'An admin account already exists. Use "npm run create-admin" to add another one.',
}

/** Never prints the phone or ID number: they are the login. Returns the problem, when there is one. */
export function printResult(result: CreateAdminResult): string | void {
  if (!result.success) return `${PROBLEMS[result.error]} Nothing was saved.`
  console.log('Admin account created. The admin can now log in with the phone number and ID number.')
}
