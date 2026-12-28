import { foldText } from '@/lib/arabic'

// A text that a person typed, in a search with LIKE. Prisma does not escape it: % and _ would match any text

export const escapeLike = (text: string): string => text.replace(/[\\%_]/g, '\\$&')

/** A typed text of which nothing stays, for example only tatweel, is searched as it is. So it finds nobody, and not everybody */
const part = (text: string): string => escapeLike(foldText(text) || text)

/** For `contains` of Prisma. Only for a column `searchName`, where the saved text has the same form */
export const containing = (text: string) => ({ contains: part(text) })

/** The same search for LIKE in a raw query, only for a column `search_name` */
export const containingPattern = (text: string): string => `%${part(text)}%`
