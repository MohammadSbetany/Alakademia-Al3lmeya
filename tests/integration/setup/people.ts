import type { Role } from '@/generated/prisma/client'
import { hashPassword } from '@/lib/auth'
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

type Options = { role?: Role; password?: string; deactivated?: boolean }

export async function createUser(person: Person, { role = 'STUDENT', password, deactivated }: Options = {}) {
  return db.user.create({
    data: {
      fullName: 'مستخدم تجريبي',
      phoneNumber: person.phoneNumber,
      idNumberHmac: computeIdNumberHmac(person.idNumber),
      idNumberLast4: extractLast4Digits(person.idNumber),
      passwordHash: password === undefined ? null : await hashPassword(password),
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

export const arabicDigits = (text: string) =>
  text.replace(/[0-9]/g, (digit) => String.fromCharCode(0x660 + Number(digit)))
