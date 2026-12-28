'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Textarea } from '@/components/ui/Textarea'
import { useSafeRefresh } from '@/components/ui/use-safe-refresh'
import { fillText, formatTime, getMessage, messages, type MessageKey } from '@/lib/i18n'
import { useFreshPage } from './use-fresh-page'

const t = messages.examTaking
const i = messages.examIntroAnswers
const TICK = 2_000

export type IntroQuestion = { id: string; type: 'OPEN' | 'CHECKBOXES'; text: string; boxes: string[]; required: boolean }
type Answer = { text: string; boxes: number[] }
const NOTHING: Answer = { text: '', boxes: [] }

type Props = {
  examId: string
  /** The time of the server when it made the page */
  now: string
  /** The own period */
  startsAt: string
  endsAt: string
  minutes: number
  sessionEndsAt: string
  /** The server allows a start (2.1) */
  canStart: boolean
  /** The start is still to come */
  waits: boolean
  /** Empty until the student can start */
  intro: IntroQuestion[]
  /** There is an earlier attempt (9.3) */
  replaces: boolean
}

type Reply =
  | { success: true }
  | { success: false; error: MessageKey; params?: Record<string, string>; refused?: { id: string; error: MessageKey }[] }

/** The time of the server, also when the clock of the phone is wrong */
function useServerTime(now: string): number {
  const [time, setTime] = useState(() => Date.parse(now))
  useEffect(() => {
    const ahead = Date.parse(now) - Date.now()
    const update = () => setTime(Date.now() + ahead)
    update()
    const timer = setInterval(update, TICK)
    return () => clearInterval(timer)
  }, [now])
  return time
}

/** 2.2 to 2.6 and Requirement 18. It stays on the page after a refused start, so that its text stays too (2.5) */
export function StartExam({ examId, canStart, waits, intro, replaces, minutes, ...times }: Props) {
  const router = useRouter()
  const [safeRefresh, refreshing] = useSafeRefresh()
  const time = useServerTime(times.now)
  useFreshPage(times.now)
  const [startsAt, endsAt, sessionEndsAt] = [times.startsAt, times.endsAt, times.sessionEndsAt].map(Date.parse)

  const [showIntro, setShowIntro] = useState(false)
  const [asking, setAsking] = useState(false)
  const [pending, setPending] = useState(false)
  const [given, setGiven] = useState<Record<string, Answer>>({})
  const [error, setError] = useState<string>()
  const [marked, setMarked] = useState<Record<string, MessageKey>>({})
  const [markings, setMarkings] = useState(0)
  const form = useRef<HTMLDivElement>(null)
  const errorId = useId()

  // The start or the end has come. Again with each tick, until the server says so too. `refreshing` is no dependency,
  // so a quick answer does not start the next one at once
  const due = canStart ? time >= endsAt : waits && time >= startsAt
  useEffect(() => {
    if (due && !refreshing) safeRefresh()
  }, [due, time, safeRefresh])

  useEffect(() => {
    if (showIntro) form.current?.querySelector('h2')?.focus()
  }, [showIntro])
  useEffect(() => {
    if (markings > 0) form.current?.querySelector<HTMLElement>('[data-marked] :is(textarea, input)')?.focus()
  }, [markings])

  function mark(wrong: { id: string; error: MessageKey }[]) {
    setMarked(Object.fromEntries(wrong.map(({ id, error }) => [id, error])))
    if (wrong.length > 0) setMarkings((count) => count + 1)
  }

  const answer = (id: string) => given[id] ?? NOTHING
  function enter(id: string, next: Answer) {
    setGiven({ ...given, [id]: next })
    setMarked(({ [id]: _done, ...others }) => others)
  }

  function next() {
    setError(undefined)
    if (intro.length > 0 && !showIntro) return setShowIntro(true)
    const missing = intro.filter(({ id, type, required }) =>
      required && (type === 'OPEN' ? answer(id).text.trim() === '' : answer(id).boxes.length === 0))
    if (missing.length === 0) return setAsking(true)
    mark(missing.map(({ id }) => ({ id, error: 'examIntroAnswers.missing' })))
  }

  const toLogin = () => location.assign(`/login?expired=1&exam=${examId}`)

  async function start() {
    setPending(true)
    let answered = false
    try {
      const response = await fetch(`/api/exams/${examId}/attempt`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        redirect: 'manual',
        signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({
          intro: intro.map(({ id, type }) => ({ id, text: type === 'OPEN' ? answer(id).text : null, boxes: answer(id).boxes })),
        }),
      })
      answered = true
      if (response.type === 'opaqueredirect') return toLogin()
      // Nothing has changed, and loading the page again could be refused too. Then the browser leaves it with all answers
      if (response.status === 429) {
        setError(messages.auth.busy)
        setPending(false)
        return setAsking(false)
      }
      const reply: Reply = await response.json()
      if (reply.success) return router.push(`/exams/${examId}/attempt`)
      if (reply.error === 'auth.sessionExpired') return toLogin()
      const refused = reply.refused ?? []
      mark(refused)
      // Else it stands beside each question
      if (refused.length === 0) setError(fillText(getMessage(reply.error), reply.params ?? {}))
      if (reply.error === 'academics.staleData') setShowIntro(true)
      // New questions before the exam, or another state (18.5)
      router.refresh()
    } catch {
      setError(answered ? messages.auth.busy : messages.connection.noAnswer)
      safeRefresh() // The attempt can exist, and only its answer was lost (2.8)
    }
    setPending(false)
    setAsking(false)
  }

  const open = canStart || (waits && time >= startsAt)
  const left = Math.max(0, Math.floor((endsAt - time) / 60_000))
  const end = Math.min(endsAt, time + minutes * 60_000)

  if (!open) return <ErrorMessage>{error}</ErrorMessage>
  return (
    <section ref={form} aria-label={t.start} className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4">
      <p>{t.rules}</p>
      {left < minutes && <p className="font-bold">{fillText(t.lessTime, { time: formatTime(new Date(endsAt)), minutes: left })}</p>}
      {sessionEndsAt < end && <p className="font-bold">{t.sessionTooShort}</p>}

      {showIntro && intro.length > 0 && (
        <>
          <h2 tabIndex={-1} className="text-xl font-bold">{i.title}</h2>
          {intro.map(({ id, type, text, boxes, required }) => {
            const label = <span dir="auto" className="whitespace-pre-wrap wrap-anywhere">{text}</span>
            const wrong = marked[id] && getMessage(marked[id])
            if (type === 'OPEN') {
              return (
                <div key={id} data-marked={wrong ? '' : undefined}>
                  <Textarea
                    label={label} required={required} rows={3} maxLength={2_000} error={wrong} value={answer(id).text}
                    onChange={(event) => enter(id, { text: event.target.value, boxes: [] })}
                  />
                </div>
              )
            }
            return (
              <fieldset key={id} data-marked={wrong ? '' : undefined} aria-describedby={wrong ? `${errorId}-${id}` : undefined}>
                <legend className="font-bold">
                  {label}
                  {required && <span className="text-sm font-normal text-muted"> ({i.required})</span>}
                </legend>
                {boxes.map((box, place) => (
                  <label key={place} className="flex min-h-11 cursor-pointer items-center gap-3">
                    <input
                      type="checkbox"
                      className="size-5 shrink-0 accent-primary"
                      checked={answer(id).boxes.includes(place)}
                      onChange={(event) => enter(id, {
                        text: '',
                        boxes: event.target.checked ? [...answer(id).boxes, place] : answer(id).boxes.filter((other) => other !== place),
                      })}
                    />
                    <span dir="auto" className="min-w-0 wrap-anywhere">{box}</span>
                  </label>
                ))}
                <ErrorMessage id={`${errorId}-${id}`}>{wrong}</ErrorMessage>
              </fieldset>
            )
          })}
        </>
      )}

      <ErrorMessage>{error}</ErrorMessage>
      {/* Busy for the moment between the start time and the answer of the server */}
      <Button pending={!canStart} onClick={next} className="sm:self-start">{showIntro && intro.length > 0 ? i.continue : t.start}</Button>
      <ConfirmDialog
        open={asking}
        title={t.confirmStart}
        description={replaces ? t.onlyNewCounts : t.rules}
        confirmLabel={t.start}
        cancelLabel={t.back}
        pending={pending}
        onConfirm={start}
        onClose={() => setAsking(false)}
      />
    </section>
  )
}
