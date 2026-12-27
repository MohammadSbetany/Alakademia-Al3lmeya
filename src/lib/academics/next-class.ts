import * as rows from '@/lib/db/queries/academic-changes'
import { loadClasses } from '@/lib/db/queries/academic-state'
import { DONE, fail, recordChange, runChange, type Op } from './change'
import { placeAfter } from './later-specs'
import { fitsAsNextClass } from './rules'

/** 15.3. Null takes the next class away */
export const setNextClass: Op<{ id: string; nextClassId: string | null }> = (ctx, { id, nextClassId }) =>
  runChange(ctx, async (c) => {
    const old = await rows.findNextClassId(c.tx, id)
    if (old === undefined) return fail('academics.staleData')
    if (nextClassId === old) return DONE
    if (nextClassId !== null) {
      const classes = await loadClasses(c.tx, [id, nextClassId])
      const next = classes.get(nextClassId)
      // The page offers only classes that fit, so something has changed since then
      if (!next || !fitsAsNextClass(classes.get(id)!, next)) return fail('academics.staleData')
    }
    await rows.saveNextClass(c.tx, id, nextClassId)
    const details = { classId: id, old: { nextClassId: old }, new: { nextClassId } }
    await recordChange(c, [{ action: 'class_updated', details }])
    if (nextClassId !== null) await placeAfter(c, await rows.findPassedStudents(c.tx, id))
    return DONE
  })
