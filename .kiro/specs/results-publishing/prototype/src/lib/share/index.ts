// Pure. Used by the results and by the link of an exam (ET 17.2)

const MAX_ADDRESS = 2000
/** 3.6. Null: too long for a link that works everywhere, so the page uses Web Share (3.7) */
export function whatsAppAddress(message: string): string | null {
  const address = `https://wa.me/?text=${encodeURIComponent(message)}`
  return address.length <= MAX_ADDRESS ? address : null
}
