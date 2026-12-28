import type { Role } from '@/generated/prisma/client'
import { createAccount } from '@/lib/accounts'
import { recordAuditLog } from '@/lib/audit'
import { db } from '@/lib/db'
import { findUserIdByHmac, insertUser } from '@/lib/db/queries/users'
import { computeIdNumberHmac, extractLast4Digits } from '@/lib/security'
import { SeedError } from './tools'

export type Person = { id: string; role: Role }
type Account = { fullName: string; role: Role; phoneNumber: string; idNumber: string }

const account = (number: number, role: Role, fullName: string): Account => ({
  fullName, role, phoneNumber: `05900000${String(number).padStart(2, '0')}`, idNumber: String(number).padStart(9, '0'),
})

// Not real people. No real ID number starts with these zeros.
/** The browser tests and the project owner log in with these six. Do not change them */
export const ACCOUNTS = {
  admin: account(1, 'ADMIN', 'مدير تجريبي'),
  teacher: account(2, 'TEACHER', 'معلم تجريبي أول'),
  otherTeacher: account(3, 'TEACHER', 'معلم تجريبي ثان'),
  first: account(4, 'STUDENT', 'طالب تجريبي أول'),
  second: account(5, 'STUDENT', 'طالب تجريبي ثان'),
  third: account(6, 'STUDENT', 'طالب تجريبي ثالث'),
}

/** More students, so that lists and lifecycles have something to show. They can log in too */
export const MORE_STUDENTS = {
  fourth: account(7, 'STUDENT', 'طالب تجريبي رابع'),
  fifth: account(8, 'STUDENT', 'طالب تجريبي خامس'),
  sixth: account(9, 'STUDENT', 'طالب تجريبي سادس'),
  repeating: account(10, 'STUDENT', 'طالب تجريبي يعيد مادة'),
  transferred: account(11, 'STUDENT', 'طالب تجريبي انتقل'),
  left: account(12, 'STUDENT', 'طالب تجريبي غادر'),
  waiting: account(13, 'STUDENT', 'طالب تجريبي ينتظر'),
  notRecited: account(14, 'STUDENT', 'طالب تجريبي لم يسمّع'),
  newcomer: account(15, 'STUDENT', 'طالب تجريبي بلا صف'),
  undecided: account(16, 'STUDENT', 'طالب تجريبي ينتظر القرار'),
  topScorer: account(17, 'STUDENT', 'طالب تجريبي متفوق'),
  secondYearEvening: account(18, 'STUDENT', 'طالب تجريبي سنة ثانية مسائي'),
}

type Name = keyof typeof ACCOUNTS | keyof typeof MORE_STUDENTS
export type People = Record<Name, Person>

/** An account that exists is not changed */
export async function seedPeople(): Promise<People> {
  const people: Partial<People> = {}
  for (const [name, { idNumber, ...person }] of Object.entries(ACCOUNTS)) {
    const idNumberHmac = computeIdNumberHmac(idNumber)
    const found = await findUserIdByHmac(db, idNumberHmac)
    const id = found?.id ?? await db.$transaction(async (tx) => {
      const accountId = await insertUser(tx, { ...person, idNumberHmac, idNumberLast4: extractLast4Digits(idNumber) })
      // `npm run check:data` wants it for every account. There is no admin yet who could have done it
      await recordAuditLog(tx, null, 'account_created', { accountId, name: person.fullName, role: person.role }, null)
      return accountId
    })
    people[name as Name] = { id, role: person.role }
    console.log(
      `${found ? 'Exists ' : 'Created'} ${person.role.padEnd(7)} phone ${person.phoneNumber}  ID ${idNumber}`
    )
  }
  for (const [name, person] of Object.entries(MORE_STUDENTS)) {
    const find = () => findUserIdByHmac(db, computeIdNumberHmac(person.idNumber))
    if (!(await find())) {
      const outcome = await createAccount({ id: people.admin!.id, ipAddress: null }, person)
      if (!outcome.success) throw new SeedError('error' in outcome ? outcome.error : 'warnings')
    }
    people[name as Name] = { id: (await find())!.id, role: person.role }
  }
  return people as People
}
