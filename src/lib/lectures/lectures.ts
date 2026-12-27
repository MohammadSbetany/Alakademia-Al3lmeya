import { randomUUID } from 'node:crypto'
import type { Prisma } from '@/generated/prisma/client'
import { hebronNow, type Day, type Now } from '@/lib/academics/calendar'
import { fail, recordChange, runChange, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { groupWarnings, unconfirmed, type WarningCode } from '@/lib/academics/warnings'
import { findClashes, insertLectures, loadOfferings, scheduledSlots, type Planned } from '@/lib/db/queries/lectures'
import type { MessageKey } from '@/lib/i18n'
import { checkPlanned, findProblems, slotOf } from './checks'
import { MAX_LECTURES, weeklySlots, type Slot, type WeeklyTime } from './time'

// Adding and changing lectures (Requirements 2 to 4). Only admin may call these

/** The fingerprints of the warnings that admin saw. Empty on the first try */
type Confirmed = { confirmed: string[] }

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
