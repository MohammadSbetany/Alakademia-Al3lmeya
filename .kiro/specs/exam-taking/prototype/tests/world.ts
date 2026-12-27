import { randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import type { ChangeContext, Outcome } from '@/lib/academics/change'
import { toColumn } from '@/lib/academics/calendar'

let n = 0
export async function user(role: 'ADMIN' | 'TEACHER' | 'STUDENT', name = role as string) {
  n += 1
  return (await db.user.create({ data: { fullName: `${name}${n}`, phoneNumber: '0599000000', idNumberHmac: `h${n}`, idNumberLast4: '0000', role } })).id
}
const subjects = new Map<string, string>()
export async function subject(name: string) {
  if (!subjects.has(name)) subjects.set(name, (await db.subject.create({ data: { name } })).id)
  return subjects.get(name)!
}
export async function year(y: number) {
  const d = (s: string) => toColumn(s)
  return (await db.academicYear.create({ data: {
    startDate: d(`${y}-09-01`), endDate: d(`${y + 1}-06-30`), semester1Start: d(`${y}-09-01`), semester1End: d(`${y + 1}-01-15`),
    semester2Start: d(`${y + 1}-02-01`), semester2End: d(`${y + 1}-06-30`),
  } })).id
}
/** subjects: 'فقه@1' is semester 1. Returns the class and its offerings by the same names. */
export async function klass(academicYearId: string, studyYear: number, names: string[], shared: Record<string, string> = {}) {
  const c = await db.class.create({ data: { name: `صف ${++n}`, academicYearId, studyYear } })
  const o: Record<string, string> = {}
  for (const name of names) {
    const [s, sem] = name.split('@')
    const semester = sem === '1' ? 'FIRST' as const : 'SECOND' as const
    const subjectId = await subject(s)
    o[name] = shared[name] ?? (await db.offering.create({ data: { subjectId, academicYearId, semester } })).id
    await db.classSubject.create({ data: { classId: c.id, offeringId: o[name], subjectId, semester } })
  }
  return { id: c.id, name: c.name, o, all: Object.values(o) }
}
export const at = (actor: string | 'automatic', day: string): ChangeContext => {
  let ms = Date.parse(`${day}T09:00:00Z`)
  return { actor: actor === 'automatic' ? actor : { id: actor, role: 'ADMIN' }, ipAddress: null, clock: () => new Date(ms++) }
}
export const uuid = randomUUID
export const codes = (r: Outcome<unknown>) =>
  !r.success && 'warnings' in r ? r.warnings.flatMap((g) => g.warnings.map((w) => w.code)).sort().join(' ') : r.success ? 'saved' : r.error
/** Confirms exactly the warnings that came back, and checks which they were */
export async function confirm<T>(expected: string, run: (confirmed: string[]) => Promise<Outcome<T>>): Promise<T> {
  const first = await run([])
  if (codes(first) !== expected) throw new Error(`expected ${expected}, got ${codes(first)}`)
  if (first.success) return first.data
  if (!('warnings' in first)) throw new Error(first.error)
  const second = await run(first.warnings.map((g) => g.fingerprint))
  if (!second.success) throw new Error(`not saved: ${codes(second)}`)
  return second.data
}
export const main = (studentId: string, classId: string) =>
  db.classMembership.findFirstOrThrow({ where: { studentId, classId, kind: 'MAIN' }, orderBy: { openedAt: 'desc' } })
export const rows = async (studentId: string) => (await db.enrollment.findMany({
  where: { studentId }, include: { offering: { include: { subject: true } }, membership: { include: { class: true } } }, orderBy: { createdAt: 'asc' },
})).map((e) => `${e.membership.class.name} ${e.offering.subject.name}${e.offering.semester === 'FIRST' ? 1 : 2} y${e.countedStudyYear}:${e.countedYearSource} ${e.endKind ?? 'counts'}${e.transferredFromId ? ' linked' : ''}`).sort()
