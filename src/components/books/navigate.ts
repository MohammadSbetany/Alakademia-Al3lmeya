// Leaving the reader with a full load of the page, so nothing of the book stays in the browser
export const replacePage = (address: string) => window.location.replace(address)
export const reloadPage = () => window.location.reload()
