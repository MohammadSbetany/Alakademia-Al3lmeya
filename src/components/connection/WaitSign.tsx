'use client'

import { useEffect, useReducer, useState, useTransition } from 'react'
import { messages } from '@/lib/i18n'
import { onMove } from './moves'

const t = messages.connection
/** Then the person learns that it is the connection */
const SLOW_MS = 8_000
const BOX = 'fixed inset-x-4 top-4 z-50 mx-auto max-w-md rounded-xl border border-line bg-surface p-4 shadow-lg'

/**
 * One for the whole site, in the layout. A line at the top of the screen while the next page is on its way: without it, a tap
 * on a link shows nothing until the page is here. The same line is part of the first answer of the server and stays until the
 * code of the page is here, because until then the buttons do nothing (globals.css, data-loading). When the code never
 * arrives, nothing here runs, so CSS alone shows the text with the link
 */
export function WaitSign() {
  const [loaded, setLoaded] = useState(false)
  const [, moved] = useReducer((count: number) => count + 1, 0)
  // The router changes its page in the same transition, so this one ends when the next page is shown
  const [moving, startMove] = useTransition()
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    delete document.documentElement.dataset.loading
    setLoaded(true)
    return onMove(() => startMove(moved))
  }, [])

  useEffect(() => {
    if (!moving) return
    const timer = setTimeout(() => setSlow(true), SLOW_MS)
    return () => {
      clearTimeout(timer)
      setSlow(false)
    }
  }, [moving])

  return (
    <>
      {(moving || !loaded) && <div aria-hidden="true" data-wait-line={loaded ? 'move' : 'load'} />}
      {!loaded && (
        <div data-wait-text className={BOX}>
          <p>{t.pageSlow}</p>
          {/* A plain link with an empty address: the browser loads this page again, without any code */}
          <a href="" className="inline-flex min-h-11 items-center font-bold text-primary underline underline-offset-4">{t.reload}</a>
        </div>
      )}
      {/* Always there: a screen reader often does not read a region that is new together with its text */}
      <div role="status">{slow && <p className={BOX}>{t.slow}</p>}</div>
    </>
  )
}
