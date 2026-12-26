import type { Warning } from '@/lib/academics/warnings'

/** Replaces {name} in a message text */
export function fillText(text: string, params: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => String(params[name] ?? whole))
}

type Texts = { warning: Record<Warning['code'], string>; label: Record<string, string>; studyYear: Record<string, string> }

/** The Arabic text of a warning. A new code without a text does not compile. */
export function warningText({ code, params }: Warning, texts: Texts): string {
  const shown: Record<string, string | number> = {}
  for (const [name, value] of Object.entries(params)) {
    if (Array.isArray(value)) continue // The subjects of W1 are shown as a list below the text
    if (name === 'label') shown.label = texts.label[value]
    else if (name === 'studyYear') shown.studyYear = texts.studyYear[value]
    else shown[name] = value
  }
  return fillText(texts.warning[code], shown)
}
