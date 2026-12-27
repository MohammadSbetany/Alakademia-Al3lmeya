import { z } from 'zod'
import { changeInput } from '@/lib/academics/input'

/** HH:MM, exactly as <input type="time"> gives it */
export const timeInput = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
/** An empty field gets its own message from the operation (2.3) */
const orEmpty = <T extends z.ZodType>(schema: T) => z.union([z.literal(''), schema])

/** The parts of the input of the Server Actions, like changeInput */
export const lectureInput = {
  day: orEmpty(changeInput.day),
  time: orEmpty(timeInput),
}
