import type { Prisma } from '@/generated/prisma/client'
import { compareArabic } from '@/lib/arabic'
import type { Now } from '@/lib/academics/calendar'
import type { Warning, WarningCode } from '@/lib/academics/warnings'
import { findClashes, type Clash, type LectureOffering, type Planned } from '@/lib/db/queries/lectures'
import { hasStarted, type Period, type Slot } from './time'

// W19 to W23, for one or many lectures. `now` null leaves W20 out: a restored lecture gets no new time (4.8).

export type Offerings = ReadonlyMap<string, LectureOffering>

const sameOffering = (clash: Clash) => clash.offeringId === clash.otherOffering
export const slotOf = ({ day, start, end }: Slot): Slot => ({ day, start, end })
const text = (s: Slot) => `${s.day} ${s.start} ${s.end}`
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
/** Sorted, each one once */
export const sortedSlots = (all: Slot[]): Slot[] =>
  [...new Map(all.map((s) => [text(s), slotOf(s)])).values()].sort((a, b) => byText(text(a), text(b)))

const outsideSemester = (day: string, semester: Period): boolean => day < semester.start || day > semester.end
const outside = (p: Planned, offerings: Offerings) => outsideSemester(p.day, offerings.get(p.offeringId)!.semester)

/** Pure. The codes of each planned lecture, by its ID. The preview shows them beside the lecture (3.4) */
export function findProblems(
  planned: Planned[],
  offerings: Offerings,
  clashes: Clash[],
  now: Now | null
): Map<string, Set<WarningCode>> {
  const found = new Map(planned.map((p) => [p.id, new Set<WarningCode>()]))
  for (const p of planned) {
    if (outside(p, offerings)) found.get(p.id)!.add('W19')
    if (now && hasStarted(p, now)) found.get(p.id)!.add('W20')
  }
  for (const clash of clashes) {
    const codes = found.get(clash.id)!
    if (sameOffering(clash)) codes.add('W21')
    if (clash.teachers.length > 0) codes.add('W22')
    if (clash.students.length > 0) codes.add('W23')
  }
  return found
}

/** Pure. The same findings as one list of warnings: each text once per teacher or subject, with all dates (1.5) */
export function lectureWarnings(
  planned: Planned[],
  offerings: Offerings,
  clashes: Clash[],
  now: Now | null
): Warning[] {
  const warnings: Warning[] = []
  const days = [...new Set(planned.filter((p) => outside(p, offerings)).map((p) => p.day))].sort()
  if (days.length > 0) warnings.push({ code: 'W19', params: { days } })
  const passed = now ? planned.filter((p) => hasStarted(p, now)) : []
  if (passed.length > 0) warnings.push({ code: 'W20', params: { slots: sortedSlots(passed) } })

  const same = clashes.filter(sameOffering)
  if (same.length > 0) warnings.push({ code: 'W21', params: { slots: sortedSlots(same) } })
  const others = clashes.filter((c) => !sameOffering(c)).sort((a, b) => compareArabic(a.subject, b.subject))
  for (const teacher of [...new Set(others.flatMap((c) => c.teachers))].sort(compareArabic)) {
    const theirs = others.filter((c) => c.teachers.includes(teacher))
    for (const [subject, list] of Map.groupBy(theirs, (c) => c.subject)) {
      warnings.push({ code: 'W22', params: { teacher, subject, slots: sortedSlots(list) } })
    }
  }
  for (const [subject, list] of Map.groupBy(others.filter((c) => c.students.length > 0), (c) => c.subject)) {
    const count = new Set(list.flatMap((c) => c.students)).size
    warnings.push({ code: 'W23', params: { subject, count, slots: sortedSlots(list) } })
  }
  return warnings
}

export async function checkPlanned(
  tx: Prisma.TransactionClient,
  planned: Planned[],
  offerings: Offerings,
  now: Now | null
): Promise<Warning[]> {
  return lectureWarnings(planned, offerings, await findClashes(tx, planned), now)
}
