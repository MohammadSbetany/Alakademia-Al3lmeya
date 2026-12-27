import { z } from 'zod'

/** The parts of the input of the Server Actions. Use them in a z.strictObject(), which refuses unknown fields. */
export const changeInput = {
  /** In small letters, as the database gives it. Then IDs can be compared, and be in a storage key or an audit entry */
  id: z.uuid().toLowerCase(),
  // A typing mistake such as the year 0202 must not become an academic year
  day: z.iso.date().refine((day) => day >= '2000-01-01' && day <= '2100-12-31'),
  /** Spaces are cleaned up later. An empty name gets its own message from the operation */
  name: z.string().max(100),
  /** Free text of admin, without what PostgreSQL refuses. An empty one gets its own message from the operation */
  reason: z.string().max(500).transform((text) => text.replace(/[\0\p{Cs}]/gu, '')),
  studyYear: z.literal([1, 2, 3, 4]),
  semester: z.enum(['FIRST', 'SECOND']),
  /** The fingerprints of the warnings that admin saw: one group per student, and one for the whole action */
  confirmed: z.array(z.string().length(64)).max(1_001),
}

/** The database throws for a text that is no ID, for example one from an address. It must look like an unknown ID */
export const isId = (id: unknown): id is string => changeInput.id.safeParse(id).success
