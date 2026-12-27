'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { post } from '@/components/bulk-save/post'
import { useLeaveGuard } from '@/components/bulk-save/use-leave-guard'
import { QuestionPager, usePager } from '@/components/exam-taking/QuestionPager'
import { SubmitDialog } from '@/components/exam-taking/SubmitDialog'
import { Button } from '@/components/ui/Button'
import { TextLink } from '@/components/ui/TextLink'
import type { Outcome } from '@/lib/academics/change'
import type { PracticeQuestionView } from '@/lib/db/queries/practice-exams'
import { fillText, getMessage, messages } from '@/lib/i18n'
import type { Saved } from '@/lib/practice/operations'

const t = messages.examTaking

export const SAVE_LIMIT = 10_000

/** Why the page shows no question anymore */
type End = { text: string; result?: boolean }
type Choices = ReadonlyMap<string, number>
type Refused = Extract<Outcome<Saved>, { error: unknown }>

/**
 * The questions of one practice exam. Each choice is saved at once, one request at a time. A choice that did not arrive
 * stays on the page and goes with the next one, and the submission sends all of this page (3.3, 3.4).
 * Nothing is stored on the device.
 */
export function PracticeScreen({ id, questions }: { id: string; questions: PracticeQuestionView[] }) {
  const router = useRouter()
  const [choices, setChoices] = useState<Choices>(new Map())
  const [confirmed, setConfirmed] = useState<Choices>(new Map())
  const [failed, setFailed] = useState(false)
  const [hadFailed, setHadFailed] = useState(false)
  const [submit, setSubmit] = useState<'NO' | 'ASKING' | 'SENDING' | 'FAILED'>('NO')
  const [end, setEnd] = useState<End | null>(null)
  // For the requests, which go on after a new drawing
  const live = useRef({ choices: new Map<string, number>(), confirmed: new Map<string, number>(), saving: false, stopped: false, made: 0 })

  const shown = useMemo(
    () => questions.map((q) => ({ id: String(q.place), text: q.text, options: q.options })),
    [questions]
  )
  const answers = useMemo(() => {
    const saved = questions.flatMap((q) => (q.chosen === null ? [] : [[String(q.place), q.chosen] as const]))
    return new Map([...saved, ...choices])
  }, [questions, choices])
  const pager = usePager(shown, answers)
  const unsaved = [...choices].filter(([place, key]) => confirmed.get(place) !== key).length
  useLeaveGuard(!end && unsaved > 0)

  /** Null: nobody knows whether it was saved */
  async function send(sent: [string, number][], submitting: boolean) {
    const body = { answers: sent.map(([place, key]) => [Number(place), key]), submit: submitting }
    const outcome = await post<Saved>(`/api/practice-exams/${id}/answers`, body, SAVE_LIMIT)
    if (outcome?.success) {
      for (const [place, key] of sent) live.current.confirmed.set(place, key)
      setConfirmed(new Map(live.current.confirmed))
      setFailed(false)
    }
    return outcome
  }

  /** The answers that end the page. Others mean that nothing was saved, for example a busy server */
  function refuse(outcome: Refused): boolean {
    const { error, params } = outcome
    if (error === 'auth.sessionExpired') location.assign('/login?expired=1')
    else if (error === 'practice.over' || error === 'practice.openExam') {
      setEnd({ text: fillText(getMessage(error), params ?? {}) })
      // Takes the questions out of the page too, also out of the memory of the browser
      router.refresh()
    } else if (error === 'academics.staleData') setEnd({ text: getMessage(error), result: true }) // Submitted elsewhere
    else if (error === 'auth.actionForbidden') setEnd({ text: getMessage(error) })
    else return false
    live.current.stopped = true
    return true
  }

  async function save() {
    const now = live.current
    if (now.saving || now.stopped) return
    now.saving = true
    while (!now.stopped) {
      const sent = [...now.choices].filter(([place, key]) => now.confirmed.get(place) !== key)
      if (sent.length === 0) break
      const made = now.made
      const outcome = await send(sent, false)
      // A submission is on its way: its answer counts, not this one
      if (now.stopped) break
      if (outcome?.success) continue
      if (outcome && 'error' in outcome && refuse(outcome)) break
      setFailed(true)
      setHadFailed(true)
      // Again at once only when something was chosen meanwhile
      if (now.made === made) break
    }
    now.saving = false
  }

  function choose(questionId: string, key: number) {
    live.current.choices.set(questionId, key)
    live.current.made++
    setChoices(new Map(live.current.choices))
    void save()
  }

  // Also without a next choice, when the connection comes back
  const retry = useRef(save)
  useEffect(() => {
    retry.current = save
  })
  useEffect(() => {
    const online = () => void retry.current()
    window.addEventListener('online', online)
    return () => window.removeEventListener('online', online)
  }, [])

  async function submitNow() {
    live.current.stopped = true
    setSubmit('SENDING')
    const outcome = await send([...live.current.choices], true)
    if (outcome?.success) return router.replace(`/student/practice/${id}/result`)
    if (outcome && 'error' in outcome && refuse(outcome)) return
    live.current.stopped = false
    setSubmit('FAILED')
  }

  if (end) return <Ended id={id} {...end} />

  const offline = messages.questionBank.connectionLost
  return (
    <>
      {/* The name also keeps the focus below the bar (globals.css) */}
      <div data-exam-bar className="top-0 z-10 -mx-4 border-b border-line bg-page px-4 py-2 [@media(min-height:30rem)]:sticky">
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <p data-save-state className={`min-w-0 flex-1 text-sm ${failed ? 'font-bold' : 'text-muted'}`}>
            {failed ? offline : unsaved > 0 ? t.saving : choices.size > 0 ? <><span aria-hidden="true">✓ </span>{t.saved}</> : null}
          </p>
          <Button variant="secondary" onClick={() => setSubmit('ASKING')}>{t.submit}</Button>
        </div>
        {/* Screen readers hear only a lost connection and its return, not every save */}
        <p role="status" className="sr-only">{failed ? offline : hadFailed && unsaved === 0 ? t.saved : ''}</p>
      </div>
      <QuestionPager pager={pager} onChoose={choose} />
      <SubmitDialog
        open={submit !== 'NO'} pager={pager} sending={submit === 'SENDING'} failed={submit === 'FAILED'}
        onSubmit={submitNow} onClose={() => setSubmit('NO')}
      />
    </>
  )
}

/** It takes the focus, because the question with the focus is gone */
function Ended({ id, text, result }: End & { id: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <div ref={ref} tabIndex={-1} role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-5">
      <p className="text-lg font-bold">{text}</p>
      <div className="-mx-3 flex flex-col">
        {result && <TextLink href={`/student/practice/${id}/result`}>{messages.practiceNew.showResult}</TextLink>}
        <TextLink href="/student/practice">{messages.practice.title}</TextLink>
      </div>
    </div>
  )
}
