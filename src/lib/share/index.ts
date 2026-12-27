// Pure. For the messages of the ready results, and for the link of an exam (exam-taking 17.2)

const MAX_ADDRESS = 2000

/** 3.6. Null: too long for a link that works everywhere, so the page opens the share window instead (3.7) */
export function whatsAppAddress(message: string): string | null {
  const address = `https://wa.me/?text=${encodeURIComponent(message)}`
  return address.length <= MAX_ADDRESS ? address : null
}
