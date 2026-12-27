import { describe, expect, it } from 'vitest'
import { yearDatesError } from '@/lib/academics/rules'
import { addDays } from '../../../scripts/dev-seed/tools'
import { DAYS_AFTER, DAYS_BEFORE, yearAround, yearBefore } from '../../../scripts/dev-seed/years'

// Two years, one of them with a February 29
const DAYS = Array.from({ length: 731 }, (_, i) => addDays('2027-01-01', i))

describe('the academic year of the development seed', () => {
  it('has the last four weeks and the next two in one semester, on every day', () => {
    for (const today of DAYS) {
      const year = yearAround(today)
      expect(yearDatesError(year), today).toBeNull()
      const [from, to] = [addDays(today, -DAYS_BEFORE), addDays(today, DAYS_AFTER)]
      const first = year.semester1Start <= from && to <= year.semester1End
      const second = year.semester2Start <= from && to <= year.semester2End
      expect(first || second, today).toBe(true)
    }
  })

  it('has the usual dates when today is not near a limit', () => {
    expect(yearAround('2026-12-10')).toEqual({
      startDate: '2026-09-01', semester1Start: '2026-09-01', semester1End: '2027-01-15',
      semester2Start: '2027-02-01', semester2End: '2027-06-30', endDate: '2027-06-30',
    })
    expect(yearAround('2027-04-10')).toEqual(yearAround('2026-12-10'))
  })

  it('never overlaps the year before, and one that has ended', () => {
    for (const today of DAYS) {
      const year = yearAround(today)
      const before = yearBefore(year.startDate)
      expect(yearDatesError(before), today).toBeNull()
      expect(before.endDate < year.startDate, today).toBe(true)

      const last = `${Number(today.slice(0, 4)) - (today.slice(5) <= '06-30' ? 1 : 0)}-06-30`
      const next = yearAround(today, last)
      expect(yearDatesError(next), today).toBeNull()
      expect(last < next.startDate && next.startDate <= today && today <= next.endDate, today).toBe(true)
    }
  })
})
