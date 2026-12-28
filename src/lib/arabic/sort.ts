const collator = new Intl.Collator('ar')

/**
 * The one order of Arabic texts in the code, for `sort()`. In the database, "ar-x-icu" of the columns gives the same one:
 * a name with a hamza on its alif stands beside the same name without it, and the article counts. Texts that look the
 * same still have a fixed order.
 */
export const compareArabic = (a: string, b: string): number => collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0)
