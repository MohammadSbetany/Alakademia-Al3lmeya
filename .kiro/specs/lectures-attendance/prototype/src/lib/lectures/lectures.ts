import { randomUUID } from 'node:crypto'
import type { LectureStatus } from '@/generated/prisma/enums'
import { hebronNow } from '@/lib/academics/calendar'
import { fail, runChange, type Change, type ChangeContext, type Outcome, type Refused } from '@/lib/academics/change'
import { audit } from '@/lib/academics/main-membership'
import { groupWarnings, unconfirmed, type Warning } from '@/lib/academics/warnings'
import {
  findClashes, insertLectures, lockLectures, recordedStudents, scheduledSlots, setStatus, setTimes,
  type LectureRow, type Planned,
} from '@/lib/db/queries/lectures'
import type { MessageKey } from '@/lib/i18n'
import { checkPlanned, findProblems, loadOfferings, type Offerings } from './checks'
import { hasStarted, sameSlot, weeklySlots, type Now, type Slot, type WeeklyTime } from './time'

type Confirmed = { confirmed: string[] }
/** A lecture as the page showed it. Different now: academics.staleData (12.8) */
export type Shown = Slot & { id: string }

const slotOf = ({ day, start, end }: Slot): Slot => ({ day, start, end })
const startKey = (offeringId: string, s: Slot) => `${offeringId} ${s.day} ${s.start}`

/** Requirements 2 and 3: one lecture, or the lectures that are left in the weekly preview */
export function createLectures(
  ctx: ChangeContext, input: { offeringId: string; lectures: Slot[] } & Confirmed
): Promise<Outcome<{ ids: string[] }>> {
  return runChange(ctx, async (c) => {
    const { offeringId, lectures } = input
    const offerings = await loadOfferings(c.tx, [offeringId])
    if (!offerings.has(offeringId)) return fail('academics.staleData')
    if (lectures.some((l) => l.end <= l.start)) return fail('lectures.endBeforeStart', 'end')
    const taken = [...await scheduledSlots(c.tx, [offeringId]), ...lectures].map((l) => startKey(offeringId, l))
    if (new Set(taken).size < taken.length) return fail('lectures.alreadyExists')

    const planned: Planned[] = lectures.map((l) => ({ ...slotOf(l), id: randomUUID(), offeringId }))
    const warnings = await checkPlanned(c.tx, planned, offerings, hebronNow(c.now))
    const stop = unconfirmed(groupWarnings(null, warnings), input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    await insertLectures(c.tx, planned, c.now)
    await audit(c, planned.map((p) => ({
      action: 'lecture_created', details: { lectureId: p.id, offeringId, old: null, new: slotOf(p), warnings },
    })))
    return { success: true, data: { ids: planned.map((p) => p.id) } }
  })
}

/** 3.3 to 3.8. Reads only. The page shows the codes beside each lecture */
export async function previewWeekly(
  tx: Change['tx'], input: { offeringId: string; times: WeeklyTime[]; from: string; to: string }, now: Now
): Promise<{ create: (Slot & { codes: Warning['code'][] })[]; exists: Slot[] } | { error: MessageKey }> {
  const slots = weeklySlots(input.times, input.from, input.to, await scheduledSlots(tx, [input.offeringId]))
  if ('error' in slots) return slots
  const planned: Planned[] = slots.create.map((s) => ({ ...s, id: randomUUID(), offeringId: input.offeringId }))
  const offerings = await loadOfferings(tx, [input.offeringId])
  const problems = findProblems(planned, offerings, await findClashes(tx, planned), now)
  return { create: slots.create.map((s, i) => ({ ...s, codes: [...problems.get(planned[i].id)!] })), exists: slots.exists }
}

type Found = { rows: LectureRow[]; offerings: Offerings } | ReturnType<typeof fail>

/** Locks the lectures, and stops if one of them is not as the page showed it */
async function lockShown(c: Change, shown: Shown[], asWanted: (l: LectureRow) => boolean): Promise<Found> {
  const rows = await lockLectures(c.tx, shown.map((s) => s.id))
  const same = (s: Shown) => rows.some((r) => r.id === s.id && (sameSlot(r, s) || asWanted(r)))
  if (!shown.every(same)) return fail('academics.staleData')
  return { rows, offerings: await loadOfferings(c.tx, rows.map((r) => r.offeringId)) }
}

const refuse = (refused: Refused[]) => ({ ...fail(refused[0].error), refused })

/** W25, once per subject with all dates */
async function recordedWarnings(c: Change, rows: LectureRow[], offerings: Offerings): Promise<{ recorded: Set<string>; warnings: Warning[] }> {
  const found = await recordedStudents(c.tx, rows.map((r) => r.id))
  const recorded = new Set(found.map((f) => f.lectureId))
  const bySubject = Map.groupBy(rows.filter((r) => recorded.has(r.id)), (r) => offerings.get(r.offeringId)!.subject)
  const warnings = [...bySubject].sort(([a], [b]) => a.localeCompare(b)).map(([subject, list]): Warning => ({
    code: 'W25',
    params: {
      subject, slots: list.map(slotOf).sort((a, b) => `${a.day} ${a.start}`.localeCompare(`${b.day} ${b.start}`)),
      count: new Set(found.filter((f) => list.some((l) => l.id === f.lectureId)).map((f) => f.studentId)).size,
    },
  }))
  return { recorded, warnings }
}

/** 4.1 to 4.3, 4.9, 4.10. One lecture can get a new date; several get only new times */
export function updateLectures(
  ctx: ChangeContext, input: { lectures: Shown[]; day?: string; start: string; end: string } & Confirmed
): Promise<Outcome<null>> {
  return runChange(ctx, async (c) => {
    if (input.end <= input.start) return fail('lectures.endBeforeStart', 'end')
    if (input.day && input.lectures.length > 1) return fail('academics.staleData')
    const wanted = (l: Slot): Slot => ({ day: input.day ?? l.day, start: input.start, end: input.end })
    const found = await lockShown(c, input.lectures, (l) => sameSlot(l, wanted(l)))
    if ('error' in found) return found
    const { offerings } = found
    const rows = found.rows.filter((l) => l.status !== 'SCHEDULED' || !sameSlot(l, wanted(l)))
    if (rows.length === 0) return { success: true, data: null } // Sent twice
    const now = hebronNow(c.now)
    const { recorded, warnings } = await recordedWarnings(c, rows, offerings)

    const changed = new Set(rows.map((r) => r.id))
    const others = (await scheduledSlots(c.tx, rows.map((r) => r.offeringId))).filter((l) => !changed.has(l.id))
    const starts = [...others.map((l) => startKey(l.offeringId, l)), ...rows.map((l) => startKey(l.offeringId, wanted(l)))]
    const refused = rows.flatMap((l): Refused[] => {
      if (l.status !== 'SCHEDULED') return [{ id: l.id, error: 'lectures.notScheduled' }] // 4.7
      const key = startKey(l.offeringId, wanted(l))
      if (starts.filter((s) => s === key).length > 1) return [{ id: l.id, error: 'lectures.alreadyExists' }] // 2.5
      if (recorded.has(l.id) && !hasStarted(wanted(l), now)) return [{ id: l.id, error: 'lectures.recordedNotStarted' }] // 4.3
      return []
    })
    if (refused.length > 0) return refuse(refused)

    const planned: Planned[] = rows.map((l) => ({ ...wanted(l), id: l.id, offeringId: l.offeringId }))
    warnings.push(...await checkPlanned(c.tx, planned, offerings, now))
    const stop = unconfirmed(groupWarnings(null, warnings), input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }
    await setTimes(c.tx, rows.map((r) => r.id), input)
    await audit(c, rows.map((l) => ({
      action: 'lecture_updated',
      details: { lectureId: l.id, offeringId: l.offeringId, old: slotOf(l), new: wanted(l), warnings },
    })))
    return { success: true, data: null }
  })
}

const ACTIONS = { CANCELLED: 'lecture_cancelled', MISTAKE: 'lecture_added_by_mistake', SCHEDULED: 'lecture_restored' } as const

const auditStatus = (c: Change, rows: LectureRow[], status: LectureStatus, warnings: Warning[]) =>
  audit(c, rows.map((l) => ({
    action: ACTIONS[status],
    details: { lectureId: l.id, offeringId: l.offeringId, ...slotOf(l), old: l.status, new: status, warnings },
  })))

/** 4.4 to 4.6, 4.9. A cancelled lecture can still be marked as a mistake, but not the other way round */
export function closeLectures(
  ctx: ChangeContext, input: { lectures: Shown[]; status: 'CANCELLED' | 'MISTAKE' } & Confirmed
): Promise<Outcome<null>> {
  return runChange(ctx, async (c) => {
    const found = await lockShown(c, input.lectures, () => false)
    if ('error' in found) return found
    const rows = found.rows.filter((l) => l.status !== input.status) // Sent twice: nothing is left
    const refused = rows.filter((l) => l.status === 'MISTAKE')
    if (refused.length > 0) return refuse(refused.map((l) => ({ id: l.id, error: 'lectures.notScheduled' })))
    const { warnings } = await recordedWarnings(c, rows, found.offerings)
    const stop = unconfirmed(groupWarnings(null, warnings), input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }
    await setStatus(c.tx, rows.map((r) => r.id), input.status)
    await auditStatus(c, rows, input.status, warnings)
    return { success: true, data: null }
  })
}

/** 4.8 */
export function restoreLecture(ctx: ChangeContext, input: { lecture: Shown } & Confirmed): Promise<Outcome<null>> {
  return runChange(ctx, async (c) => {
    const found = await lockShown(c, [input.lecture], () => false)
    if ('error' in found) return found
    const [row] = found.rows
    if (row.status === 'SCHEDULED') return { success: true, data: null }
    const same = (await scheduledSlots(c.tx, [row.offeringId])).some((l) => l.day === row.day && l.start === row.start)
    if (same) return fail('lectures.alreadyExists')
    const planned: Planned[] = [{ ...slotOf(row), id: row.id, offeringId: row.offeringId }]
    const warnings = await checkPlanned(c.tx, planned, found.offerings, null)
    const stop = unconfirmed(groupWarnings(null, warnings), input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }
    await setStatus(c.tx, [row.id], 'SCHEDULED')
    await auditStatus(c, [row], 'SCHEDULED', warnings)
    return { success: true, data: null }
  })
}
