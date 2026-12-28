'use client'

import { useState } from 'react'
import { closeLecturesAction, updateLecturesAction } from '@/app/actions/lectures'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { announceSaved } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Input } from '@/components/ui/Input'
import { fillText, formatDay, formatSlot, getMessage, messages } from '@/lib/i18n'
import type { AdminListItem } from '@/lib/lectures'
import { AdminLectureCard } from './AdminLectureCard'

const texts = messages.lectures
const confirm = texts.new.confirm

type Asked = 'TIMES' | 'CANCELLED' | 'MISTAKE'
type Times = { start: string; end: string }
const DIALOGS = {
  TIMES: { title: texts.new.changeTimes, text: '', label: texts.new.changeTimes },
  CANCELLED: { ...confirm.cancelSeveral, label: texts.action.cancel },
  MISTAKE: { ...confirm.mistakeSeveral, label: texts.action.mistake },
}

/**
 * The lectures of one page, with boxes to change several at once (4.9). The page gives it a new `key` for another page
 * or filter, so the choice is empty then.
 */
export function LectureSelection({ lectures }: { lectures: AdminListItem[] }) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [asked, setAsked] = useState<Asked | null>(null)
  const [times, setTimes] = useState<Times>({ start: '', end: '' })
  const selected = lectures.filter((lecture) => chosen.has(lecture.id))
  // As the page shows them, so a lecture that was changed in the meantime is not overwritten
  const shown = () => selected.map(({ id, day, start, end, status }) => ({ id, day, start, end, status }))

  const done = () => {
    setAsked(null)
    setChosen(new Set())
    announceSaved()
  }
  const moving = useChange<Times, null>((input) => updateLecturesAction({ lectures: shown(), ...input }), done)
  const closing = useChange<{ status: 'CANCELLED' | 'MISTAKE' }, null>(
    (input) => closeLecturesAction({ lectures: shown(), ...input }),
    done
  )
  const change = asked === 'TIMES' ? moving : closing
  // 4.10: nothing was saved, and each of these lectures shows why
  const refused = new Map(change.error?.refused?.map((record) => [record.id, record.error]))

  function ask(next: Asked) {
    moving.back()
    closing.back()
    setAsked(next)
  }

  function toggle(id: string) {
    setChosen((now) => {
      const next = new Set(now)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  const time = (name: keyof Times, label: string) => (
    <Input
      label={label}
      type="time"
      dir="ltr"
      required
      value={times[name]}
      onChange={(event) => setTimes((now) => ({ ...now, [name]: event.target.value }))}
      error={change.error?.field === name ? change.error.text : undefined}
    />
  )

  return (
    <div className="flex flex-col gap-3">
      <ul className="grid gap-3 sm:grid-cols-2">
        {lectures.map((lecture) => {
          const reason = chosen.has(lecture.id) ? refused.get(lecture.id) : undefined
          const name = [lecture.subject, formatDay(lecture.day), formatSlot(lecture)].join(messages.ui.listSeparator)
          return (
            <li key={lecture.id}>
              <AdminLectureCard
                lecture={lecture}
                level="h2"
                leading={
                  <label className="-ms-2 -mt-2 flex size-11 shrink-0 cursor-pointer items-center justify-center">
                    <input
                      type="checkbox"
                      className="size-5 cursor-pointer accent-primary"
                      aria-label={name}
                      checked={chosen.has(lecture.id)}
                      onChange={() => toggle(lecture.id)}
                    />
                  </label>
                }
              >
                {reason && (
                  <div className="flex flex-col items-start gap-2 pt-1">
                    <p role="alert" className="font-bold text-danger">{getMessage(reason)}</p>
                    <Button variant="secondary" aria-label={`${texts.new.takeOut}: ${name}`} onClick={() => toggle(lecture.id)}>
                      {texts.new.takeOut}
                    </Button>
                  </div>
                )}
              </AdminLectureCard>
            </li>
          )
        })}
      </ul>

      {selected.length > 0 && (
        <div data-save-bar className="sticky bottom-(--bottom-nav-height) z-10 -mx-4 flex flex-col gap-2 border-t border-line bg-surface px-4 py-2">
          <p role="status" className="font-bold">{fillText(texts.new.selected, { count: selected.length })}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => ask('TIMES')}>{texts.new.changeTimes}</Button>
            <Button variant="secondary" onClick={() => ask('CANCELLED')}>{texts.action.cancel}</Button>
            <Button variant="secondary" onClick={() => ask('MISTAKE')}>{texts.action.mistake}</Button>
          </div>
        </div>
      )}

      {asked && (
        <ConfirmDialog
          // Refused lectures are behind the dialog, and warnings have their own
          open={refused.size === 0 && change.groups.length === 0}
          title={DIALOGS[asked].title}
          description={DIALOGS[asked].text || fillText(texts.new.selected, { count: selected.length })}
          confirmLabel={DIALOGS[asked].label}
          danger={asked !== 'TIMES'}
          pending={change.pending}
          error={change.error && !change.error.field ? change.error.text : undefined}
          onConfirm={() => (asked === 'TIMES' ? moving.submit(times) : closing.submit({ status: asked }))}
          onClose={() => setAsked(null)}
        >
          {asked === 'TIMES' && (
            <div className="grid grid-cols-2 gap-2">
              {time('start', texts.new.start)}
              {time('end', texts.new.end)}
            </div>
          )}
        </ConfirmDialog>
      )}
      <WarningDialog
        groups={change.groups}
        pending={change.pending}
        onConfirm={change.confirm}
        onBack={() => {
          change.back()
          setAsked(null)
        }}
      />
    </div>
  )
}
