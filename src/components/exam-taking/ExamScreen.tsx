'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useLeaveGuard } from '@/components/bulk-save/use-leave-guard'
import { questionFont } from '@/components/question-bank/QuestionText'
import { useAfterLogout } from '@/components/layout/SessionWatch'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { TextLink } from '@/components/ui/TextLink'
import { fillText, formatTime, messages } from '@/lib/i18n'
import { AttemptClient, type Notice, type Question, type View } from './attempt-client'
import { EndText } from './EndText'
import { ExamBar, offlineText } from './ExamBar'
import { QuestionPager, usePager, type Pager } from './QuestionPager'
import { SubmitDialog } from './SubmitDialog'

const t = messages.examTaking, n = messages.examTakingNew

type Props = { attemptId: string; examId: string; title: string }

/** The page itself contains no question. They come only with the answer to a POST, and live only in the memory of this component (§6) */
export function ExamScreen({ attemptId, examId, title }: Props) {
  const router = useRouter()
  const [client] = useState(() => new AttemptClient(attemptId))
  const view = useSyncExternalStore(client.subscribe, client.getView, client.getView)
  // Here, so that the student is at the same question after "continue here" or a restored exam
  const pager = usePager(view.questions, view.answers)
  useEffect(() => client.connect(), [client])
  useAfterLogout(client.save) // 13.5: not only at the next save

  const hidden = useEmptyAfterLeaving()
  useQuranFont(view.questions)
  // After a login the device sends its choices. Without storage only this page has them
  const leavingLoses = view.phase === 'RUNNING' || (view.phase === 'LOGIN' && !view.kept)
  useLeaveGuard(view.waiting > 0 && leavingLoses)

  // The new attempt of a makeup exam runs somewhere else (9.3)
  const replaced = view.ended?.by === 'REPLACED'
  useEffect(() => {
    if (replaced) router.replace(`/exams/${examId}`)
  }, [replaced, router, examId])

  if (hidden || replaced) return null
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 pb-10">
      <h1 className="pt-3 text-lg font-bold">{title}</h1>
      <Body view={view} client={client} pager={pager} examId={examId} />
    </main>
  )
}

/** 13.5: a browser may keep the whole page in memory for its back button. It keeps an empty one, and coming back loads it again */
function useEmptyAfterLeaving(): boolean {
  const [hidden, setHidden] = useState(false)
  useEffect(() => {
    const leave = () => flushSync(() => setHidden(true))
    const comeBack = (event: PageTransitionEvent) => { if (event.persisted) location.reload() }
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', comeBack)
    return () => {
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', comeBack)
    }
  }, [])
  return hidden
}

/** 4.8: a browser loads a font only when it draws with it, and then there may be no connection */
function useQuranFont(questions: Question[]) {
  const needed = questions.some((q) => questionFont([q.text, ...q.options.map((option) => option.text)]) !== '')
  useEffect(() => {
    if (needed) document.fonts?.load("1em 'Scheherazade New'").catch(() => {}) // Then the normal font shows the text
  }, [needed])
}

function Body({ view, client, pager, examId }: { view: View; client: AttemptClient; pager: Pager<Question>; examId: string }) {
  switch (view.phase) {
    case 'LOADING':
      return <p role="status">{n.loading}</p>
    case 'FAILED':
      return <Message text={n.openFailed}><Button onClick={client.open}>{n.retry}</Button></Message>
    case 'OTHER_PAGE':
      return (
        <Message text={t.otherPage}>
          <ErrorMessage>{view.openFailed ? n.openFailed : undefined}</ErrorMessage>
          <Button pending={view.opening} onClick={client.open}>{t.continueHere}</Button>
        </Message>
      )
    case 'LOGIN':
      return (
        <Message text={messages.auth.sessionExpired}>
          {view.waiting > 0 && <p>{fillText(n.waitingForLogin, { count: view.waiting })}</p>}
          <ButtonLink href={`/login?expired=1&exam=${examId}`}>{messages.login.submit}</ButtonLink>
        </Message>
      )
    case 'CANCELLED':
      return <Message text={t.cancelled}><ToDashboard /></Message>
    case 'FORBIDDEN':
      return <Message text={messages.auth.forbidden}><ToDashboard /></Message>
    // One place for both, so the focus does not move twice
    case 'TIME_UP':
    case 'ENDED':
      return (
        <Message>
          <EndText by={view.ended?.by ?? 'TIME'} at={view.ended?.at ?? ''} lost={view.ended?.lost ?? 0} />
          {!view.ended && view.offline && view.waiting > 0 && <p>{fillText(n.unknownAtEnd, { count: view.waiting })}</p>}
          {view.ended && <ButtonLink href={`/exams/${examId}`} variant="secondary">{n.toExam}</ButtonLink>}
        </Message>
      )
    case 'RUNNING':
      return <Running view={view} client={client} pager={pager} />
  }
}

const ToDashboard = () => <div className="-mx-3"><TextLink href="/student/dashboard">{messages.forbidden.toDashboard}</TextLink></div>

/** It takes the focus, because the question with the focus is gone. Nothing else on this page does that (15.5) */
function Message({ text, children }: { text?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <div
      ref={ref} tabIndex={-1} role="alert"
      className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-5"
    >
      {text && <p className="text-lg font-bold">{text}</p>}
      {children}
    </div>
  )
}

function Running({ view, client, pager }: { view: View; client: AttemptClient; pager: Pager<Question> }) {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <ExamBar view={view}>
        <Button variant="secondary" onClick={() => setAsking(true)}>{t.submit}</Button>
      </ExamBar>
      <Notices
        notices={view.notices}
        onHide={() => {
          client.hideNotices()
          pager.heading.current?.focus()
        }}
      />
      <QuestionPager
        pager={pager} onChoose={client.choose}
        // Always there, so a screen reader hears a correction of the open question
        note={(q) => (
          <div role="status" className="empty:-mb-3">
            {q.corrected && <p className="rounded-lg border border-line bg-tint p-3">{t.corrected}</p>}
          </div>
        )}
      />
      <SubmitDialog
        open={asking} pager={pager} sending={view.submit === 'SENDING'} failed={view.submit === 'FAILED'}
        onSubmit={client.submit}
        onClose={() => {
          setAsking(false)
          client.closeSubmit()
        }}
      />
    </>
  )
}

const NOTICE = { REMOVED: t.removed, ADDED: t.added }

function Notices({ notices, onHide }: { notices: Notice[]; onHide: () => void }) {
  const shown = notices.length > 0
  return (
    <div className={shown ? 'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-tint p-3' : 'sr-only'}>
      <div role="status">
        {notices.map((notice) => (
          <p key={notice.kind === 'TIME' ? notice.endsAt : notice.kind}>
            {notice.kind === 'TIME' ? fillText(t.timeChanged, { time: formatTime(new Date(notice.endsAt)) }) : NOTICE[notice.kind]}
          </p>
        ))}
      </div>
      {shown && <Button variant="secondary" onClick={onHide}>{n.understood}</Button>}
    </div>
  )
}
