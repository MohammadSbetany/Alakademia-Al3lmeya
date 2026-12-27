// Copying, sharing and saving from a tap. Only for client components

/**
 * 3.9. False: the browser refused, so the user must select the text (3.10). The first way needs HTTPS. The second one
 * is old, but it works everywhere, also on http:// in the local network
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Not allowed: the old way
  }
  return copyWithSelection(text)
}

function copyWithSelection(text: string): boolean {
  const before = document.activeElement
  const field = document.createElement('textarea')
  field.value = text
  field.readOnly = true // No keyboard on phones
  field.setAttribute('aria-hidden', 'true')
  field.className = 'fixed inset-0 size-px text-base opacity-0' // Below 16 px an iPhone would zoom in
  // Inside an open <dialog>, only its own fields can be selected
  const place = before?.closest('dialog') ?? document.body
  place.append(field)
  field.focus({ preventScroll: true }) // `select()` alone does not focus it in every browser
  field.select()
  field.setSelectionRange(0, text.length)
  // The text itself, not what the browser makes of the selection
  const exactly = (event: ClipboardEvent) => {
    event.clipboardData?.setData('text/plain', text)
    event.preventDefault()
  }
  document.addEventListener('copy', exactly, { once: true })
  try {
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    document.removeEventListener('copy', exactly)
    field.remove()
    if (before instanceof HTMLElement) before.focus({ preventScroll: true })
  }
}

/** `closed`: the user closed the share window, which is not an error (3.11). `impossible`: use another way */
export type Shared = 'shared' | 'closed' | 'impossible'

/** Must be called directly in the tap: a phone opens the share window only then */
export async function openShareWindow(data: { text: string } | { files: File[] }): Promise<Shared> {
  // `share` does not exist without HTTPS, and `canShare` says whether files are allowed
  if (!navigator.share || ('files' in data && !navigator.canShare?.(data))) return 'impossible'
  try {
    await navigator.share(data)
    return 'shared'
  } catch (error) {
    return error instanceof DOMException && error.name === 'AbortError' ? 'closed' : 'impossible'
  }
}

export function saveFile(file: File): void {
  const address = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = address
  link.download = file.name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(address), 60_000) // Safari reads it after the click
}
