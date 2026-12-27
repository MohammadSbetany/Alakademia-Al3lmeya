import { createHmac } from 'node:crypto'
import { PrismaPg } from '@prisma/adapter-pg'
import type { TestInfo } from '@playwright/test'
import { PrismaClient, type Role } from '../../src/generated/prisma/client'
import type { Account } from './accounts'
import { e2eDatabase, e2eEnv } from './env'

/** To prepare accounts, and to read what the pages must never show */
export const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: e2eDatabase().url }) })

const HOMES: Record<Role, string> = {
  ADMIN: '/admin/dashboard',
  TEACHER: '/teacher/dashboard',
  STUDENT: '/student/dashboard',
}

/**
 * Numbers and a name that no other test uses, also in the other viewport and in a repeated run.
 * `group` is different in each spec file, `number` in each account of the file.
 */
export function newPerson(testInfo: TestInfo, group: number, number: number, role: Role = 'STUDENT'): Account {
  const viewport = testInfo.project.name === 'mobile' ? 1 : 2
  const code = `${group}${viewport}${String(testInfo.repeatEachIndex).padStart(2, '0')}${String(number).padStart(2, '0')}`
  return {
    fullName: `حساب فحص ${code}`,
    home: HOMES[role],
    // Without a run of zeros, so they are not inside a random ID or another number
    phoneNumber: `0597${code}`,
    idNumber: `731${code}`,
  }
}

export async function insertAccount(person: Account, role: Role = 'STUDENT'): Promise<string> {
  const { id } = await db.user.create({
    data: {
      fullName: person.fullName,
      role,
      phoneNumber: person.phoneNumber,
      idNumberHmac: createHmac('sha256', e2eEnv().HMAC_SECRET).update(person.idNumber).digest('hex'),
      idNumberLast4: person.idNumber.slice(-4),
    },
    select: { id: true },
  })
  return id
}
