'use client'

import { useState, type FormEvent } from 'react'
import { createSubjectAction, updateSubjectAction } from '@/app/actions/subjects'
import { announceSaved } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { useFocusBack } from '@/components/ui/use-focus-back'
import { useFocusMistake } from '@/components/ui/use-focus-mistake'
import type { SubjectRow } from '@/lib/academics'
import { messages } from '@/lib/i18n'
import { DeleteEmpty } from './DeleteEmpty'
import { useChange } from './use-change'

const texts = messages.academics

type Listed = SubjectRow & { empty: boolean }

export function SubjectList({ subjects }: { subjects: Listed[] }) {
  return (
    <div className="flex flex-col gap-5">
      <NewSubject />
      {subjects.length === 0 && <EmptyNote text={texts.new.noSubjects} hint={messages.emptyHint.subject} />}
      <ul className="grid gap-3 sm:grid-cols-2">
        {subjects.map((subject) => (
          <Subject key={subject.id} subject={subject} />
        ))}
      </ul>
    </div>
  )
}

function NewSubject() {
  const [name, setName] = useState('')
  const change = useChange<{ name: string }, unknown>(
    ({ name }) => createSubjectAction({ name }),
    () => {
      setName('')
      announceSaved()
    }
  )
  const form = useFocusMistake(change.error)

  function submit(event: FormEvent) {
    event.preventDefault()
    change.submit({ name })
  }

  return (
    <form ref={form} onSubmit={submit} noValidate className="flex max-w-xl flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <Input
        label={texts.pages.subjectName}
        required
        maxLength={100}
        autoComplete="off"
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={change.error?.text}
      />
      <Button type="submit" pending={change.pending} className="sm:self-start">
        {texts.new.addSubject}
      </Button>
    </form>
  )
}

function Subject({ subject }: { subject: Listed }) {
  /** The name in the field, or null when the name is not being changed */
  const [draft, setDraft] = useState<string | null>(null)
  /** What the page showed when the field was opened. The page can get a newer name meanwhile, and the field not */
  const [shown, setShown] = useState({ name: subject.name, stopped: subject.stopped })
  const { ref, back } = useFocusBack(draft !== null)
  const close = () => {
    back()
    setDraft(null)
  }
  const rename = useChange<{ name: string }, unknown>(
    ({ name }) => updateSubjectAction({ id: subject.id, name, shown }),
    () => {
      close()
      announceSaved()
    }
  )
  const form = useFocusMistake(rename.error)
  const stop = useChange<{ stopped: boolean }, unknown>(
    ({ stopped }) =>
      updateSubjectAction({ id: subject.id, stopped, shown: { name: subject.name, stopped: subject.stopped } }),
    announceSaved
  )
  const action = subject.stopped ? texts.action.resumeSubject : texts.action.stopSubject

  function submit(event: FormEvent) {
    event.preventDefault()
    if (draft !== null) rename.submit({ name: draft })
  }

  return (
    <li className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 text-lg font-bold">{subject.name}</h2>
        {subject.stopped && <StatusBadge tone="neutral">{texts.pages.stopped}</StatusBadge>}
      </div>
      {draft === null ? (
        <div className="flex flex-wrap gap-3">
          <Button
            ref={ref}
            variant="secondary"
            aria-label={`${texts.pages.rename}: ${subject.name}`}
            onClick={() => {
              rename.back()
              setShown({ name: subject.name, stopped: subject.stopped })
              setDraft(subject.name)
            }}
          >
            {texts.pages.rename}
          </Button>
          <Button
            variant="secondary"
            aria-label={`${action}: ${subject.name}`}
            pending={stop.pending}
            onClick={() => stop.submit({ stopped: !subject.stopped })}
          >
            {action}
          </Button>
          {subject.empty && (
            <DeleteEmpty
              kind="subject" id={subject.id} name={subject.name} shown={{ name: subject.name, stopped: subject.stopped }}
            />
          )}
        </div>
      ) : (
        <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-3">
          <Input
            label={texts.pages.subjectName}
            required
            autoFocus
            maxLength={100}
            autoComplete="off"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            error={rename.error?.text}
          />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" pending={rename.pending}>
              {messages.ui.save}
            </Button>
            <Button variant="secondary" onClick={close}>
              {messages.ui.cancel}
            </Button>
          </div>
        </form>
      )}
      <ErrorMessage>{stop.error?.text}</ErrorMessage>
    </li>
  )
}
