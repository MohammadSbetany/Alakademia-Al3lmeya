import type { Day, YearDates } from '@/lib/academics'
import { addDays, earlier, later } from './tools'

/** The seed writes lectures and exams of the last four weeks and the next two */
export const DAYS_BEFORE = 28
export const DAYS_AFTER = 14

/** September 1 to June 30, with the usual break between the semesters */
const usual = (first: number) => ({
  startDate: `${first}-09-01`, semester1End: `${first + 1}-01-15`, semester2Start: `${first + 1}-02-01`, endDate: `${first + 1}-06-30`,
})
const complete = (dates: ReturnType<typeof usual>): YearDates =>
  ({ ...dates, semester1Start: dates.startDate, semester2End: dates.endDate })

/**
 * A year with the usual dates. When today is near one of its limits, in the summer or between the semesters, this limit
 * moves away, so that everything of the seed is in one semester. `lastEnd`: the end of the latest year that exists.
 */
export function yearAround(today: Day, lastEnd?: Day): YearDates {
  const summer = today.slice(5) > '06-30' && today.slice(5) < '09-01'
  const first = Number(today.slice(0, 4)) - (today.slice(5) < '09-01' ? 1 : 0)
  // Two years must not overlap, so the year that ended before this summer cannot become longer
  if (lastEnd && lastEnd >= `${first}-09-01`) {
    return complete({ ...usual(summer ? first + 1 : first), startDate: addDays(lastEnd, 1) })
  }

  const [from, to] = [addDays(today, -DAYS_BEFORE), addDays(today, DAYS_AFTER)]
  const dates = usual(first)
  dates.startDate = earlier(dates.startDate, from)
  if (lastEnd) dates.startDate = later(dates.startDate, addDays(lastEnd, 1))
  dates.endDate = later(dates.endDate, to)
  if (from < dates.semester2Start && to > dates.semester1End) {
    if (today < dates.semester2Start) Object.assign(dates, { semester1End: to, semester2Start: addDays(to, 14) })
    else Object.assign(dates, { semester1End: addDays(from, -14), semester2Start: from })
  }
  return complete(dates)
}

/** The usual dates of the year before the one that starts on this day */
export function yearBefore(start: Day): YearDates {
  const dates = usual(Number(start.slice(0, 4)) - 1)
  return complete({ ...dates, endDate: earlier(dates.endDate, addDays(start, -1)) })
}
