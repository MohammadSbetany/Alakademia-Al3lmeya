import { DONE, fail, recordChange, runChange, type Change, type Confirmed, type Op, type Outcome } from '@/lib/academics/change'
import * as rows from '@/lib/db/queries/grade-changes'
import { lockExam } from '@/lib/exams/access'
import { exactText, hundredths, readNumber } from './display'
import { confirmedFor, withGradeEffects } from './effects'
import { decimal, equal, sum } from './fraction'
import { lockSubjects } from './locks'
import { ACTIVITIES } from './subject'

// The changes of admin. The lock order is in question-bank/locks.ts

const adminOnly = (c: Change): Outcome<never> | null => (c.role === 'ADMIN' ? null : fail('auth.actionForbidden'))

// ---- Percentages (2.2 to 2.9) ----

/** `exams` by exam ID, without demo and cancelled exams */
export type Shares = { activities: string; exams: Record<string, string> }
const byPart = ({ activities, exams }: Shares) => new Map([...Object.entries(exams), [ACTIVITIES, activities]])

export const changePercentages: Op<{ offeringId: string; seen: Shares; wanted: Shares } & Confirmed> = (ctx, input) =>
  runChange<null>(ctx, async (c) => {
    const refused = adminOnly(c)
    if (refused) return refused
    const { offeringId, confirmed } = input
    await lockSubjects(c, { offeringIds: [offeringId] })
    const saved = await rows.percentagesOf(c.tx, offeringId)
    const [seen, wanted] = [byPart(input.seen), byPart(input.wanted)]
    // An exam was added or cancelled
    if (!saved || wanted.size !== saved.size || [...saved.keys()].some((key) => !wanted.has(key))) return fail('academics.staleData')

    const changed = new Map<string, string>()
    for (const [key, old] of saved) {
      const value = readNumber(wanted.get(key)!, '100')
      if (!value) return fail('grades.percentageInvalid', key)
      if (equal(decimal(value), decimal(old))) continue
      if (exactText(seen.get(key) ?? '') !== exactText(old)) return fail('academics.staleData')
      changed.set(key, value)
    }
    if (changed.size === 0) return DONE // 15.4

    const exams = [...changed.keys()].filter((key) => key !== ACTIVITIES)
    for (const id of exams.toSorted()) await lockExam(c, id)
    const total = hundredths(sum([...saved].map(([key, old]) => decimal(changed.get(key) ?? old))))
    return withGradeEffects<null>(c, { offeringId }, {
      confirmed, recalculated: true,
      log: (groups) => recordChange(c, [{
        action: 'grade_percentages_changed',
        details: {
          offeringId, old: Object.fromEntries([...changed.keys()].map((key) => [key, exactText(saved.get(key)!)])),
          new: Object.fromEntries(changed), total, warnings: confirmedFor(groups),
        },
      }]),
    }, async () => {
      await rows.savePercentages(c.tx, offeringId, changed)
      return DONE
    })
  }, null)

// ---- Pass mark (5.8 to 5.10) ----

export const changePassMark: Op<{ academicYearId: string; seen: number; passMark: string } & Confirmed> = (ctx, input) =>
  runChange<null>(ctx, async (c) => {
    const refused = adminOnly(c)
    if (refused) return refused
    const { academicYearId, seen, confirmed } = input
    const text = readNumber(input.passMark, '100')
    if (!text || text === '0' || text.includes('.')) return fail('grades.passMarkInvalid', 'passMark')
    const passMark = parseInt(text, 10)
    await lockSubjects(c, { academicYearId })
    const old = await rows.lockPassMark(c.tx, academicYearId)
    if (old === null) return fail('academics.staleData')
    if (old === passMark) return DONE
    if (old !== seen) return fail('academics.staleData')
    return withGradeEffects<null>(c, { academicYearId }, {
      confirmed,
      log: (groups) => recordChange(c, [{
        action: 'pass_mark_changed', details: { academicYearId, old, new: passMark, warnings: confirmedFor(groups) },
      }]),
    }, async () => {
      await rows.savePassMark(c.tx, academicYearId, passMark)
      return DONE
    })
  }, null)
