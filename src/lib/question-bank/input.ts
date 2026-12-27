import { z } from 'zod'

// Longer than allowed, so that a text that is a little too long gets its own message from the operation
const text = z.string().max(10_000)

/** What the form of a question sends: in the bank and inside an exam */
export const questionInput = {
  content: z.strictObject({
    text,
    options: z.array(text).length(4),
    correct: z.literal([0, 1, 2, 3]).nullable(),
    difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']),
  }),
  addAnyway: z.boolean(),
}
