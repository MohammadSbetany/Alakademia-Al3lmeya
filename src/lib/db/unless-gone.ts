/**
 * For a new row that is saved without a lock. Null: the row that it belongs to was deleted a moment ago, for example an
 * empty subject (academic-structure, Requirement 22), so its foreign key refused it
 */
export const unlessGone = <T>(saved: PromiseLike<T>): Promise<T | null> =>
  Promise.resolve(saved).catch((error) => {
    if ((error as { code?: unknown }).code === 'P2003') return null
    throw error
  })
