import { randomUUID } from 'node:crypto'
import type { LectureStatus, Prisma } from '@/generated/prisma/client'
import { hebronNow, type Day, type Now, type Time } from '@/lib/academics/calendar'
import {
  fail, recordChange, runChange, type Change, type ChangeContext, type Outcome, type RefusedRecord,
} from '@/lib/academics/change'
import { groupWarnings, unconfirmed, type Warning, type WarningCode } from '@/lib/academics/warnings'
import type { AuditAction } from '@/lib/audit'
import {
  findClashes, insertLectures, loadOfferings, lockLectures, recordedStudents, scheduledSlots, setStatus, setTimes,
  type LectureRow, type Planned,
} from '@/lib/db/queries/lectures'
import type { MessageKey } from '@/lib/i18n'
import { checkPlanned, findProblems, slotOf, sortedSlots, type Offerings } from './checks'
import { hasStarted, MAX_LECTURES, sameSlot, weeklySlots, type Slot, type WeeklyTime } from './time'

// Adding and changing lectures (Requirements 2 to 4). Only admin may call these

/** The fingerprints of the warnings that admin saw. Empty on the first try */
type Confirmed = { confirmed: string[] }
const DONE = { success: true as const, data: null }

/** 2.3 and 2.4 */
function slotError(slot: Slot): ReturnType<typeof fail> | null {
  const empty = (['day', 'start', 'end'] as const).find((field) => !slot[field])
  if (empty) return fail('lectures.timesRequired', empty)
  return slot.end <= slot.start ? fail('lectures.endBeforeStart', 'end') : null
}

/** Two scheduled lectures may not have the same key (2.5) */
const startKey = (offeringId: string, { day, start }: Slot) => `${offeringId} ${day} ${start}`

/** Requirements 2 and 3: one lecture, or the lectures that are left in the weekly preview. All or none (3.9) */
export function createLectures(
  ctx: ChangeContext,
  { offeringId, lectures, confirmed }: { offeringId: string; lectures: Slot[] } & Confirmed
): Promise<Outcome<{ ids: string[] }>> {
  return runChange(ctx, async (c) => {
    const offerings = await loadOfferings(c.tx, [offeringId])
    if (!offerings.has(offeringId)) return fail('academics.staleData')
    if (lectures.length === 0) return fail('lectures.nothingNew')
    if (lectures.length > MAX_LECTURES) return fail('lectures.tooMany')
    const wrong = lectures.map(slotError).find((error) => error !== null)
    if (wrong) return wrong
    const starts = [...(await scheduledSlots(c.tx, [offeringId])), ...lectures].map((l) => startKey(offeringId, l))
    if (new Set(starts).size < starts.length) return fail('lectures.alreadyExists', 'start')

    const planned: Planned[] = lectures.map((l) => ({ ...slotOf(l), id: randomUUID(), offeringId }))
    const warnings = await checkPlanned(c.tx, planned, offerings, hebronNow(c.now))
    const stop = unconfirmed(groupWarnings(null, warnings), confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    await insertLectures(c.tx, planned, c.now)
    await recordChange(c, planned.map((p) => ({
      action: 'lecture_created', details: { lectureId: p.id, offeringId, old: null, new: slotOf(p), warnings },
    })))
    return { success: true, data: { ids: planned.map((p) => p.id) } }
  })
}

export type WeeklyPreview = { create: (Slot & { codes: WarningCode[] })[]; exists: Slot[] }

/** 3.3 to 3.8. Reads only, for an admin page. `codes` are the warnings of each lecture */
export async function previewWeekly(
  tx: Prisma.TransactionClient,
  { offeringId, times, from, to }: { offeringId: string; times: WeeklyTime[]; from: Day; to: Day },
  now: Now
): Promise<WeeklyPreview | { error: MessageKey }> {
  const offerings = await loadOfferings(tx, [offeringId])
  if (!offerings.has(offeringId)) return { error: 'academics.staleData' }
  const slots = weeklySlots(times, { start: from, end: to }, await scheduledSlots(tx, [offeringId]))
  if ('error' in slots) return slots
  const planned: Planned[] = slots.create.map((s) => ({ ...s, id: randomUUID(), offeringId }))
  const problems = findProblems(planned, offerings, await findClashes(tx, planned), now)
  return { create: planned.map((p) => ({ ...slotOf(p), codes: [...problems.get(p.id)!] })), exists: slots.exists }
}

// ---- Changing lectures ----

/** A lecture as the page showed it. Different now: academics.staleData (12.8) */
export type ShownLecture = Slot & { id: string; status: LectureStatus }

type Found = { rows: LectureRow[]; offerings: Offerings } | ReturnType<typeof fail>

/**
 * Locks the lectures, and stops if one of them is not as the page showed it.
 * `done`: the same request was sent before, and has changed this lecture already.
 */
async function lockShown(
  c: Change,
  shown: ShownLecture[],
  done: (row: LectureRow, shown: ShownLecture) => boolean
): Promise<Found> {
  const rows = new Map((await lockLectures(c.tx, shown.map((s) => s.id))).map((row) => [row.id, row]))
  for (const s of shown) {
    const row = rows.get(s.id)
    if (!row) return fail('academics.staleData')
    const same = sameSlot(row, s) && row.status === s.status
    if (!same && !done(row, s)) return fail('academics.staleData')
  }
  const offeringIds = [...new Set([...rows.values()].map((row) => row.offeringId))]
  return { rows: [...rows.values()], offerings: await loadOfferings(c.tx, offeringIds) }
}

/** 4.10: nothing is saved, and the page shows the reason beside each of these lectures */
const refuse = (refused: RefusedRecord[]) => ({ ...fail(refused[0].error), refused })

/** W25, once per subject with all dates */
async function recordedWarnings(
  c: Change,
  rows: LectureRow[],
  offerings: Offerings
): Promise<{ recorded: Set<string>; warnings: Warning[] }> {
  const found = await recordedStudents(c.tx, rows.map((row) => row.id))
  const recorded = new Set(found.map((f) => f.lectureId))
  const bySubject = Map.groupBy(
    rows.filter((row) => recorded.has(row.id)),
    (row) => offerings.get(row.offeringId)!.subject
  )
  const warnings = [...bySubject].map(([subject, list]): Warning => {
    const ids = new Set(list.map((row) => row.id))
    const count = new Set(found.filter((f) => ids.has(f.lectureId)).map((f) => f.studentId)).size
    return { code: 'W25', params: { subject, count, slots: sortedSlots(list) } }
  })
  return { recorded, warnings }
}

/** 4.1 to 4.3, 4.9, 4.10. One lecture can get a new day. Several get only new times, and keep their own days */
export function updateLectures(
  ctx: ChangeContext,
  { lectures, day, start, end, confirmed }: { lectures: ShownLecture[]; day?: Day; start: Time; end: Time } & Confirmed
): Promise<Outcome<null>> {
  return runChange(ctx, async (c) => {
    if (day !== undefined && lectures.length > 1) return fail('academics.staleData')
    const wanted = (l: Slot): Slot => ({ day: day ?? l.day, start, end })
    const wrong = lectures.map((l) => slotError(wanted(l))).find((error) => error !== null)
    if (wrong) return wrong
    const found = await lockShown(c, lectures, (row, s) => sameSlot(row, wanted(s)) && row.status === s.status)
    if ('error' in found) return found
    const { offerings } = found
    const rows = found.rows.filter((l) => l.status !== 'SCHEDULED' || !sameSlot(l, wanted(l)))
    if (rows.length === 0) return DONE

    const now = hebronNow(c.now)
    const { recorded, warnings } = await recordedWarnings(c, rows, offerings)
    const changing = new Set(rows.map((l) => l.id))
    const staying = (await scheduledSlots(c.tx, [...offerings.keys()])).filter((l) => !changing.has(l.id))
    const starts = [
      ...staying.map((l) => startKey(l.offeringId, l)),
      ...rows.filter((l) => l.status === 'SCHEDULED').map((l) => startKey(l.offeringId, wanted(l))),
    ]
    const refused = rows.flatMap((l): RefusedRecord[] => {
      if (l.status !== 'SCHEDULED') return [{ id: l.id, error: 'lectures.notScheduled' }] // 4.7
      const key = startKey(l.offeringId, wanted(l))
      if (starts.filter((s) => s === key).length > 1) return [{ id: l.id, error: 'lectures.alreadyExists' }] // 2.5
      if (recorded.has(l.id) && !hasStarted(wanted(l), now)) return [{ id: l.id, error: 'lectures.recordedNotStarted' }] // 4.3
      return []
    })
    if (refused.length > 0) return refuse(refused)

    const planned: Planned[] = rows.map((l) => ({ ...wanted(l), id: l.id, offeringId: l.offeringId }))
    warnings.push(...(await checkPlanned(c.tx, planned, offerings, now)))
    const stop = unconfirmed(groupWarnings(null, warnings), confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    await setTimes(c.tx, rows.map((l) => l.id), { day, start, end })
    await recordChange(c, rows.map((l) => ({
      action: 'lecture_updated',
      details: { lectureId: l.id, offeringId: l.offeringId, old: slotOf(l), new: wanted(l), warnings },
    })))
    return DONE
  })
}

const STATUS_ACTIONS = {
  CANCELLED: 'lecture_cancelled',
  MISTAKE: 'lecture_added_by_mistake',
  SCHEDULED: 'lecture_restored',
} as const satisfies Record<LectureStatus, AuditAction>

async function saveStatus(c: Change, rows: LectureRow[], status: LectureStatus, warnings: Warning[]): Promise<void> {
  await setStatus(c.tx, rows.map((l) => l.id), status)
  await recordChange(c, rows.map((l) => ({
    action: STATUS_ACTIONS[status],
    details: { lectureId: l.id, offeringId: l.offeringId, ...slotOf(l), old: l.status, new: status, warnings },
  })))
}

/** 4.4 to 4.6, 4.9. A cancelled lecture can still become a mistake, but not the other way round */
export function closeLectures(
  ctx: ChangeContext,
  { lectures, status, confirmed }: { lectures: ShownLecture[]; status: 'CANCELLED' | 'MISTAKE' } & Confirmed
): Promise<Outcome<null>> {
  return runChange(ctx, async (c) => {
    const found = await lockShown(c, lectures, (row, s) => sameSlot(row, s) && row.status === status)
    if ('error' in found) return found
    const rows = found.rows.filter((l) => l.status !== status)
    if (rows.length === 0) return DONE
    const refused = rows.filter((l) => l.status === 'MISTAKE')
    if (refused.length > 0) return refuse(refused.map((l) => ({ id: l.id, error: 'lectures.notScheduled' })))

    const { warnings } = await recordedWarnings(c, rows, found.offerings)
    const stop = unconfirmed(groupWarnings(null, warnings), confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }
    await saveStatus(c, rows, status, warnings)
    return DONE
  })
}

/** 4.8. The attendance was never away, so it is there again */
export function restoreLecture(
  ctx: ChangeContext,
  { lecture, confirmed }: { lecture: ShownLecture } & Confirmed
): Promise<Outcome<null>> {
  return runChange(ctx, async (c) => {
    const found = await lockShown(c, [lecture], (row, s) => sameSlot(row, s) && row.status === 'SCHEDULED')
    if ('error' in found) return found
    const [row] = found.rows
    if (row.status === 'SCHEDULED') return DONE
    const key = startKey(row.offeringId, row)
    const taken = (await scheduledSlots(c.tx, [row.offeringId])).some((l) => startKey(l.offeringId, l) === key)
    if (taken) return fail('lectures.alreadyExists')

    const planned: Planned = { ...slotOf(row), id: row.id, offeringId: row.offeringId }
    const warnings = await checkPlanned(c.tx, [planned], found.offerings, null)
    const stop = unconfirmed(groupWarnings(null, warnings), confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }
    await saveStatus(c, [row], 'SCHEDULED', warnings)
    return DONE
  })
}
