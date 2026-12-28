'use client'

import { useState, type KeyboardEvent } from 'react'
import { post } from '@/components/bulk-save/post'
import { SaveBar } from '@/components/bulk-save/SaveBar'
import { useBulkSave, type BulkResult } from '@/components/bulk-save/use-bulk-save'
import { FoundNews } from '@/components/ui/Announcer'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { useSafeRefresh } from '@/components/ui/use-safe-refresh'
import { compareArabic, isFound } from '@/lib/arabic'
import type { ActivitiesRow } from '@/lib/db/queries/grade-pages'
import { readNumber } from '@/lib/grades'
import type { ActivitiesSaved } from '@/lib/grades/activities'
import { fillText, getMessage, messages } from '@/lib/i18n'
import { textOfValue, valueOfText } from './activities-values'

type Refused = Extract<ActivitiesSaved, { saved: true }>['released']
type Extra = { released: Refused }
/** Typed, and not saved. It stays on the page until the page is left */
type Lost = { name: string; text: string; released: boolean }

const texts = messages.grades
const search = messages.lectures.new
/** The most that one request may hold */
const PER_REQUEST = 500

const omit = <T,>(all: Record<string, T>, ids: string[]) =>
  Object.fromEntries(Object.entries(all).filter(([id]) => !ids.includes(id)))

type Props = { offeringId: string; percentage: string; rows: ActivitiesRow[] }

/** The activities grades of all students of one offering, for teachers and admin (4.6 to 4.12) */
export function ActivitiesForm({ offeringId, percentage, rows }: Props) {
  const [refresh] = useSafeRefresh()
  const [name, setName] = useState('')
  const [className, setClassName] = useState('')
  const [withoutOnly, setWithoutOnly] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [lost, setLost] = useState<Record<string, Lost>>({})
  const [checked, setChecked] = useState<Record<string, boolean>>({})
  const [max, setMax] = useState(percentage)
  const [first] = useState(percentage)
  const [names] = useState(() => new Map<string, string>())
  for (const row of rows) names.set(row.id, row.name)
  const byId = new Map(rows.map((row) => [row.id, row]))
  const editable = (id: string) => byId.get(id)?.released === false && !(id in lost && lost[id].released)
  // Another percentage gives every grade another scale, so the values of the server count again
  const keyFor = (id: string) => `${percentage}|${id}`

  const form = useBulkSave<string, Extra>(
    Object.fromEntries(rows.map((row) => [keyFor(row.id), row.value ?? ''])),
    async ({ choices }) => {
      const grades = choices.flatMap(({ id: key, value, seen }) => {
        const [scale, id] = key.split('|')
        if (scale !== percentage || !editable(id)) return []
        // The route takes 3. The first one is what the page showed, the others were sent without an answer
        const kept = seen.length > 3 ? [seen[0], ...seen.slice(-2)] : seen
        return [{ id, value: (drafts[id] ?? textOfValue(value, percentage)).trim(), seen: kept.map((v) => v || null) }]
      })
      const data = { saved: true as const, values: {} as Record<string, string>, released: [] as Refused }
      for (let start = 0; start < grades.length; start += PER_REQUEST) {
        const outcome = await post<ActivitiesSaved>(`/api/offerings/${offeringId}/activities`, {
          percentage,
          grades: grades.slice(start, start + PER_REQUEST),
        })
        if (!outcome) return null
        if (!outcome.success) {
          // A student left, or the percentage changed: the page shows what is true now
          if ('error' in outcome && outcome.error === 'academics.staleData') refresh()
          return outcome
        }
        if (!outcome.data.saved) {
          const conflicts = outcome.data.conflicts.map((c) => ({ id: keyFor(c.id), value: c.value ?? '' }))
          return { success: true, data: { saved: false, conflicts } satisfies BulkResult<string> }
        }
        for (const [id, value] of Object.entries(outcome.data.values)) data.values[keyFor(id)] = value ?? ''
        data.released.push(...outcome.data.released)
      }
      if (data.released.length > 0) {
        const refused = data.released.map((r) => [r.id, { name: r.name, text: drafts[r.id] ?? '', released: true }] as const)
        setLost((old) => ({ ...old, ...Object.fromEntries(refused) }))
        setDrafts((old) => omit(old, data.released.map((r) => r.id)))
        refresh()
      }
      return { success: true, data }
    }
  )

  // What was typed for a student who left, got a final grade, or before the percentage changed
  const gone = Object.keys(drafts).filter((id) => max !== percentage || !editable(id))
  if (gone.length > 0 || max !== percentage) {
    const dirty = gone.filter((id) => form.valueOf(`${max}|${id}`) !== form.savedOf(`${max}|${id}`))
    setLost((old) => ({
      ...old,
      ...Object.fromEntries(dirty.map((id) => [id, { name: names.get(id)!, text: drafts[id], released: !!byId.get(id)?.released }])),
    }))
    setDrafts((old) => omit(old, gone))
    setMax(percentage)
  }

  const savedOf = (row: ActivitiesRow) => (editable(row.id) ? form.savedOf(keyFor(row.id)) : (row.value ?? ''))
  const textOf = (row: ActivitiesRow) => drafts[row.id] ?? textOfValue(form.valueOf(keyFor(row.id)), percentage)
  const isWrong = (row: ActivitiesRow) =>
    editable(row.id) && drafts[row.id] !== undefined && readNumber(drafts[row.id], percentage) === undefined
  const wrong = rows.filter(isWrong)
  const without = rows.filter((row) => savedOf(row) === '').length
  // By what is saved, so a row does not leave the list while its grade is typed
  const shown = rows.filter(
    (row) => isFound(row.name, name) && (!className || row.className === className) && (!withoutOnly || savedOf(row) === '')
  )
  const classes = [...new Set(rows.map((row) => row.className))].sort(compareArabic)
  const { notice } = form
  const conflicts = new Map(notice?.kind === 'conflict' ? notice.conflicts.map((c) => [c.id, c.value]) : [])
  const savedNow = (value: string) =>
    fillText(texts.savedNow, { grade: value === '' ? texts.noGrade : textOfValue(value, percentage) })
  const inputId = (id: string) => `activities-${id}`

  function type(row: ActivitiesRow, text: string) {
    setDrafts((old) => ({ ...old, [row.id]: text }))
    setChecked((old) => ({ ...old, [row.id]: false }))
    form.choose({ [keyFor(row.id)]: valueOfText(text, form.savedOf(keyFor(row.id)), percentage) })
  }
  function save() {
    if (wrong.length === 0) return form.save()
    // Nothing is sent. Every wrong field is marked, also one that a filter hides
    setName('')
    setClassName('')
    setWithoutOnly(false)
    setChecked(Object.fromEntries(wrong.map((row) => [row.id, true])))
    setTimeout(() => document.getElementById(inputId(wrong[0].id))?.focus())
  }
  // The Enter key of a phone goes to the next student
  function next(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    const fields = [...document.querySelectorAll<HTMLInputElement>('[data-grade]')]
    fields[fields.indexOf(event.currentTarget) + 1]?.focus()
  }

  const lostList = Object.entries(lost)
  const notSaved = lostList.length > 0 && (
    <div className="text-danger">
      {lostList.some(([, l]) => l.released) && <p className="font-bold">{texts.alreadyReleased}</p>}
      <ul>
        {lostList.map(([id, l]) => (
          <li key={id} className="break-words">
            {l.name}: {fillText(texts.notSaved, { grade: l.text || texts.noGrade })}
          </li>
        ))}
      </ul>
    </div>
  )

  if (percentage === '0') {
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
        <p>{texts.noActivities}</p>
        {notSaved}
      </div>
    )
  }

  // Plain elements and no <form>, so searching never asks before leaving
  return (
    <div className="flex flex-col gap-3">
      <div className="grid max-w-2xl grid-cols-1 gap-2 min-[20rem]:grid-cols-2">
        <Input label={search.search} type="search" value={name} onChange={(e) => setName(e.target.value)} />
        <Select
          label={search.classLabel}
          value={className}
          onChange={(e) => setClassName(e.target.value)}
          options={[{ value: '', label: search.allClasses }, ...classes.map((c) => ({ value: c, label: c }))]}
        />
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <input type="checkbox" className="size-5 accent-primary" checked={withoutOnly} onChange={(e) => setWithoutOnly(e.target.checked)} />
        {texts.withoutGrade}
      </label>
      {first !== percentage && (
        <p role="alert" className="font-bold text-danger">{fillText(texts.maxChanged, { max: percentage })}</p>
      )}
      <FoundNews view={`${name.trim()}|${className}|${withoutOnly}`} count={shown.length} />
      {rows.length === 0 && <EmptyNote text={messages.academics.new.noStudentsInOffering} />}
      {rows.length > 0 && shown.length === 0 && <p className="text-muted">{messages.academics.new.nothingFound}</p>}
      {shown.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line bg-surface list-columns">
          {shown.map((row) => {
            const error = checked[row.id] && isWrong(row) ? fillText(texts.valueInvalid, { max: percentage }) : undefined
            const conflict = conflicts.get(keyFor(row.id))
            const errorId = `${inputId(row.id)}-error`
            return (
              <li key={row.id} className="flex flex-col gap-1 px-3 py-2">
                <div className="flex flex-wrap items-center gap-x-3">
                  <label htmlFor={editable(row.id) ? inputId(row.id) : undefined} className="min-w-32 flex-1 break-words">
                    <span className="block font-bold leading-snug">{row.name}</span>
                    <span className="block text-sm leading-snug text-muted">{row.className}</span>
                  </label>
                  {editable(row.id) ? (
                    <span className="flex shrink-0 items-center gap-2">
                      <input
                        id={inputId(row.id)}
                        data-grade
                        dir="ltr"
                        inputMode="decimal"
                        enterKeyHint="next"
                        autoComplete="off"
                        maxLength={10}
                        value={textOf(row)}
                        onChange={(e) => type(row, e.target.value)}
                        onBlur={() => setChecked((old) => ({ ...old, [row.id]: true }))}
                        onKeyDown={next}
                        aria-label={`${texts.activities}: ${row.name}`}
                        aria-invalid={error ? true : undefined}
                        aria-describedby={error ? errorId : undefined}
                        className={`min-h-11 w-20 rounded-lg border bg-surface px-2 text-center text-base ${
                          error ? 'border-2 border-danger' : 'border-field-border'
                        }`}
                      />
                      <span className="text-sm">{fillText(texts.outOf, { grade: '', max: percentage }).trim()}</span>
                    </span>
                  ) : (
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <span className="font-bold">
                        {row.text ? <bdi>{fillText(texts.outOf, { grade: row.text, max: percentage })}</bdi> : texts.noGrade}
                      </span>
                      <StatusBadge tone="neutral">{texts.released}</StatusBadge>
                    </span>
                  )}
                </div>
                {!editable(row.id) && <p className="text-sm text-muted">{texts.alreadyReleased}</p>}
                {conflict !== undefined && <p className="text-sm text-danger">{savedNow(conflict)}</p>}
                <ErrorMessage id={errorId}>{error}</ErrorMessage>
              </li>
            )
          })}
        </ul>
      )}
      {(rows.some((row) => editable(row.id)) || lostList.length > 0) && (
        <SaveBar label={texts.save} pending={form.pending} onSave={save} totals={fillText(texts.withoutGradeCount, { count: without })}>
          {wrong.some((row) => checked[row.id]) && (
            <p className="font-bold text-danger">{fillText(texts.valueInvalid, { max: percentage })}</p>
          )}
          {notice?.kind === 'error' && (
            <p className="font-bold text-danger">{fillText(getMessage(notice.error), { max: percentage })}</p>
          )}
          {notice?.kind === 'saved' && Object.keys(notice.data.values).length > 0 && (
            <p className="font-bold text-primary">{texts.saved}</p>
          )}
          {notice?.kind === 'conflict' && (
            <div className="text-danger">
              <p className="font-bold">{texts.conflict}</p>
              <ul>
                {notice.conflicts.map((c) => (
                  <li key={c.id} className="break-words">
                    {names.get(c.id.split('|')[1])}: {savedNow(c.value)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {notSaved}
        </SaveBar>
      )}
    </div>
  )
}
