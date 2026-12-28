'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { post } from '@/components/bulk-save/post'
import { SaveBar } from '@/components/bulk-save/SaveBar'
import { useBulkSave, type BulkResult } from '@/components/bulk-save/use-bulk-save'
import { FoundNews } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { compareArabic, isFound } from '@/lib/arabic'
import { fillText, getMessage, messages } from '@/lib/i18n'
import type { Slot, Status } from '@/lib/lectures'
import { statusText, type ListRow } from './AttendanceList'

/** `other`: only for admin, a student who was not registered on the day of the lecture (5.10) */
export type FormRow = ListRow & { other?: boolean }

type Extra = { notInList: number }
type Props = {
  lecture: Slot & { id: string }
  /** Sorted by name */
  rows: FormRow[]
}

const texts = messages.lectures
const CHOICES = ['PRESENT', 'LATE', 'ABSENT'] as const
const CHOSEN = {
  PRESENT: 'border-primary bg-primary text-on-primary',
  LATE: 'border-late bg-late text-on-primary',
  ABSENT: 'border-danger bg-danger text-on-primary',
}

export function AttendanceForm({ lecture, rows }: Props) {
  const router = useRouter()
  const [search, setSearch] = useState('')
  const [className, setClassName] = useState('')
  const form = useBulkSave<Status, Extra>(
    Object.fromEntries(rows.map((row) => [row.id, row.status])),
    async ({ choices, confirmed }) => {
      const outcome = await post<BulkResult<Status, Extra>>(`/api/lectures/${lecture.id}/attendance`, {
        lecture: { day: lecture.day, start: lecture.start, end: lecture.end },
        choices,
        confirmed,
      })
      // The page above shows the state of the lecture, and for admin the history
      if (outcome?.success && outcome.data.saved) router.refresh()
      return outcome
    }
  )

  // A student of the second list moves up when saved, and down again when cleared
  const isListed = (row: FormRow) => !row.other || form.savedOf(row.id) !== null
  const matches = (row: FormRow) => isFound(row.name, search) && (!className || row.className === className)
  const listed = rows.filter(isListed)
  const others = rows.filter((row) => !isListed(row))
  const shown = listed.filter(matches)
  const counted = [...listed, ...others.filter((row) => form.valueOf(row.id) !== null)]
  const count = (status: Status) => counted.filter((row) => form.valueOf(row.id) === status).length
  const names = new Map(rows.map((row) => [row.id, row.name]))
  const classes = [...new Set(rows.map((row) => row.className))].sort(compareArabic)
  const { notice } = form

  // Plain elements and no <form>, so searching never asks before leaving
  const list = (items: FormRow[]) => (
    <ul className="divide-y divide-line rounded-xl border border-line bg-surface list-columns">
      {items.map((row) => {
        const value = form.valueOf(row.id)
        return (
          <li key={row.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
            {/* The buttons go below the name where both do not fit, as on a phone. Then they fill the line */}
            <div className="min-w-0 grow-999 basis-40">
              <p className="font-bold leading-snug">{row.name}</p>
              <p className="text-sm leading-snug text-muted">
                {row.className} · {statusText(value)}
              </p>
            </div>
            <div className="flex grow gap-2">
              {CHOICES.map((status) => (
                <button
                  key={status}
                  type="button"
                  aria-pressed={value === status}
                  aria-label={`${texts.status[status]}: ${row.name}`}
                  onClick={() => form.choose({ [row.id]: value === status ? null : status })}
                  className={`min-h-11 min-w-18 flex-1 cursor-pointer select-none rounded-lg border px-1 font-bold ${
                    value === status ? CHOSEN[status] : 'border-field-border bg-surface text-ink hover:bg-tint'
                  }`}
                >
                  {value === status && <span aria-hidden="true">✓ </span>}
                  {texts.status[status]}
                </button>
              ))}
            </div>
          </li>
        )
      })}
    </ul>
  )

  return (
    // Without a box of its own, so the bar can stick anywhere in <main>. A box that begins low on the screen, below a long
    // name, would hold the bar behind the links of a phone
    <div className="contents">
      <div className="grid max-w-2xl grid-cols-2 gap-2">
        <Input label={texts.new.search} type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select
          label={texts.new.classLabel}
          value={className}
          onChange={(e) => setClassName(e.target.value)}
          options={[{ value: '', label: texts.new.allClasses }, ...classes.map((name) => ({ value: name, label: name }))]}
        />
      </div>
      <FoundNews view={`${search.trim()}|${className}`} count={shown.length + others.filter(matches).length} />
      {listed.length === 0 ? (
        <p className="text-muted">{texts.noStudents}</p>
      ) : (
        <>
          <Button
            variant="secondary"
            className="sm:self-start"
            onClick={() =>
              form.choose(
                Object.fromEntries(shown.filter((row) => form.valueOf(row.id) === null).map((row) => [row.id, 'PRESENT']))
              )
            }
          >
            {texts.action.restPresent}
          </Button>
          {list(shown)}
        </>
      )}
      {others.some(matches) && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-bold">{texts.others}</h2>
          {list(others.filter(matches))}
        </section>
      )}
      {(listed.length > 0 || others.length > 0) && (
        <SaveBar
          label={texts.action.save}
          pending={form.pending}
          onSave={form.save}
          totals={fillText(texts.totals, {
            present: count('PRESENT'), late: count('LATE'), absent: count('ABSENT'), notRecorded: count(null),
          })}
        >
          {notice?.kind === 'error' && <p className="font-bold text-danger">{getMessage(notice.error)}</p>}
          {notice?.kind === 'saved' && (
            <div className="font-bold text-primary">
              <p>{texts.saved}</p>
              {count(null) > 0 && <p>{fillText(texts.stillMissing, { count: count(null) })}</p>}
              {notice.data.notInList > 0 && <p>{fillText(texts.notInList, { count: notice.data.notInList })}</p>}
            </div>
          )}
          {notice?.kind === 'conflict' && (
            <div className="text-danger">
              <p className="font-bold">{texts.conflict}</p>
              <ul>
                {notice.conflicts.map((conflict) => (
                  <li key={conflict.id}>
                    {names.get(conflict.id)}: {statusText(conflict.value)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </SaveBar>
      )}
      <WarningDialog
        groups={form.groups}
        pending={form.pending}
        onConfirm={form.confirm}
        onBack={form.back}
        onDrop={form.drop}
      />
    </div>
  )
}
