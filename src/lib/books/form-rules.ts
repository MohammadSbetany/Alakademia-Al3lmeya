// The browser and the server both use these limits. Browser code imports this file directly,
// because '@/lib/books' needs the database.

/** One megabyte is 1,048,576 bytes everywhere in the site */
const MEGABYTE = 1024 * 1024

export const MAX_FILE_BYTES = 500 * MEGABYTE
/** All page files of one upload. What pages share is in each of their files, so a small book can become very large */
export const MAX_PAGES_BYTES = 2000 * MEGABYTE
export const MAX_TITLE_LENGTH = 100

/** The number for `books.size` and `books.download`: whole megabytes, at least 1 */
export const megabytes = (bytes: number): number => Math.max(1, Math.round(bytes / MEGABYTE))
