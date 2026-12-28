// A text that a person typed, in a search with LIKE. Prisma does not escape it: % and _ would match any text

export const escapeLike = (text: string): string => text.replace(/[\\%_]/g, '\\$&')

/** For `contains` of Prisma: the text as it is, without a difference between large and small letters */
export const containing = (text: string) => ({ contains: escapeLike(text), mode: 'insensitive' as const })
