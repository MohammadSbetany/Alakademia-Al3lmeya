import { z } from 'zod'
import type { Warning, WarningCode, WarningParams } from '@/lib/academics/warnings'

const text = z.string()
const count = z.number().int()
const day = z.iso.date()
const slots = z.array(z.object({ day, start: text, end: text }))
const label = z.enum(['PASSED', 'STAYED'])
const studyYear = z.literal([1, 2, 3, 4])
const none = z.object({}).transform((): Record<string, never> => ({}))

/** The fields of WarningParams, and nothing else of an entry. A new code without a line does not compile */
const PARAMS: { [C in WarningCode]: z.ZodType<WarningParams[C]> } = {
  W1: z.object({ count, semester: text, subjects: z.array(text) }),
  W2: z.object({ count, semester: z.enum(['FIRST', 'SECOND']) }),
  W3: z.object({ subject: text }),
  W4: z.object({ subject: text }),
  W5: z.object({ count }),
  W6: none,
  W7: z.object({ count }),
  W8: z.object({ subject: text }),
  W9: none,
  W10: z.object({ class: text }),
  W11: none,
  W12: none,
  W13: none,
  W14: z.object({ label }),
  W15: z.object({ studyYear }),
  W16: none,
  W17: z.object({ class: text }),
  W18: z.object({ studyYear }),
  W19: z.object({ days: z.array(day) }),
  W20: z.object({ slots }),
  W21: z.object({ slots }),
  W22: z.object({ teacher: text, subject: text, slots }),
  W23: z.object({ subject: text, count, slots }),
  W24: z.object({ subject: text, other: text, count }),
  W25: z.object({ subject: text, count, slots }),
  W26: none,
  W27: z.object({ date: day }),
  W28: none,
  W29: none,
  W30: none,
  W31: none,
  W32: z.object({ date: day }),
  W33: none,
  W34: none,
  W35: none,
  W36: none,
  W46: z.object({ total: text }),
  W47: z.object({ count }),
  W48: z.object({ exam: text, subject: text }),
  W49: z.object({ count }).transform(({ count }) => ({ count, students: [] })), // The entry has no names (withoutNames)
  W50: z.object({ count }),
  W51: z.object({ count }),
  W52: z.object({ label }),
  W53: z.object({ subjects: z.array(text) }),
  W54: none,
  W55: z.object({ class: text, from: day, to: day }),
  W56: z.object({ exam: text, subject: text }),
  W57: none,
  W58: none,
  W59: z.object({ name: text }),
}

export const WARNING_CODES = Object.keys(PARAMS) as [WarningCode, ...WarningCode[]]
export const warningCode = z.enum(WARNING_CODES)

const stored = z.object({ code: warningCode, params: z.unknown() })

/** Null: an entry can never be changed, so an old one may have what the site no longer knows */
export function readWarning(value: unknown): Warning | null {
  const found = stored.safeParse(value)
  if (!found.success) return null
  const { code } = found.data
  const params = PARAMS[code].safeParse(found.data.params)
  return params.success ? ({ code, params: params.data } as Warning) : null
}
