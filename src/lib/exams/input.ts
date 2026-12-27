import { z } from 'zod'
import { hebronMoment } from '@/lib/academics/calendar'
import { fail } from '@/lib/academics/change'
import { lectureInput } from '@/lib/lectures/input'
import { convertArabicDigits } from '@/lib/security'

// What the forms of the exam pages send, for the Server Actions

/** The two fields of a date with its time, as the clock in Hebron shows them */
const moment = z.strictObject({ day: lectureInput.day, time: lectureInput.time })
type MomentInput = z.output<typeof moment>
/** Both fields empty: no date yet */
const toMoment = ({ day, time }: MomentInput): Date | null => (day && time ? hebronMoment(day, time) : null)

export const examInput = {
  /** A percentage or points. Arabic digits, and the comma of an Arabic keyboard, are fine too */
  share: z.string().max(20).transform((text) => convertArabicDigits(text).replace(/[\u066B,]/, '.').trim()),
  settings: z.strictObject({
    /** Null for the midterm and the final */
    name: z.string().max(100).nullable(),
    start: moment,
    end: moment,
    /** Minutes. What is no whole number gets its own message from the operation */
    duration: z.string().max(10).transform((text) => convertArabicDigits(text).trim()),
    shuffleQuestions: z.boolean(),
    shuffleOptions: z.boolean(),
  }),
  period: z.strictObject({ start: moment, end: moment }),
}
type SettingsInput = z.output<typeof examInput.settings>
type PeriodInput = z.output<typeof examInput.period>

export const toSettings = ({ start, end, duration, ...rest }: SettingsInput) => ({
  ...rest,
  startsAt: toMoment(start),
  endsAt: toMoment(end),
  durationMinutes: duration === '' ? null : /^\d+$/.test(duration) ? Number(duration) : NaN,
})

/** A day without its time, or the other way round (LA 2.3) */
export function halfMoment({ start, end }: PeriodInput): ReturnType<typeof fail> | null {
  const half = ({ day, time }: MomentInput) => (day === '') !== (time === '')
  if (half(start)) return fail('lectures.timesRequired', 'start')
  return half(end) ? fail('lectures.timesRequired', 'end') : null
}

/** For a makeup exam, which always needs both. Null: something is empty, and missingMoment() is the answer */
export function toPeriod({ start, end }: PeriodInput): { startsAt: Date; endsAt: Date } | null {
  const [startsAt, endsAt] = [toMoment(start), toMoment(end)]
  return startsAt && endsAt && { startsAt, endsAt }
}
export const missingMoment = ({ start }: PeriodInput) => fail('lectures.timesRequired', toMoment(start) ? 'end' : 'start')
