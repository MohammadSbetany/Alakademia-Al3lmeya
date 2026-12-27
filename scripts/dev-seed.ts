// Test data for development. Later specs add their own steps at the end of seed().
// Every step looks for what it made before, so the seed can run again.
import type { Role } from '@/generated/prisma/client'
import { hashPassword } from '@/lib/auth'
import { env } from '@/lib/config/env'
import { db } from '@/lib/db'
import { findUserIdByHmac, insertUser } from '@/lib/db/queries/users'
import { computeIdNumberHmac, extractLast4Digits } from '@/lib/security'
import { runScript } from './run-script'

const PASSWORD = 'test-pass-1234'
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']
// A server can also have its real database on localhost, so the name counts too
const SAFE_NAME = /^\/(alakademia_dev|alakademia_test\w*)$/

// Not real people. No real ID number starts with these zeros.
const ACCOUNTS = [
  { fullName: 'مدير تجريبي', role: 'ADMIN', phoneNumber: '0590000001', idNumber: '000000001' },
  { fullName: 'معلم تجريبي أول', role: 'TEACHER', phoneNumber: '0590000002', idNumber: '000000002' },
  { fullName: 'معلم تجريبي ثان', role: 'TEACHER', phoneNumber: '0590000003', idNumber: '000000003' },
  { fullName: 'طالب تجريبي أول', role: 'STUDENT', phoneNumber: '0590000004', idNumber: '000000004' },
  { fullName: 'طالب تجريبي ثان', role: 'STUDENT', phoneNumber: '0590000005', idNumber: '000000005' },
  { fullName: 'طالب تجريبي ثالث', role: 'STUDENT', phoneNumber: '0590000006', idNumber: '000000006' },
] satisfies { fullName: string; role: Role; phoneNumber: string; idNumber: string }[]

/** Returns the user IDs in the order of ACCOUNTS. An account that exists is not changed. */
async function seedAccounts(): Promise<string[]> {
  const ids: string[] = []
  for (const { idNumber, ...account } of ACCOUNTS) {
    const idNumberHmac = computeIdNumberHmac(idNumber)
    const found = await findUserIdByHmac(db, idNumberHmac)
    ids.push(
      found?.id ??
        (await insertUser(db, {
          ...account,
          idNumberHmac,
          idNumberLast4: extractLast4Digits(idNumber),
          passwordHash: await hashPassword(PASSWORD),
        }))
    )
    console.log(
      `${found ? 'Exists ' : 'Created'} ${account.role.padEnd(7)} phone ${account.phoneNumber}  ID ${idNumber}`
    )
  }
  return ids
}

async function seed(): Promise<string | void> {
  // The passwords below are public, so they must never reach a database on another computer
  const url = new URL(env.DATABASE_URL)
  if (!LOCAL_HOSTS.includes(url.hostname) || url.searchParams.has('host')) {
    return 'Development seed runs only on a database of this computer (localhost)'
  }
  if (!SAFE_NAME.test(url.pathname)) {
    return 'Development seed runs only on alakademia_dev or a database whose name starts with alakademia_test'
  }
  await seedAccounts()
  console.log(`Password of every account that was created: ${PASSWORD}`)
}

if (process.env.NODE_ENV === 'production') {
  console.error('Development seed cannot run in production')
  process.exitCode = 1
} else {
  await runScript(seed)
}
