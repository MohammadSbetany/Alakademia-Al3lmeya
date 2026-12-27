// Copying and sharing from a tap. Only for client components. Used by the results and by the link of an exam

/**
 * 3.9. False: the browser refused, so the user must select the text. The first way needs HTTPS. The second one is
 * old, but it works everywhere, also on http:// in the local network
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
  field.select()
  field.setSelectionRange(0, text.length)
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

export type Shared = 'shared' | 'closed' | 'impossible'
const closed = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'

/** Must be called directly in the tap: a phone opens the share window only then */
export async function openShareWindow(data: { text: string } | { files: File[] }): Promise<Shared> {
  // `share` does not exist without HTTPS, and `canShare` says whether files are allowed
  if (!navigator.share || ('files' in data && !navigator.canShare?.(data))) return 'impossible'
  try {
    await navigator.share(data)
    return 'shared'
  } catch (error) {
    return closed(error) ? 'closed' : 'impossible'
  }
}

export function saveFile(file: File): void {
  const address = URL.createObjectURL(file), link = document.createElement('a')
  link.href = address
  link.download = file.name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(address), 60_000) // Safari reads it after the click
}
