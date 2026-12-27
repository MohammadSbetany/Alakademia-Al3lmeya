'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { getMessage, messages, type MessageKey } from '@/lib/i18n'
import { fillText } from '@/lib/i18n/warnings'
import { Dialog } from './Dialog'

const t = messages.examTaking, i = messages.examIntroAnswers
export type IntroQuestion = { id: string; type: 'OPEN' | 'CHECKBOXES'; text: string; boxes: string[]; required: boolean }
type Given = Record<string, { text: string; boxes: number[] }>

/** `opensIn`: milliseconds until the start of the own period. 0: open now (2.6) */
export function StartExam({ examId, opensIn, intro, replaces, notes }: { examId: string; opensIn: number; intro: IntroQuestion[]; replaces: boolean; notes: string[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(opensIn === 0)
  const [step, setStep] = useState<'BUTTON' | 'INTRO'>('BUTTON')
  const [asking, setAsking] = useState(false)
  const [pending, setPending] = useState(false)
  const [given, setGiven] = useState<Given>({})
  const [error, setError] = useState<string>()
  const [marked, setMarked] = useState<Record<string, MessageKey>>({})

  useEffect(() => {
    if (opensIn === 0) { setOpen(true); return }
    // The new page brings the texts of 2.3 and, after a long sleep of the phone, the right time
    const timer = setTimeout(() => { setOpen(true); router.refresh() }, Math.min(opensIn, 2 ** 31 - 1))
    const visible = () => { if (document.visibilityState === 'visible') router.refresh() }
    document.addEventListener('visibilitychange', visible)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', visible) }
  }, [opensIn, router])

  const of = (id: string) => given[id] ?? { text: '', boxes: [] }
  function check() {
    const wrong = intro.filter((q) => q.required && (q.type === 'OPEN' ? of(q.id).text.trim() === '' : of(q.id).boxes.length === 0))
    setMarked(Object.fromEntries(wrong.map((q) => [q.id, 'examIntroAnswers.missing' as const])))
    setError(wrong.length > 0 ? i.missing : undefined)
    if (wrong.length === 0) setAsking(true)
  }
  async function start() {
    setPending(true)
    try {
      const response = await fetch(`/api/exams/${examId}/attempt`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({ intro: intro.map((q) => ({ id: q.id, text: q.type === 'OPEN' ? of(q.id).text : null, boxes: of(q.id).boxes })) }),
      })
      if (response.type === 'opaqueredirect') { location.assign(`/login?expired=1&exam=${examId}`); return }
      const reply = await response.json()
      if (reply.success) { router.push(`/exams/${examId}/attempt`); return }
      setMarked(Object.fromEntries((reply.refused ?? []).map((r: { id: string; error: MessageKey }) => [r.id, r.error])))
      setError(fillText(getMessage(reply.error), reply.params ?? {}))
      router.refresh() // New questions before the exam, or another state. What was entered stays (18.5)
    } catch { setError(messages.auth.busy) }
    setPending(false); setAsking(false)
  }

  if (!open) return null
  return (
    <div className="flex flex-col gap-4">
      {notes.map((x) => <p key={x} className="rounded-lg bg-tint p-3">{x}</p>)}
      {step === 'INTRO' && intro.length > 0 && <>
        <h2 className="text-xl font-bold">{i.title}</h2>
        {intro.map((q) => <fieldset key={q.id} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
          <legend className="contents"><span className="whitespace-pre-wrap font-bold" dir="auto">{q.text}</span>{q.required && <span className="text-sm text-muted">{i.required}</span>}</legend>
          {q.type === 'OPEN'
            ? <textarea aria-label={q.text} rows={3} maxLength={2000} value={of(q.id).text} onChange={(e) => setGiven({ ...given, [q.id]: { text: e.target.value, boxes: [] } })} className="rounded-lg border border-field-border p-2" />
            : q.boxes.map((box, n) => <label key={n} className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5 accent-primary" checked={of(q.id).boxes.includes(n)}
                onChange={(e) => setGiven({ ...given, [q.id]: { text: '', boxes: e.target.checked ? [...of(q.id).boxes, n] : of(q.id).boxes.filter((x) => x !== n) } })} /><span dir="auto">{box}</span></label>)}
          {marked[q.id] && <ErrorMessage>{getMessage(marked[q.id])}</ErrorMessage>}
        </fieldset>)}
      </>}
      <ErrorMessage>{error}</ErrorMessage>
      <Button onClick={() => { if (step === 'BUTTON' && intro.length > 0) setStep('INTRO'); else check() }}>{step === 'INTRO' ? i.continue : t.start}</Button>
      <Dialog open={asking} label={t.confirmStart} onClose={() => { if (!pending) setAsking(false) }}>
        <p className="font-bold">{t.confirmStart}</p>
        {replaces && <p>{t.onlyNewCounts}</p>}
        <Button pending={pending} onClick={start}>{t.start}</Button>
        <Button variant="secondary" disabled={pending} onClick={() => setAsking(false)}>{t.back}</Button>
      </Dialog>
    </div>
  )
}
