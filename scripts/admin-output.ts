import type { CreateAdminResult } from '@/lib/accounts'

type Problem = Extract<CreateAdminResult, { success: false }>['error']

const PROBLEMS: Record<Problem, string> = {
  name: 'The name is missing or longer than 100 characters.',
  phone: 'The phone number is missing or invalid. Use 05XXXXXXXX.',
  id: 'The ID number is missing or invalid. It has 9 digits.',
  duplicate: 'An account with this ID number already exists.',
  'admin-exists': 'An admin account already exists. Use "npm run create-admin" to add another one.',
}

/** The code goes to stdout once, and nowhere else. Returns the problem, when there is one. */
export function printResult(result: CreateAdminResult): string | void {
  if (!result.success) return `${PROBLEMS[result.error]} Nothing was saved.`
  console.log(`Admin activation code (valid 7 days): ${result.code}`)
}
