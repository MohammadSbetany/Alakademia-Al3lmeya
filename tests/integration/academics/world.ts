import type { Role, Semester } from '@/generated/prisma/client'
import type { ChangeContext, Outcome } from '@/lib/academics'
import { db } from '@/lib/db'

// Creates rows directly, without the operations. Every test file has its own empty database.

const date = (day: string) => new Date(`${day}T00:00:00Z`)

let count = 0

export async function user(role: Role, name: string = role): Promise<string> {
  count += 1
  const { id } = await db.user.create({
    data: {
      fullName: `${name} ${count}`,
      phoneNumber: '0599000000',
      idNumberHmac: `world-${count}`,
      idNumberLast4: '0000',
      role,
    },
  })
  return id
}

const subjects = new Map<string, string>()

/** The same name always gives the same subject */
export async function subject(name: string): Promise<string> {
  const known = subjects.get(name)
  if (known) return known
  const { id } = await db.subject.create({ data: { name } })
  subjects.set(name, id)
  return id
}

/** September 1 to June 30. Semester 1 ends on January 15, and semester 2 starts on February 1 */
export async function year(start: number): Promise<string> {
  const { id } = await db.academicYear.create({
    data: {
      startDate: date(`${start}-09-01`),
      endDate: date(`${start + 1}-06-30`),
      semester1Start: date(`${start}-09-01`),
      semester1End: date(`${start + 1}-01-15`),
      semester2Start: date(`${start + 1}-02-01`),
      semester2End: date(`${start + 1}-06-30`),
    },
  })
  return id
}

export type TestClass = { id: string; name: string; o: Record<string, string>; all: string[] }

/**
 * `names` are subjects with their semester, for example 'فقه@1'. The class gets a new offering for each,
 * or the one in `shared`. `o` has the offerings by the same names.
 */
export async function klass(
  academicYearId: string,
  studyYear: number,
  names: string[],
  shared: Record<string, string> = {}
): Promise<TestClass> {
  count += 1
  const { id, name } = await db.class.create({ data: { name: `صف ${count}`, academicYearId, studyYear } })
  const o: Record<string, string> = {}
  for (const key of names) {
    const [subjectName, number] = key.split('@')
    const semester: Semester = number === '1' ? 'FIRST' : 'SECOND'
    const subjectId = await subject(subjectName)
    o[key] =
      shared[key] ?? (await db.offering.create({ data: { subjectId, academicYearId, semester } })).id
    await db.classSubject.create({ data: { classId: id, offeringId: o[key], subjectId, semester } })
  }
  return { id, name, o, all: Object.values(o) }
}

/** An admin, or the system, who works on this day. Each look at the clock is a millisecond later */
export function at(actor: string | 'automatic', day: string): ChangeContext {
  let time = Date.parse(`${day}T09:00:00Z`)
  return {
    actor: actor === 'automatic' ? actor : { id: actor, role: 'ADMIN' },
    ipAddress: null,
    clock: () => new Date(time++),
  }
}

/** 'saved', the error, or the codes of the warnings, for example 'W1 W8' */
export function codes(outcome: Outcome<unknown>): string {
  if (outcome.success) return 'saved'
  if ('error' in outcome) return outcome.error
  return outcome.warnings
    .flatMap((group) => group.warnings.map(({ code }) => code))
    .sort()
    .join(' ')
}

/** Checks which warnings come back, and then confirms exactly these */
export async function confirm<T>(
  expected: string,
  run: (confirmed: string[]) => Promise<Outcome<T>>
): Promise<T> {
  let outcome = await run([])
  if (codes(outcome) !== expected) throw new Error(`expected ${expected}, got ${codes(outcome)}`)
  if (!outcome.success && 'warnings' in outcome) {
    outcome = await run(outcome.warnings.map((group) => group.fingerprint))
  }
  if (!outcome.success) throw new Error(`not saved: ${codes(outcome)}`)
  return outcome.data
}
