'use client'

import { useState } from 'react'
import { post } from '@/components/bulk-save/post'
import { SaveBar } from '@/components/bulk-save/SaveBar'
import { useBulkSave, type BulkResult } from '@/components/bulk-save/use-bulk-save'
import { Button } from '@/components/ui/Button'
import { getMessage, messages } from '@/lib/i18n'
import { fillText } from '@/lib/i18n/warnings'
import type { Status } from '@/lib/lectures/attendance'
import type { Slot } from '@/lib/lectures/time'

export type Row = { id: string; name: string; className: string; status: Status; listed: boolean }
const t = messages.lectures
const statusText = (s: Status) => t.status[s ?? 'NONE']

export function AttendanceForm({ lecture, rows }: { lecture: Slot & { id: string }; rows: Row[] }) {
  const [search, setSearch] = useState('')
  const [className, setClassName] = useState('')
  const form = useBulkSave<Status, { notInList: number }>(
    Object.fromEntries(rows.map((r) => [r.id, r.status])),
    (input) => post<BulkResult<Status, { notInList: number }>>(`/api/lectures/${lecture.id}/attendance`, {
      ...input, lecture: { day: lecture.day, start: lecture.start, end: lecture.end },
    })
  )
  const listed = rows.filter((r) => r.listed)
  const shown = listed.filter((r) => r.name.includes(search.trim()) && (!className || r.className === className))
  const count = (s: Status) => listed.filter((r) => form.valueOf(r.id) === s).length
  const names = new Map(rows.map((r) => [r.id, r.name]))
  const { notice } = form

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        <input type="search" aria-label={t.new.search} placeholder={t.new.search} value={search} onChange={(e) => setSearch(e.target.value)}
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-field-border bg-surface px-3" />
        <select aria-label={t.new.allClasses} value={className} onChange={(e) => setClassName(e.target.value)}
          className="min-h-11 rounded-lg border border-field-border bg-surface px-2">
          <option value="">{t.new.allClasses}</option>
          {[...new Set(listed.map((r) => r.className))].map((c) => <option key={c}>{c}</option>)}
        </select>
      </div>
      <Button variant="secondary" onClick={() => form.choose(Object.fromEntries(
        shown.filter((r) => form.valueOf(r.id) === null).map((r) => [r.id, 'PRESENT'])))}>
        {t.action.restPresent}
      </Button>
      <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
        {shown.map((r) => {
          const value = form.valueOf(r.id)
          return (
            <li key={r.id} className="flex items-center gap-2 px-3 py-1.5">
              <div className="min-w-0 flex-1">
                <p className="font-bold leading-snug">{r.name}</p>
                <p className="text-sm leading-snug text-muted">{r.className} · {statusText(value)}</p>
              </div>
              {(['PRESENT', 'ABSENT'] as const).map((s) => (
                <button key={s} type="button" aria-pressed={value === s} aria-label={`${t.status[s]}: ${r.name}`}
                  onClick={() => form.choose({ [r.id]: value === s ? null : s })}
                  className={`min-h-11 w-18 rounded-lg border px-2 font-bold ${value !== s ? 'border-field-border bg-surface'
                    : s === 'PRESENT' ? 'border-primary bg-primary text-on-primary' : 'border-danger bg-danger text-on-primary'}`}>
                  {value === s && <span aria-hidden="true">✓ </span>}{t.status[s]}
                </button>
              ))}
            </li>
          )
        })}
      </ul>
      <SaveBar label={t.action.save} pending={form.pending} onSave={form.save}
        totals={fillText(t.totals, { present: count('PRESENT'), absent: count('ABSENT'), notRecorded: count(null) })}>
        {notice?.kind === 'error' && <p className="font-bold text-danger">{getMessage(notice.error)}</p>}
        {notice?.kind === 'saved' && (
          <div className="font-bold text-primary">
            <p>{t.saved}</p>
            {count(null) > 0 && <p>{fillText(t.stillMissing, { count: count(null) })}</p>}
            {notice.data.notInList > 0 && <p>{fillText(t.notInList, { count: notice.data.notInList })}</p>}
          </div>
        )}
        {notice?.kind === 'conflict' && (
          <div className="text-danger">
            <p className="font-bold">{t.conflict}</p>
            <ul>{notice.conflicts.map((c) => <li key={c.id}>{names.get(c.id)}: {statusText(c.value)}</li>)}</ul>
          </div>
        )}
      </SaveBar>
    </div>
  )
}
