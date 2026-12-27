const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/** The ID of a file as it is in the database, never the text of an address */
function folder(fileId: string): string {
  if (!UUID.test(fileId)) throw new Error('A storage key needs the ID of a file')
  return `books/${fileId}`
}

// The only place that builds storage keys. No name, subject or person is in a key

export const originalKey = (fileId: string): string => `${folder(fileId)}/original.pdf`

/** Pages are counted from 1 */
export function pageKey(fileId: string, page: number): string {
  if (!Number.isInteger(page) || page < 1) throw new Error('A storage key needs the number of a page')
  return `${folder(fileId)}/pages/${page}.pdf`
}
