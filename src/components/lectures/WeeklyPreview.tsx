'use client'

import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { createLecturesAction } from '@/app/actions/lectures'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { fillText, formatWeekday, getMessage, messages, type MessageKey } from '@/lib/i18n'
import type { Slot, WeeklyPreview as Preview, WeeklyTime } from '@/lib/lectures'
import { LectureWhen } from './LectureCard'

const texts = messages.lectures
// From Saturday. 2023-01-01 was a Sunday, which is 0
const WEEKDAYS = [6, 0, 1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: formatWeekday(`2023-01-0${n + 1}`) }))
const key = ({ day, start }: Slot) => `${day} ${start}`

type Props = {
  offeringId: string
  subjectId: string
  /** What the address says: the preview belongs to these */
  from: string
  to: string
  times: WeeklyTime[]
  preview: Preview | { error: MessageKey } | null
}

/** The period, the weekly times and the lectures that they give (3.1 to 3.5) */
export function WeeklyPreview({ offeringId, subjectId, from, to, times, preview }: Props) {
  const router = useRouter()
  const initial = { from, to, times: times.length > 0 ? times : [{ weekday: 6, start: '', end: '' }] }
  const [values, setValues] = useState(initial)
  // A changed form hides the preview, so nobody creates lectures of other times than the ones on the screen
  const changed = JSON.stringify(values) !== JSON.stringify(initial)

  function show(event: FormEvent) {
    event.preventDefault()
    const digits = (time: string) => time.replace(':', '')
    const query = new URLSearchParams([
      ['from', values.from],
      ['to', values.to],
      ...values.times.map((t) => ['t', `${t.weekday}-${digits(t.start)}-${digits(t.end)}`]),
    ])
    router.push(`/admin/offerings/${offeringId}/lectures/weekly?${query}`, { scroll: false })
  }

  const setTimes = (next: WeeklyTime[]) => setValues((now) => ({ ...now, times: next }))
  const set = (index: number, change: Partial<WeeklyTime>) =>
    setTimes(values.times.map((t, i) => (i === index ? { ...t, ...change } : t)))

  return (
    <div className="flex flex-col gap-5">
      <form onSubmit={show} noValidate className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          {(['from', 'to'] as const).map((name) => (
            <Input
              key={name}
              label={texts.new[name]}
              type="date"
              dir="ltr"
              required
              value={values[name]}
              onChange={(e) => setValues((now) => ({ ...now, [name]: e.target.value }))}
            />
          ))}
        </div>
        <fieldset className="flex flex-col gap-3">
          <legend className="text-lg font-bold">{texts.new.weeklyTimes}</legend>
          {values.times.map((t, index) => (
            <div key={index} className="grid grid-cols-2 gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-3">
              <div className="col-span-2 sm:col-span-1">
                <Select
                  label={texts.new.weekday}
                  options={WEEKDAYS}
                  value={t.weekday}
                  onChange={(e) => set(index, { weekday: Number(e.target.value) })}
                />
              </div>
              <Input label={texts.new.start} type="time" dir="ltr" required value={t.start}
                onChange={(e) => set(index, { start: e.target.value })} />
              <Input label={texts.new.end} type="time" dir="ltr" required value={t.end}
                onChange={(e) => set(index, { end: e.target.value })} />
              {values.times.length > 1 && (
                <div className="col-span-2 sm:col-span-3">
                  <Button
                    variant="secondary"
                    aria-label={`${texts.new.removeTime}: ${index + 1}`}
                    onClick={() => setTimes(values.times.filter((_, i) => i !== index))}
                  >
                    {texts.new.removeTime}
                  </Button>
                </div>
              )}
            </div>
          ))}
          <div>
            <Button variant="secondary" onClick={() => setTimes([...values.times, { weekday: 6, start: '', end: '' }])}>
              {texts.new.addTime}
            </Button>
          </div>
        </fieldset>
        <Button type="submit" variant={preview && !changed ? 'secondary' : 'primary'} className="sm:self-start">{texts.new.preview}</Button>
      </form>

      {preview && !changed && ('error' in preview ? (
        <ErrorMessage>{getMessage(preview.error)}</ErrorMessage>
      ) : (
        <Lectures
          key={JSON.stringify(preview)}
          offeringId={offeringId}
          preview={preview}
          done={`/admin/lectures?${new URLSearchParams({ from, to, subject: subjectId })}`}
        />
      ))}
    </div>
  )
}

/** Every lecture that would be created, with a box to take it out, for example on a holiday */
function Lectures({ offeringId, preview, done }: { offeringId: string; preview: Preview; done: string }) {
  const router = useRouter()
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set())
  const [saved, setSaved] = useState(false)
  const ticked = preview.create.filter((slot) => !unticked.has(key(slot)))
  const change = useChange<{ lectures: Slot[] }, unknown>(
    ({ lectures, confirmed }) => createLecturesAction({ offeringId, lectures, confirmed }),
    () => {
      setSaved(true)
      router.push(done)
    }
  )

  function toggle(id: string) {
    setUnticked((now) => {
      const next = new Set(now)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  return (
    <div className="flex flex-col gap-3">
      <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
        {preview.create.map(({ codes, ...slot }) => (
          <li key={key(slot)}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2">
              <input
                type="checkbox"
                className="size-5 shrink-0 cursor-pointer accent-primary"
                checked={!unticked.has(key(slot))}
                onChange={() => toggle(key(slot))}
              />
              <span className="min-w-0">
                <LectureWhen {...slot} />
                {codes.map((code) => (
                  <span key={code} className="block text-sm font-bold text-danger">
                    {texts.new.warningName[code as keyof typeof texts.new.warningName]}
                  </span>
                ))}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {preview.exists.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {preview.exists.map((slot) => (
            <li key={key(slot)} className="px-3 py-2 text-muted">
              <LectureWhen {...slot} />
              <p className="font-bold">{texts.exists}</p>
            </li>
          ))}
        </ul>
      )}
      <p role="status" className="font-bold">{fillText(texts.new.selected, { count: ticked.length })}</p>
      <ErrorMessage>{change.error?.text}</ErrorMessage>
      <Button
        pending={change.pending || saved}
        className="sm:self-start"
        onClick={() => change.submit({ lectures: ticked.map(({ day, start, end }) => ({ day, start, end })) })}
      >
        {texts.new.create}
      </Button>
      <WarningDialog groups={change.groups} pending={change.pending} onConfirm={change.confirm} onBack={change.back} />
    </div>
  )
}
