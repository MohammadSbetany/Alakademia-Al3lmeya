import type { PrismaClient, Role } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { computeIdNumberHmac, extractLast4Digits } from '@/lib/security'
import { setRequestHeaders } from './next-mocks'

export type Person = { phoneNumber: string; idNumber: string; ipAddress: string }

/** The ID numbers of all people of this file, for expectNoSecrets */
export const idNumbers: string[] = []
let count = 0

/** A new phone, ID number and IP address each time, so the tests do not count each other's failures */
export function newPerson(overrides: Partial<Person> = {}): Person {
  count += 1
  const idNumber = String(count).padStart(9, '0')
  idNumbers.push(idNumber)
  return {
    phoneNumber: `05${String(count).padStart(8, '0')}`,
    idNumber,
    ipAddress: `10.0.${count >> 8}.${count & 255}`,
    ...overrides,
  }
}

/**
 * For a test that needs an account to be gone again. Nobody deletes an account, also not the owner of the tables:
 * so the owner turns the trigger off for this one delete. The site has no right to do that
 */
export async function removeUsers(owner: PrismaClient, ids: string[]): Promise<void> {
  await owner.$transaction([
    owner.$executeRaw`ALTER TABLE users DISABLE TRIGGER refuse_delete`,
    owner.user.deleteMany({ where: { id: { in: ids } } }),
    owner.$executeRaw`ALTER TABLE users ENABLE TRIGGER refuse_delete`,
  ])
}

type Options = { role?: Role; deactivated?: boolean }

export async function createUser(person: Person, { role = 'STUDENT', deactivated }: Options = {}) {
  return db.user.create({
    data: {
      fullName: 'مستخدم تجريبي',
      phoneNumber: person.phoneNumber,
      idNumberHmac: computeIdNumberHmac(person.idNumber),
      idNumberLast4: extractLast4Digits(person.idNumber),
      deactivatedAt: deactivated ? new Date() : null,
      role,
    },
  })
}

/** The next requests come from this address */
export function comeFrom(ipAddress: string): void {
  setRequestHeaders({ 'x-real-ip': ipAddress })
}

export function formData(fields: Record<string, string>): FormData {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.set(name, value)
  return form
}

const digitsFrom = (zero: number) => (text: string) =>
  text.replace(/[0-9]/g, (digit) => String.fromCharCode(zero + Number(digit)))
export const arabicDigits = digitsFrom(0x660)
export const persianDigits = digitsFrom(0x6f0)
