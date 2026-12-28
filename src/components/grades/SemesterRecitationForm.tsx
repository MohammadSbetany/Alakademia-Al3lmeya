'use client'

import { useState, type ReactNode } from 'react'
import { dayText } from '@/components/academics/DateRange'
import { post } from '@/components/bulk-save/post'
import { SaveBar } from '@/components/bulk-save/SaveBar'
import { useBulkSave } from '@/components/bulk-save/use-bulk-save'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Input } from '@/components/ui/Input'
import { useSafeRefresh } from '@/components/ui/use-safe-refresh'
import type { Semester } from '@/generated/prisma/enums'
import type { RecitationStudent } from '@/lib/db/queries/grade-pages'
import type { RecitationsSaved } from '@/lib/grades/recitations'
import { fillText, getMessage, messages } from '@/lib/i18n'

type Result = 'PASSED' | 'NOT_PASSED'
/** '': nothing chosen */
type Choice = Result | ''
type Extra = { count: number }
/** Chosen, and not saved. It stays on the page until the page is left */
type Lost = { name: string; result: Result; exists: boolean }

const texts = messages.semesterRecitation
const CHOICES = ['PASSED', 'NOT_PASSED'] as const
const CHOSEN = {
  PASSED: 'border-primary bg-primary text-on-primary',
  NOT_PASSED: 'border-danger bg-danger text-on-primary',
}

type Props = {
  classId: string
  semester: Semester
  today: string
  /** Null: not set yet, so nothing can be recorded (11.5) */
  hizb: number[] | null
  /** Who sets it, and where */
  hizbHint?: string
  /** By name. All of one main class */
  students: RecitationStudent[]
  /** Admin: what stands below a student, by ID */
  below?: Record<string, ReactNode>
}

export const hizbText = (numbers: number[]) => numbers.join(messages.ui.listSeparator)
const resultText = (hizb: number[], result: Result) =>
  fillText(texts.result, { numbers: hizbText(hizb), result: texts[result] })

/** The semester recitation of several students of one class, with one date and one button (11.7, 11.8) */
export function SemesterRecitationForm({ classId, semester, today, hizb, hizbHint, students, below }: Props) {
  const [refresh] = useSafeRefresh()
  const [recitedOn, setRecitedOn] = useState(today)
  const [dateMissing, setDateMissing] = useState(false)
  /** Saved here, until the refreshed page has it */
  const [justSaved, setJustSaved] = useState<Record<string, Result>>({})
  const [lost, setLost] = useState<Record<string, Lost>>({})
  const [firstHizb] = useState(String(hizb))
  const [names] = useState(() => new Map<string, string>())
  for (const { id, name } of students) names.set(id, name)
  const open = new Set(students.filter((s) => !s.recorded && !justSaved[s.id]).map((s) => s.id))

  const form = useBulkSave<Choice, Extra>(
    Object.fromEntries(students.map((s) => [s.id, '' as Choice])),
    async ({ choices }) => {
      const picked = choices.flatMap(({ id, value }) => (value ? [{ studentId: id, result: value }] : []))
      const results = picked.filter((r) => open.has(r.studentId))
      const keep = (list: typeof picked, exists: boolean) =>
        setLost((old) => ({
          ...old,
          ...Object.fromEntries(list.map((r) => [r.studentId, { name: names.get(r.studentId)!, result: r.result, exists }])),
        }))
      const done = (count: number) => ({ success: true as const, data: { saved: true as const, values: {}, count } })
      if (results.length === 0) {
        keep(picked, false)
        refresh()
        return done(0)
      }
      const outcome = await post<RecitationsSaved>(`/api/classes/${classId}/semester-recitations`, {
        semester, recitedOn, hizb, results,
      })
      if (!outcome) return null
      if (!outcome.success) {
        // A student was transferred, or the required hizb changed: the page shows what is true now
        if ('error' in outcome && outcome.error === 'academics.staleData') refresh()
        return outcome
      }
      const saved = new Set(outcome.data.saved)
      setJustSaved((old) => ({
        ...old,
        ...Object.fromEntries(results.filter((r) => saved.has(r.studentId)).map((r) => [r.studentId, r.result])),
      }))
      keep(results.filter((r) => !saved.has(r.studentId)), true)
      keep(picked.filter((r) => !open.has(r.studentId)), false)
      refresh()
      return done(saved.size)
    }
  )

  // The page has it now. So a result that admin cancels later does not stay here
  const arrived = students.filter((s) => s.recorded && justSaved[s.id])
  if (arrived.length > 0) {
    setJustSaved((old) => Object.fromEntries(Object.entries(old).filter(([id]) => !arrived.some((s) => s.id === id))))
  }

  const chosen = [...open].filter((id) => form.valueOf(id) !== '').length
  // Chosen for a student who is not on the list any more, and not sent yet
  const gone = [...names].filter(([id]) => !students.some((s) => s.id === id) && !lost[id] && form.valueOf(id) !== '')
  const notSaved = [
    ...Object.values(lost),
    ...gone.map(([id, name]) => ({ name, result: form.valueOf(id) as Result, exists: false })),
  ]
  const { notice } = form

  function save() {
    if (!recitedOn) return setDateMissing(true)
    return form.save()
  }

  return (
    <div className="flex flex-col gap-3">
      {hizb ? (
        <p className="rounded-lg bg-tint px-3 py-2">
          {texts.required}: <bdi dir="rtl" className="font-bold">{hizbText(hizb)}</bdi>
        </p>
      ) : (
        <div className="rounded-lg bg-tint px-3 py-2">
          <p className="font-bold">{texts.hizbMissing}</p>
          {hizbHint && <p>{hizbHint}</p>}
        </div>
      )}
      {hizb && firstHizb !== 'null' && firstHizb !== String(hizb) && (
        <p role="alert" className="font-bold text-danger">{texts.hizbChanged}</p>
      )}
      {hizb && open.size > 0 && (
        <Input
          type="date"
          className="sm:max-w-60"
          label={messages.academics.pages.recitationDate}
          max={today}
          value={recitedOn}
          onChange={(event) => {
            setRecitedOn(event.target.value)
            setDateMissing(false)
          }}
          error={dateMissing ? messages.ui.fieldRequired : undefined}
        />
      )}
      {students.length === 0 && <EmptyNote text={messages.academics.note.noStudentsInClass} />}
      <ul className="divide-y divide-line rounded-xl border border-line bg-surface empty:hidden list-columns">
        {students.map((student) => {
          const { id, name, recorded } = student
          const value = form.valueOf(id)
          return (
            <li key={id} className="flex flex-col gap-2 px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="min-w-32 flex-1 break-words font-bold leading-snug">{name}</p>
                {recorded ? (
                  <p className="text-sm">
                    {resultText(recorded.hizb, recorded.result)} · {dayText(recorded.recitedOn)}
                  </p>
                ) : justSaved[id] ? (
                  <p className="text-sm">{resultText(hizb ?? [], justSaved[id])}</p>
                ) : !hizb ? (
                  <p className="text-sm text-muted">{texts.none}</p>
                ) : (
                  <span className="flex flex-wrap gap-2">
                    {CHOICES.map((result) => (
                      <button
                        key={result}
                        type="button"
                        aria-pressed={value === result}
                        aria-label={`${texts[result]}: ${name}`}
                        onClick={() => form.choose({ [id]: value === result ? '' : result })}
                        className={`min-h-11 w-22 cursor-pointer select-none rounded-lg border px-1 font-bold ${
                          value === result ? CHOSEN[result] : 'border-field-border bg-surface text-ink hover:bg-tint'
                        }`}
                      >
                        {value === result && <span aria-hidden="true">✓ </span>}
                        {texts[result]}
                      </button>
                    ))}
                  </span>
                )}
              </div>
              {below?.[id]}
            </li>
          )
        })}
      </ul>
      {((hizb && open.size > 0) || notSaved.length > 0 || notice) && (
        <SaveBar label={texts.save} pending={form.pending} onSave={save} totals={fillText(texts.chosen, { count: chosen })}>
          {notice?.kind === 'error' && <p className="font-bold text-danger">{getMessage(notice.error)}</p>}
          {notice?.kind === 'saved' && notice.data.count > 0 && (
            <p className="font-bold text-primary">{texts.saved}</p>
          )}
          {notSaved.length > 0 && (
            <div className="text-danger">
              {notSaved.some((l) => l.exists) && <p className="font-bold">{texts.exists}</p>}
              <ul>
                {notSaved.map((l, index) => (
                  <li key={index} className="break-words">
                    {l.name}: {fillText(messages.grades.notSaved, { grade: texts[l.result] })}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </SaveBar>
      )}
    </div>
  )
}
