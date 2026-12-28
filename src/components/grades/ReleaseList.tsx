'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { fillWithZeroAction, releaseGradesAction, type Released } from '@/app/actions/grade-release'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import type { ReleaseOffering } from '@/lib/db/queries/grade-pages'
import type { YearOutcome } from '@/lib/db/queries/year-outcome'
import { fillText, messages } from '@/lib/i18n'
import { TotalText } from './TotalText'
import { YearSummary } from './YearSummary'

const texts = messages.grades
/** The limits of one release (design 11.4) */
const MAX_OFFERINGS = 60
const MAX_STUDENTS = 1000

type Offerings = { offerings: { offeringId: string; ready: string[] }[] }
type Missing = { offeringId: string; missing: Record<string, string[]> }

const CHECK = 'flex min-h-11 cursor-pointer items-center gap-3 py-1'
const BOX = 'size-5 shrink-0 accent-primary'

/**
 * The offerings of the release page. The choices stay while admin changes the filters or turns pages (as in AS 10.5),
 * so a chosen offering is kept as it was shown, also when it is not on the page now
 */
export function ReleaseList({ offerings, empty }: { offerings: ReleaseOffering[]; empty?: ReactNode }) {
  const [chosen, setChosen] = useState<Record<string, ReleaseOffering>>({})
  /** Enrollments that admin takes out of the release (6.4) */
  const [takenOut, setTakenOut] = useState<ReadonlySet<string>>(new Set())
  /** Students who are not ready, chosen for "count the missing as zero", by enrollment */
  const [zero, setZero] = useState<ReadonlySet<string>>(new Set())
  const [asking, setAsking] = useState<'RELEASE' | Missing | null>(null)
  const [done, setDone] = useState('')
  const [year, setYear] = useState<YearOutcome | null>(null)

  const release = useChange<Offerings, Released>(releaseGradesAction, (data) => {
    setAsking(null)
    setChosen({})
    setTakenOut(new Set())
    setDone(texts.releaseDone)
    setYear(data.year)
  })
  // The button of "count as zero" goes with the last missing part, so the keyboard goes to the message
  const message = useRef<HTMLParagraphElement>(null)
  const [filled, setFilled] = useState(0)
  useEffect(() => {
    if (filled) message.current?.focus()
  }, [filled])
  const fill = useChange<Missing, { students: number }>(fillWithZeroAction, () => {
    setFilled((times) => times + 1)
    setAsking(null)
    setZero(new Set())
    setDone(texts.saved)
  })

  // A chosen offering on the page has newer data than the one that was chosen
  const shown = new Map(offerings.map((o) => [o.id, o]))
  const selected = Object.values(chosen).map((o) => shown.get(o.id) ?? o)
  const releasing = selected
    .map((o) => ({ offering: o, ready: o.ready.map((s) => s.enrollmentId).filter((id) => !takenOut.has(id)) }))
    .filter(({ ready }) => ready.length > 0)
  const isFull = selected.length >= MAX_OFFERINGS
  const tooMany = releasing.reduce((sum, { ready }) => sum + ready.length, 0) > MAX_STUDENTS
  const input: Offerings = { offerings: releasing.map(({ offering, ready }) => ({ offeringId: offering.id, ready })) }

  const flipped = (set: ReadonlySet<string>, id: string) => {
    const next = new Set(set)
    if (!next.delete(id)) next.add(id)
    return next
  }
  function startAgain() {
    setDone('')
    setYear(null)
  }
  function choose(offering: ReleaseOffering) {
    startAgain()
    setChosen((now) => {
      const next = { ...now }
      if (next[offering.id]) delete next[offering.id]
      else next[offering.id] = offering
      return next
    })
  }
  function close() {
    release.back()
    fill.back()
    setAsking(null)
  }
  function askRelease() {
    startAgain()
    release.back()
    if (tooMany) return // The text is above the button
    // With nothing to release there is nothing to confirm: the server answers with 6.7
    if (releasing.length === 0) release.submit(input)
    else setAsking('RELEASE')
  }
  function askZero(offering: ReleaseOffering) {
    startAgain()
    fill.back()
    const missing = Object.fromEntries(
      offering.notReady.filter((s) => zero.has(s.enrollmentId)).map((s) => [s.enrollmentId, s.missing.map((p) => p.key)])
    )
    setAsking({ offeringId: offering.id, missing })
  }

  const nothing = offerings.length === 0 && selected.length === 0 && !done && !release.error
  const zeroAsked = asking && asking !== 'RELEASE' ? asking : null

  return (
    <div className="flex flex-col gap-4">
      {/* After a release nothing may be left, and nobody searched for something */}
      {offerings.length === 0 && !done && empty}
      <ul className="flex flex-col gap-3">
        {offerings.map((o) => {
          const withMissing = o.notReady.filter((s) => s.missing.length > 0)
          /** For screen readers: the same subject can be there for several classes and years */
          const name = [o.subject, messages.academics.semester[o.semester], o.year, ...o.classes].join(messages.ui.listSeparator)
          /** One student can be in the lists of two subjects, so each of their boxes also says the subject */
          const subjectId = `subject-${o.id}`
          const picked = withMissing.filter((s) => zero.has(s.enrollmentId)).length
          return (
            <li key={o.id} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
              <label className={`${CHECK} items-start`}>
                <input
                  type="checkbox"
                  className={`${BOX} mt-1`}
                  checked={!!chosen[o.id]}
                  disabled={!chosen[o.id] && (o.ready.length === 0 || isFull)}
                  onChange={() => choose(o)}
                />
                <span className="min-w-0 break-words">
                  <span id={subjectId} className="block text-lg font-bold">{o.subject}</span>
                  <span className="block text-sm text-muted">
                    {messages.academics.semester[o.semester]} · <bdi dir="ltr">{o.year}</bdi>
                  </span>
                  {o.classes.length > 0 && <span className="block text-sm text-muted">{o.classes.join(messages.ui.listSeparator)}</span>}
                </span>
              </label>
              {isFull && !chosen[o.id] && o.ready.length > 0 && (
                <p className="text-sm text-muted">{fillText(texts.maxOfferings, { count: MAX_OFFERINGS })}</p>
              )}
              <p className={o.isFull ? '' : 'text-danger'}>
                <TotalText total={o.total} isFull={o.isFull} />
              </p>
              <p className="font-bold">
                {fillText(texts.counts, { ready: o.ready.length, notReady: o.notReady.length, released: o.released })}
              </p>
              {o.ready.length > 0 && (
                <details className="border-t border-line">
                  <summary className="min-h-11 cursor-pointer content-center font-bold text-primary" aria-label={`${texts.readyStudents}: ${name}`}>{texts.readyStudents}</summary>
                  <ul aria-label={`${texts.readyStudents}: ${name}`} className="grid gap-x-4 sm:grid-cols-2">
                    {o.ready.map((s) => (
                      <li key={s.enrollmentId}>
                        <label className={CHECK}>
                          <input
                            type="checkbox"
                            className={BOX}
                            aria-describedby={subjectId}
                            checked={!takenOut.has(s.enrollmentId)}
                            onChange={() => setTakenOut((now) => flipped(now, s.enrollmentId))}
                          />
                          <span className="min-w-0 break-words">
                            <span className="block">{s.name}</span>
                            <span className="block text-sm text-muted">{s.className}</span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {o.notReady.length > 0 && (
                <details className="border-t border-line">
                  <summary className="min-h-11 cursor-pointer content-center font-bold text-primary" aria-label={`${texts.notReadyStudents}: ${name}`}>{texts.notReadyStudents}</summary>
                  <div className="flex flex-col gap-2">
                    <ul aria-label={`${texts.notReadyStudents}: ${name}`} className="divide-y divide-line">
                      {o.notReady.map((s) => {
                        const about = (
                          <span className="min-w-0 break-words">
                            <span className="block font-bold">{s.name}</span>
                            <span className="block text-sm text-muted">{s.className}</span>
                            {s.missing.length > 0 && (
                              <span className="block text-sm">
                                {fillText(texts.notReady, { parts: s.missing.map((p) => p.name).join(messages.ui.listSeparator) })}
                              </span>
                            )}
                          </span>
                        )
                        return (
                          <li key={s.enrollmentId} className="py-1">
                            {s.missing.length === 0 ? (
                              <p className="ps-8">{about}</p>
                            ) : (
                              <label className={CHECK}>
                                <input
                                  type="checkbox"
                                  className={BOX}
                                  aria-describedby={subjectId}
                                  checked={zero.has(s.enrollmentId)}
                                  onChange={() => setZero((now) => flipped(now, s.enrollmentId))}
                                />
                                {about}
                              </label>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                    {withMissing.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="secondary"
                          aria-label={`${texts.chooseAll}: ${name}`}
                          onClick={() => setZero((now) => new Set([...now, ...withMissing.map((s) => s.enrollmentId)]))}
                        >
                          {texts.chooseAll}
                        </Button>
                        <Button variant="secondary" disabled={picked === 0} aria-label={`${texts.fillZero}: ${name}`} onClick={() => askZero(o)}>
                          {texts.fillZero}
                        </Button>
                      </div>
                    )}
                  </div>
                </details>
              )}
            </li>
          )
        })}
      </ul>
      {/* Without offerings there is nothing to release. After a release its message stays */}
      <div className="flex flex-col items-start gap-2 border-t border-line pt-3" hidden={nothing}>
        <p role="status" className="font-bold">
          {fillText(texts.chosenOfferings, { count: selected.length })}
          {isFull && <span className="block">{fillText(texts.maxOfferings, { count: MAX_OFFERINGS })}</span>}
          {tooMany && <span className="block text-danger">{fillText(texts.maxStudents, { count: MAX_STUDENTS })}</span>}
        </p>
        <Button pending={release.pending} onClick={askRelease}>
          {texts.release}
        </Button>
        {asking !== 'RELEASE' && <ErrorMessage>{release.error?.text}</ErrorMessage>}
        <p ref={message} tabIndex={-1} role="status" className="font-bold text-primary">
          {done}
        </p>
        <YearSummary of={year} />
      </div>
      <ConfirmDialog
        open={asking === 'RELEASE' && release.groups.length === 0}
        title={texts.release}
        description={
          <ul className="flex flex-col gap-2">
            {releasing.map(({ offering, ready }) => (
              <li key={offering.id}>
                {fillText(texts.confirmRelease, { count: ready.length, subject: offering.subject })}
                {offering.classes.length > 0 && (
                  <span className="block text-sm text-muted">{offering.classes.join(messages.ui.listSeparator)}</span>
                )}
              </li>
            ))}
          </ul>
        }
        confirmLabel={texts.release}
        pending={release.pending}
        error={release.error?.text}
        onConfirm={() => release.submit(input)}
        onClose={close}
      />
      <ConfirmDialog
        open={zeroAsked !== null && fill.groups.length === 0}
        title={texts.fillZero}
        description={fillText(texts.confirmZero, { count: Object.keys(zeroAsked?.missing ?? {}).length })}
        confirmLabel={texts.fillZero}
        pending={fill.pending}
        error={fill.error?.text}
        onConfirm={() => zeroAsked && fill.submit(zeroAsked)}
        onClose={close}
      />
      <WarningDialog groups={release.groups} pending={release.pending} onConfirm={release.confirm} onBack={release.back} />
      <WarningDialog groups={fill.groups} pending={fill.pending} onConfirm={fill.confirm} onBack={fill.back} />
    </div>
  )
}
