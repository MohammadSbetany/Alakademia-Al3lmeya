import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { checkNewAccount, checkSingleAccount, isNewAccountRole, NEW_ACCOUNT_ROLES } from '@/lib/accounts/form-rules'

// foundation-auth 4.11: only the form for one account and the command on the server create an admin

const src = join(import.meta.dirname, '../../../src')
const files = (readdirSync(src, { recursive: true }) as string[])
  .filter((file) => /\.tsx?$/.test(file) && !file.startsWith('generated'))
const using = (words: RegExp) => files.filter((file) => words.test(readFileSync(join(src, file), 'utf8'))).sort()

it('the usual rules for a new account refuse an admin, so only a page that asks for the others can create one', () => {
  const form = { fullName: 'مدير', phoneNumber: '0599123456', idNumber: '012345678', role: 'ADMIN' }
  expect(NEW_ACCOUNT_ROLES).toEqual(['TEACHER', 'STUDENT'])
  expect(isNewAccountRole('ADMIN')).toBe(false)
  expect(checkNewAccount(form)).toEqual({ role: 'account.roleInvalid' })
  expect(checkSingleAccount(form)).toEqual({})
  for (const role of ['', 'admin', 'constructor']) expect(checkSingleAccount({ ...form, role })).toEqual({ role: 'account.roleInvalid' })
})

it('nothing else in the site uses the rules or the functions that allow an admin', () => {
  expect(files.length).toBeGreaterThan(300)
  expect(using(/SINGLE_ACCOUNT_ROLES|SingleAccount/)).toEqual([
    'components/accounts/CreateAccountForm.tsx', 'lib/accounts/create-account.ts', 'lib/accounts/form-rules.ts',
  ])
  expect(using(/createAdmin\b|createFirstAdmin\b/)).toEqual(['lib/accounts/create-admin.ts', 'lib/accounts/index.ts'])
})
