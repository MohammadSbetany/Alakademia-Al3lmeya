import type { Semester } from '@/generated/prisma/enums'
import type { Change } from '@/lib/academics/change'
import type { Warning } from '@/lib/academics/warnings'
import { findClashes, type Clash, type Planned } from '@/lib/db/queries/lectures'
import { hasStarted, type Now, type Slot } from './time'

export type Period = { start: string; end: string }
/** The semester dates and the subject of each offering */
export type Offerings = Map<string, { subject: string; semester: Period }>

const sameOffering = (c: Clash) => c.offeringId === c.otherOffering
const slotOf = ({ day, start, end }: Slot): Slot => ({ day, start, end })
const text = (s: Slot) => `${s.day} ${s.start} ${s.end}`
const bySlot = (a: Slot, b: Slot) => text(a).localeCompare(text(b))
/** Sorted, each one once */
const slots = (all: Slot[]) => [...new Map(all.map((s) => [text(s), slotOf(s)])).values()].sort(bySlot)

/** Pure. Which warnings each planned lecture meets. The preview shows them beside the lecture (3.4) */
export function findProblems(
  planned: Planned[], offerings: Offerings, clashes: Clash[], now: Now | null
): Map<string, Set<Warning['code']>> {
  const found = new Map(planned.map((p) => [p.id, new Set<Warning['code']>()]))
  for (const p of planned) {
    if (outside(p, offerings)) found.get(p.id)!.add('W19')
    if (now && hasStarted(p, now)) found.get(p.id)!.add('W20')
  }
  for (const c of clashes) {
    const codes = found.get(c.id)!
    if (sameOffering(c)) codes.add('W21')
    if (c.teachers.length > 0) codes.add('W22')
    if (c.students.length > 0) codes.add('W23')
  }
  return found
}

export const outsideSemester = (day: string, semester: Period) => day < semester.start || day > semester.end
const outside = (p: Planned, offerings: Offerings) => outsideSemester(p.day, offerings.get(p.offeringId)!.semester)

/** Pure. The same findings as one list of warnings: each text once per teacher or subject, with all dates (1.5) */
export function lectureWarnings(planned: Planned[], offerings: Offerings, clashes: Clash[], now: Now | null): Warning[] {
  const warnings: Warning[] = []
  const days = [...new Set(planned.filter((p) => outside(p, offerings)).map((p) => p.day))].sort()
  if (days.length > 0) warnings.push({ code: 'W19', params: { days } })
  const passed = now ? planned.filter((p) => hasStarted(p, now)) : [] // Null: 4.8 has no W20
  if (passed.length > 0) warnings.push({ code: 'W20', params: { slots: slots(passed) } })

  const same = clashes.filter((c) => sameOffering(c))
  if (same.length > 0) warnings.push({ code: 'W21', params: { slots: slots(same) } })
  const others = clashes.filter((c) => !sameOffering(c)).sort((a, b) => a.subject.localeCompare(b.subject))
  const teachers = [...new Set(others.flatMap((c) => c.teachers))].sort()
  for (const teacher of teachers) {
    for (const [subject, list] of Map.groupBy(others.filter((c) => c.teachers.includes(teacher)), (c) => c.subject)) {
      warnings.push({ code: 'W22', params: { teacher, subject, slots: slots(list) } })
    }
  }
  for (const [subject, list] of Map.groupBy(others.filter((c) => c.students.length > 0), (c) => c.subject)) {
    const count = new Set(list.flatMap((c) => c.students)).size
    warnings.push({ code: 'W23', params: { subject, count, slots: slots(list) } })
  }
  return warnings
}

export async function loadOfferings(tx: Change['tx'], ids: string[]): Promise<Offerings> {
  const rows = await tx.offering.findMany({ where: { id: { in: ids } }, include: { subject: true, academicYear: true } })
  const day = (d: Date) => d.toISOString().slice(0, 10)
  return new Map(rows.map(({ id, semester, subject, academicYear: y }) => {
    const dates: Record<Semester, Period> = {
      FIRST: { start: day(y.semester1Start), end: day(y.semester1End) },
      SECOND: { start: day(y.semester2Start), end: day(y.semester2End) },
    }
    return [id, { subject: subject.name, semester: dates[semester] }]
  }))
}

export async function checkPlanned(tx: Change['tx'], planned: Planned[], offerings: Offerings, now: Now | null) {
  return lectureWarnings(planned, offerings, await findClashes(tx, planned), now)
}
