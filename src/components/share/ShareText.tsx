'use client'

import { useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { BUTTON, VARIANTS } from '@/components/ui/button-style'
import { messages } from '@/lib/i18n'
import { whatsAppAddress } from '@/lib/share'
import { copyText, openShareWindow } from './share'

const texts = messages.readyResults

/** The whole text as a preview, and the buttons to share and to copy it (3.5 to 3.11) */
export function ShareText({ text }: { text: string }) {
  const [note, setNote] = useState('')
  const preview = useRef<HTMLParagraphElement>(null)
  const address = whatsAppAddress(text)

  async function copy(done: string) {
    setNote('') // So a screen reader also says the same note again
    if (await copyText(text)) return setNote(done)
    if (preview.current) getSelection()?.selectAllChildren(preview.current)
    setNote(texts.copyFailed)
  }

  async function shareLong() {
    setNote('')
    if ((await openShareWindow({ text })) === 'impossible') await copy(texts.longCopied)
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Above the text: a message with 60 names is several screens long on a phone */}
      <div className="flex flex-col gap-3 sm:flex-row">
        {address ? (
          // A link, so that no popup blocker stops it. WhatsApp does not learn from which page it came
          <a href={address} target="_blank" rel="noopener noreferrer" className={`${BUTTON} ${VARIANTS.primary}`}>
            {texts.share}
          </a>
        ) : (
          <Button onClick={shareLong}>{texts.share}</Button>
        )}
        <Button variant="secondary" onClick={() => copy(texts.copied)}>{texts.copy}</Button>
      </div>
      <div role="status" className="font-bold empty:-mb-3">{note}</div>
      <p ref={preview} dir="rtl" className="rounded-lg bg-tint p-4 whitespace-pre-wrap wrap-anywhere select-text">{text}</p>
    </div>
  )
}
