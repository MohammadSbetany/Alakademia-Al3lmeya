// The text of a search in a cookie. Next.js decodes a new cookie twice before it renders the page after a redirect, so a
// text with the sign % would stop the page or change on the way. These characters stay the same however often they are decoded

export const toCookie = (text: string): string => Buffer.from(text).toString('base64url')

/** Never throws, also for a cookie that was changed by hand */
export const fromCookie = (value: string | undefined): string => Buffer.from(value ?? '', 'base64url').toString()
