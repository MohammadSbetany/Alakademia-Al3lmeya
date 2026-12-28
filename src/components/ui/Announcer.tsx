'use client'

import { useEffect, useRef, useState } from 'react'
import { fillText, messages } from '@/lib/i18n'

const EVENT = 'announce'
/** The focus often moves at the same moment, and a screen reader that says the new focus would drop the text */
const WAIT_MS = 400

/** Lets a screen reader say a text that the page does not show as a message of its own, for example how many results a search has */
export function announce(text: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: text }))
}

/** After a change that only shows in the changed data */
export const announceSaved = () => announce(messages.academics.new.saved)

/** One for the whole site, in the layout: a region that is new on the page together with its text is often not read */
export function Announcer() {
  const [text, setText] = useState('')
  useEffect(() => {
    let waiting: string[] = []
    let timer: ReturnType<typeof setTimeout> | undefined
    const hear = (event: Event) => {
      const next = (event as CustomEvent<string>).detail
      if (!waiting.includes(next)) waiting.push(next)
      setText('') // So the same text is read again
      clearTimeout(timer)
      timer = setTimeout(() => {
        setText(waiting.join('. '))
        waiting = []
      }, WAIT_MS)
    }
    window.addEventListener(EVENT, hear)
    return () => {
      clearTimeout(timer)
      window.removeEventListener(EVENT, hear)
    }
  }, [])
  return <p role="status" data-announcer className="sr-only">{text}</p>
}

type NewsProps = {
  /** What was asked for, for example the search */
  view: string
  text: string
}

/**
 * For a list that changes on the open page: says `text` when `view` is another one. The first list is part of the page, and a
 * change of the data alone says nothing. While somebody types, it waits
 */
export function ListNews({ view, text }: NewsProps) {
  const last = useRef(view)
  useEffect(() => {
    if (last.current === view) return
    const timer = setTimeout(() => {
      last.current = view
      if (text) announce(text)
    }, WAIT_MS)
    return () => clearTimeout(timer)
  }, [view, text])
  return null
}

/** After a search or a filter: how many results are on the page now */
export function FoundNews({ view, count }: { view: string; count: number }) {
  return <ListNews view={view} text={fillText(messages.pagination.found, { count })} />
}
