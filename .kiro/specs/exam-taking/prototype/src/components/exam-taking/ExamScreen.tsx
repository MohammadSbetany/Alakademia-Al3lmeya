'use client'

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { flushSync } from 'react-dom'
import { Button } from '@/components/ui/Button'
import { formatTime, messages, getMessage } from '@/lib/i18n'
import { fillText } from '@/lib/i18n/warnings'
import { AttemptClient, type Notice, type View } from './attempt-client'
import { QuestionPager, usePager } from './QuestionPager'
import { SubmitDialog } from './SubmitDialog'
import { useLeaveGuard } from './use-leave-guard'

const t = messages.examTaking, n = messages.examTakingNew

/** The page itself contains no question: they come only with the answer to openAttempt(), and live only in the memory of this component (§6) */
export function ExamScreen({ attemptId, examId, title }: { attemptId: string; examId: string; title: string }) {
  const router = useRouter()
  const [client] = useState(() => new AttemptClient(attemptId))
  const view = useSyncExternalStore(client.subscribe, client.getView, client.getView)
  const [hidden, setHidden] = useState(false)
  useEffect(() => client.connect(), [client])

  // 13.5: a browser may keep the whole page in memory for its back button. It keeps an empty one, and coming back loads it again
  useEffect(() => {
    const leave = () => flushSync(() => setHidden(true))
    const back = (e: PageTransitionEvent) => { if (e.persisted) location.reload() }
    window.addEventListener('pagehide', leave); window.addEventListener('pageshow', back)
    return () => { window.removeEventListener('pagehide', leave); window.removeEventListener('pageshow', back) }
  }, [])
  useLeaveGuard(view.waiting > 0 && view.phase === 'RUNNING')
  // The new attempt of a makeup exam runs somewhere else (9.3)
  const replaced = view.ended?.by === 'REPLACED'
  useEffect(() => { if (replaced) router.replace(`/exams/${examId}`) }, [replaced, router, examId])

  if (hidden || replaced) return null
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 pb-10">
      <h1 className="pt-4 text-lg font-bold">{title}</h1>
      <Body view={view} client={client} examId={examId} />
    </main>
  )
}

function Body({ view, client, examId }: { view: View; client: AttemptClient; examId: string }) {
  switch (view.phase) {
    case 'LOADING': return <p role="status">{n.loading}</p>
    case 'FAILED': return <Message text={n.openFailed}><Button onClick={client.open}>{n.retry}</Button></Message>
    case 'OTHER_PAGE': return <Message text={t.otherPage}><Button pending={view.busy} onClick={client.open}>{t.continueHere}</Button></Message>
    case 'LOGIN': return <Message text={messages.auth.sessionExpired}>
      {view.waiting > 0 && <p>{fillText(t.offline, { count: view.waiting })}</p>}
      <a className="font-bold text-primary underline" href={`/login?expired=1&exam=${examId}`}>{messages.login.title}</a></Message>
    case 'CANCELLED': return <Message text={t.cancelled} />
    case 'FORBIDDEN': return <Message text={getMessage('auth.forbidden')} />
    case 'ENDED': return <Ended {...view.ended!} examId={examId} />
    case 'TIME_UP': return <Message text={t.timeOver}>{view.offline && view.waiting > 0 && <p>{fillText(t.offline, { count: view.waiting })}</p>}</Message>
    case 'RUNNING': return <Running view={view} client={client} />
  }
}

function Message({ text, children }: { text: string; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return <div ref={ref} tabIndex={-1} role="alert" className="flex flex-col items-start gap-4 rounded-xl border border-line bg-surface p-5"><p className="font-bold">{text}</p>{children}</div>
}

export function Ended({ by, at, lost, examId }: { by: string; at: string; lost: number; examId?: string }) {
  return (
    <Message text={by === 'WITHDRAWN' ? t.withdrawn : by === 'SUBMITTED' ? t.submitted : t.timeOver}>
      {by === 'SUBMITTED' && <><p>{fillText(n.submittedAt, { time: formatTime(new Date(at)) })}</p><p>{t.resultLater}</p></>}
      {by === 'TIME' && lost > 0 && <p>{fillText(t.lost, { count: lost })}</p>}
      {examId && <a className="font-bold text-primary underline" href={`/exams/${examId}`}>{n.toExam}</a>}
    </Message>
  )
}

function Running({ view, client }: { view: View; client: AttemptClient }) {
  const [asking, setAsking] = useState(false)
  const pager = usePager(view.questions, view.answers)
  const close = () => { setAsking(false); client.dismiss() }
  return (
    <>
      <div className="top-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-2 border-b border-line bg-page px-4 py-2 [@media(min-height:30rem)]:sticky">
        <Timer deadline={view.deadline} />
        <Button onClick={() => setAsking(true)}>{t.submit}</Button>
        <SaveState view={view} />
      </div>
      <div aria-live="polite">{view.notices.map((x, i) => <p key={i} className="rounded-lg bg-tint p-3">{noticeText(x)}</p>)}</div>
      <QuestionPager pager={pager} onChoose={client.choose} note={(q) => q.corrected && <p className="rounded-lg bg-tint p-3">{t.corrected}</p>} />
      <SubmitDialog open={asking} pager={pager} sending={view.submit === 'SENDING'} failed={view.submit === 'FAILED'} onSubmit={client.submit} onClose={close} />
    </>
  )
}

const noticeText = (x: Notice) => x.kind === 'TIME' ? fillText(t.timeChanged, { time: formatTime(new Date(x.endsAt)) }) : x.kind === 'REMOVED' ? t.removed : t.added

function SaveState({ view }: { view: View }) {
  const text = view.offline ? fillText(t.offline, { count: view.waiting }) : view.waiting > 0 ? t.saving : t.saved
  return <>
    <p data-save className={`w-full text-sm ${view.offline ? 'font-bold' : 'text-muted'}`}>{text}</p>
    {/* Screen readers hear only the change to or from "no connection", not every save (15.3) */}
    <p role="status" className="sr-only">{view.offline ? t.offline.split('.')[0] : ''}</p>
  </>
}

const SPOKEN = [[600, t.left.ten], [300, t.left.five], [60, t.left.one]] as const
function Timer({ deadline }: { deadline: number }) {
  const read = () => Math.max(0, Math.ceil((deadline - performance.now()) / 1000))
  const [left, setLeft] = useState(read)
  const last = useRef(left)
  const [spoken, setSpoken] = useState('')
  useEffect(() => {
    const tick = () => {
      const now = read(), passed = SPOKEN.findLast(([s]) => last.current > s && now <= s)
      if (passed) setSpoken(passed[1])
      last.current = now; setLeft(now)
    }
    tick()
    const timer = setInterval(tick, 250)
    return () => clearInterval(timer)
  })
  const two = (x: number) => String(x).padStart(2, '0')
  return <>
    <p role="timer" aria-live="off"><span className="text-sm">{n.timeLeft} </span><bdi className="text-lg font-bold tabular-nums">{left >= 3600 && `${Math.floor(left / 3600)}:`}{two(Math.floor(left / 60) % 60)}:{two(left % 60)}</bdi></p>
    <p role="status" className={spoken ? 'order-last w-full rounded-lg bg-tint p-2 font-bold' : 'sr-only'}>{spoken}</p>
  </>
}
