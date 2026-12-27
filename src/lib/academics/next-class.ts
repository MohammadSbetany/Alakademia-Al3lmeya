import * as rows from '@/lib/db/queries/academic-changes'
import { loadClasses } from '@/lib/db/queries/academic-state'
import { DONE, fail, recordChange, runChange, type Op } from './change'
import { placeAfter } from './later-specs'
import { fitsAsNextClass } from './rules'

/** 15.3. Null takes the next class away. `shown` is what the page showed: an old page must not bring an old next class back (20.13) */
export const setNextClass: Op<{ id: string; nextClassId: string | null; shown?: string | null }> = (ctx, { id, nextClassId, shown }) =>
  runChange(ctx, async (c) => {
    const old = await rows.findNextClassId(c.tx, id)
    if (old === undefined) return fail('academics.staleData')
    if (nextClassId === old) return DONE
    const classes = await loadClasses(c.tx, [id, old, nextClassId].filter((one) => one !== null))
    const fits = (nextId: string) => {
      const next = classes.get(nextId)
      return next !== undefined && fitsAsNextClass(classes.get(id)!, next)
    }
    // The page shows a next class that does not fit any more as none
    if (shown !== undefined && shown !== (old && fits(old) ? old : null)) return fail('academics.staleData')
    // The page offers only classes that fit, so something has changed since then
    if (nextClassId !== null && !fits(nextClassId)) return fail('academics.staleData')
    await rows.saveNextClass(c.tx, id, nextClassId)
    const details = { classId: id, old: { nextClassId: old }, new: { nextClassId } }
    await recordChange(c, [{ action: 'class_updated', details }])
    if (nextClassId !== null) await placeAfter(c, await rows.findPassedStudents(c.tx, id))
    return DONE
  })
