'use client'

import { useState, type FormEvent } from 'react'
import { cancelBookUpload, previewBookChange, publishBook } from '@/app/actions/books'
import { announceSaved } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { RadioGroup } from '@/components/ui/RadioGroup'
import { Select } from '@/components/ui/Select'
import { useFocusMistake } from '@/components/ui/use-focus-mistake'
import type { ShownEdition, ShownFile } from '@/lib/book-admin'
import type { ChangedClass, PlannedChange } from '@/lib/books'
import { MAX_TITLE_LENGTH } from '@/lib/books/form-rules'
import { fillText, leftToRight, messages } from '@/lib/i18n'
import { ChangedClasses } from './ChangedClasses'
import { FileFacts, viewPath } from './FileFacts'
import { useBookChange } from './use-book-change'

const texts = messages.books

export type PublishKind = 'first' | 'replace' | 'edition'

type Props = {
  subject: { id: string; name: string }
  version: string
  file: ShownFile
  /** Newest first */
  editions: ShownEdition[]
  years: { id: string; name: string }[]
  /** What admin chose before the upload. Unknown after the page was opened again */
  intent?: PublishKind
  onDone: (notice: string) => void
}

export const editionName = (edition: ShownEdition) =>
  edition.startYear ? fillText(texts.admin.fromYear, { year: leftToRight(edition.startYear) }) : texts.admin.firstEdition

/** One uploaded file that nobody else can see yet, with the dialog that publishes it */
export function PublishDialog({ subject, version, file, editions, years, intent, onDone }: Props) {
  const [chosen, setChosen] = useState<'replace' | 'edition' | ''>(intent === 'first' ? '' : (intent ?? ''))
  const kind: PublishKind | '' = editions.length === 0 ? 'first' : chosen
  const [editionId, setEditionId] = useState('')
  const replaced = editions.find(({ id }) => id === editionId) ?? editions[0]
  const [startYearId, setStartYearId] = useState('')
  const [title, setTitle] = useState('')
  const [missing, setMissing] = useState<'kind' | 'year' | null>(null)
  /** `classes` is null for the first book, which no class used before */
  const [dialog, setDialog] = useState<{ classes: ChangedClass[] | null } | null>(null)
  const [discarding, setDiscarding] = useState(false)

  const preview = useBookChange<{ subjectId: string; change: PlannedChange }, ChangedClass[]>(
    previewBookChange,
    (classes) => setDialog({ classes })
  )
  const publish = useBookChange<Parameters<typeof publishBook>[0] & object, { fileId: string }>(
    publishBook,
    () => {
      setDialog(null)
      onDone(texts.admin.published)
    },
    () => setDialog(null)
  )
  const discard = useBookChange<{ uploadId: string }, null>(
    cancelBookUpload,
    () => {
      setDiscarding(false)
      announceSaved()
    },
    () => setDiscarding(false)
  )
  const [tries, setTries] = useState(0)
  const form = useFocusMistake(tries, preview.error, publish.error)
  const error = preview.error ?? publish.error ?? discard.error
  const yearError = missing === 'year' ? texts.admin.yearRequired : error?.field === 'startYearId' ? error.text : undefined

  function submit(event: FormEvent) {
    event.preventDefault()
    const problem = !kind ? 'kind' : kind === 'edition' && !startYearId ? 'year' : null
    setMissing(problem)
    setTries(tries + 1)
    if (problem) return
    publish.back()
    if (kind === 'first') return setDialog({ classes: null })
    preview.submit({
      subjectId: subject.id,
      change: kind === 'replace' ? { kind, editionId: replaced.id } : { kind: 'edition', startYearId },
    })
  }

  function confirm() {
    const target =
      kind === 'replace'
        ? { kind, editionId: replaced.id }
        : kind === 'edition'
          ? { kind, startYearId, title }
          : { kind: 'first' as const, title }
    publish.submit({ subjectId: subject.id, version, uploadId: file.id, target })
  }

  return (
    <section aria-label={texts.admin.waiting} className="flex flex-col gap-3 rounded-xl border border-primary bg-surface p-4">
      <h2 className="text-lg font-bold">{texts.admin.waiting}</h2>
      <p className="text-sm text-muted">{texts.admin.waitingNote}</p>
      <dl className="flex gap-2">
        <dt className="shrink-0 text-muted">{texts.admin.subject}:</dt>
        <dd className="min-w-0 break-words">{subject.name}</dd>
      </dl>
      <FileFacts file={file} />
      <div>
        <ButtonLink href={viewPath(file.id)} variant="secondary" label={`${texts.admin.view}: ${file.name}`}>
          {texts.admin.view}
        </ButtonLink>
      </div>
      <form ref={form} onSubmit={submit} className="flex flex-col gap-3">
        {editions.length > 0 && (
          <RadioGroup legend={texts.admin.whatToDo} error={missing === 'kind' ? messages.ui.fieldRequired : undefined}>
            {(['replace', 'edition'] as const).map((key) => (
              <label key={key} className="flex min-h-11 items-start gap-3 py-1">
                <input
                  type="radio"
                  name={`kind-${file.id}`}
                  checked={chosen === key}
                  onChange={() => {
                    setChosen(key)
                    setMissing(null)
                    preview.back()
                    publish.back()
                  }}
                  className="mt-1.5 size-5 shrink-0 accent-primary"
                />
                <span className="flex flex-col">
                  <span className="font-bold">{key === 'replace' ? texts.replace : texts.addEdition}</span>
                  <span className="text-sm text-muted">{key === 'replace' ? texts.replaceHelp : texts.addEditionHelp}</span>
                </span>
              </label>
            ))}
          </RadioGroup>
        )}
        {kind === 'replace' && editions.length > 1 && (
          <Select
            label={texts.admin.whichEdition}
            options={editions.map((edition) => ({ value: edition.id, label: editionName(edition) }))}
            value={replaced.id}
            onChange={(event) => setEditionId(event.target.value)}
          />
        )}
        {kind === 'edition' && (
          <Select
            label={texts.admin.startYear}
            required
            options={[{ value: '', label: texts.admin.chooseYear }, ...years.map((y) => ({ value: y.id, label: y.name }))]}
            value={startYearId}
            onChange={(event) => {
              setStartYearId(event.target.value)
              setMissing(null)
              preview.back()
              publish.back()
            }}
            error={yearError}
          />
        )}
        {(kind === 'first' || kind === 'edition') && (
          <Input
            label={texts.bookTitle}
            hint={fillText(texts.admin.titleHint, { subject: subject.name })}
            maxLength={MAX_TITLE_LENGTH}
            autoComplete="off"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        )}
        <ErrorMessage>{error && error.field !== 'startYearId' ? error.text : undefined}</ErrorMessage>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" pending={preview.pending}>
            {texts.publish}
          </Button>
          <Button variant="secondary" onClick={() => setDiscarding(true)}>
            {texts.admin.discard}
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={dialog !== null}
        title={texts.publish}
        confirmLabel={texts.publish}
        pending={publish.pending}
        onConfirm={confirm}
        onClose={() => setDialog(null)}
        description={
          <div className="flex flex-col gap-3">
            <p className="wrap-break-word">
              {subject.name}: <bdi>{file.name}</bdi>
            </p>
            <p>{texts.admin.publishNote}</p>
            <ChangedClasses classes={dialog?.classes ?? null} />
          </div>
        }
      />
      <ConfirmDialog
        open={discarding}
        danger
        title={texts.admin.discard}
        confirmLabel={texts.admin.discard}
        description={<p>{texts.admin.discardText}</p>}
        pending={discard.pending}
        onConfirm={() => discard.submit({ uploadId: file.id })}
        onClose={() => setDiscarding(false)}
      />
    </section>
  )
}
