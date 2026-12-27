/** The only place that builds storage keys. The id is a UUID made by the server */
export const originalKey = (id: string) => `books/${id}/original.pdf`
export const pageKey = (id: string, page: number) => `books/${id}/pages/${page}.pdf`
