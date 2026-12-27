'use client'

import { useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { BUTTON, VARIANTS } from '@/components/ui/button-style'
import { messages } from '@/lib/i18n'
import { copyText, openShareWindow } from './share'

const texts = messages.readyResults

/** The whole text as a preview, and the two buttons (3.5 to 3.11). `address`: the WhatsApp link, null for a long text */
export function ShareText({ text, address }: { text: string; address: string | null }) {
  const [note, setNote] = useState('')
  const preview = useRef<HTMLParagraphElement>(null)

  async function copy(done: string) {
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
      <p ref={preview} dir="rtl" className="select-text rounded-lg bg-tint p-4 break-words whitespace-pre-wrap">
        {text}
      </p>
      <div className="flex flex-wrap gap-2">
        {address ? (
          <a href={address} target="_blank" rel="noopener noreferrer" className={`${BUTTON} ${VARIANTS.primary}`}>
            {texts.share}
          </a>
        ) : (
          <Button onClick={shareLong}>{texts.share}</Button>
        )}
        <Button variant="secondary" onClick={() => copy(texts.copied)}>
          {texts.copy}
        </Button>
      </div>
      <p role="status" className="empty:hidden">
        {note}
      </p>
    </div>
  )
}
