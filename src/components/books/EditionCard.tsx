'use client'

import { useState, type FormEvent } from 'react'
import { previewBookChange, restoreBookFile, setBookEditionHidden, updateBookEdition } from '@/app/actions/books'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { BUTTON, VARIANTS } from '@/components/ui/button-style'
import { useFocusBack } from '@/components/ui/use-focus-back'
import type { ShownEdition, ShownFile } from '@/lib/book-admin'
import type { ChangedClass, PlannedChange } from '@/lib/books'
import { MAX_TITLE_LENGTH } from '@/lib/books/form-rules'
import { fillText, messages } from '@/lib/i18n'
import { ChangedClasses } from './ChangedClasses'
import { FileFacts, viewPath } from './FileFacts'
import { editionName } from './PublishDialog'
import { useBookChange } from './use-book-change'

const texts = messages.books

type Props = {
  subject: { id: string; name: string }
  version: string
  edition: ShownEdition
  years: { id: string; name: string }[]
  onDone: (notice: string) => void
}

/** The question of one confirmation dialog */
type Asked =
  | { kind: 'save'; classes: ChangedClass[] | null }
  | { kind: 'visibility' }
  | { kind: 'restore'; file: ShownFile }

/** One edition with its files. Nothing can be deleted, and every change is asked about first (13.4) */
export function EditionCard({ subject, version, edition, years, onDone }: Props) {
  /** The fields while the title or the year is being changed */
  const [draft, setDraft] = useState<{ title: string; startYearId: string | null } | null>(null)
  const { ref: editButton, back } = useFocusBack(draft !== null)
  const [asked, setAsked] = useState<Asked | null>(null)
  const name = edition.title ?? fillText(texts.defaultTitle, { subject: subject.name })
  const base = { subjectId: subject.id, version }

  const done = () => {
    setAsked(null)
    setDraft(null)
    onDone(texts.admin.saved)
  }
  const close = () => setAsked(null)
  const preview = useBookChange<{ subjectId: string; change: PlannedChange }, ChangedClass[]>(
    previewBookChange,
    (classes) => setAsked({ kind: 'save', classes })
  )
  const update = useBookChange<Parameters<typeof updateBookEdition>[0] & object, null>(updateBookEdition, done, close)
  const visibility = useBookChange<Parameters<typeof setBookEditionHidden>[0] & object, null>(
    setBookEditionHidden, done, close
  )
  const restore = useBookChange<Parameters<typeof restoreBookFile>[0] & object, null>(restoreBookFile, done, close)
  const changes = [preview, update, visibility, restore]
  const error = changes.map((change) => change.error).find(Boolean) ?? null
  const forget = () => changes.forEach((change) => change.back())

  function save(event: FormEvent) {
    event.preventDefault()
    if (!draft) return
    forget()
    const { startYearId } = draft
    if (startYearId === null || startYearId === edition.startYearId) return setAsked({ kind: 'save', classes: null })
    preview.submit({ subjectId: subject.id, change: { kind: 'move', editionId: edition.id, startYearId } })
  }

  const visibilityLabel = edition.hidden ? texts.show : texts.hide
  const dialog = asked && {
    save: {
      title: texts.admin.editEdition,
      label: messages.ui.save,
      text: texts.admin.saveText,
      confirm: () => draft && update.submit({ ...base, editionId: edition.id, ...draft }),
      pending: update.pending,
    },
    visibility: {
      title: visibilityLabel,
      label: visibilityLabel,
      text: edition.hidden ? texts.admin.showText : texts.admin.hideText,
      confirm: () => visibility.submit({ ...base, editionId: edition.id, hidden: !edition.hidden }),
      pending: visibility.pending,
    },
    restore: {
      title: texts.restore,
      label: texts.restore,
      text: texts.admin.restoreText,
      confirm: () => asked.kind === 'restore' && restore.submit({ ...base, fileId: asked.file.id }),
      pending: restore.pending,
    },
  }[asked.kind]

  return (
    <article className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-bold wrap-break-word">{name}</h3>
          <p className="text-muted">{editionName(edition)}</p>
        </div>
        {edition.hidden && <StatusBadge tone="neutral">{texts.admin.hiddenState}</StatusBadge>}
      </div>

      <ul className="flex flex-col gap-3">
        {edition.files.map((file) => {
          const current = file.id === edition.currentFileId
          return (
            <li key={file.id} className="flex flex-col gap-2 border-t border-line pt-3">
              <p className="font-bold">{current ? texts.admin.currentFile : texts.admin.olderFile}</p>
              <FileFacts file={file} />
              <div className="flex flex-wrap gap-3">
                <ButtonLink href={viewPath(file.id)} variant="secondary" label={`${texts.admin.view}: ${file.name}`}>
                  {texts.admin.view}
                </ButtonLink>
                {/* A plain link without `download`, so a refusal can show a page */}
                <a
                  href={`/api/books/files/${file.id}/download`}
                  aria-label={`${fillText(texts.download, { size: file.megabytes })}: ${file.name}`}
                  className={`${BUTTON} ${VARIANTS.secondary}`}
                >
                  {fillText(texts.download, { size: file.megabytes })}
                </a>
                {!current && (
                  <Button
                    variant="secondary"
                    aria-label={`${texts.restore}: ${file.name}`}
                    onClick={() => {
                      forget()
                      setAsked({ kind: 'restore', file })
                    }}
                  >
                    {texts.restore}
                  </Button>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      {draft ? (
        <form onSubmit={save} className="flex flex-col gap-3 border-t border-line pt-3">
          <Input
            label={texts.bookTitle}
            hint={fillText(texts.admin.titleHint, { subject: subject.name })}
            autoFocus
            maxLength={MAX_TITLE_LENGTH}
            autoComplete="off"
            value={draft.title}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
          />
          {draft.startYearId !== null && (
            <Select
              label={texts.admin.startYear}
              options={years.map((year) => ({ value: year.id, label: year.name }))}
              value={draft.startYearId}
              onChange={(event) => {
                forget()
                setDraft({ ...draft, startYearId: event.target.value })
              }}
              error={error?.field === 'startYearId' ? error.text : undefined}
            />
          )}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" pending={preview.pending}>
              {messages.ui.save}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                forget()
                back()
                setDraft(null)
              }}
            >
              {messages.ui.cancel}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-3 border-t border-line pt-3">
          <Button
            ref={editButton}
            variant="secondary"
            aria-label={`${texts.admin.editEdition}: ${name}, ${editionName(edition)}`}
            onClick={() => {
              forget()
              setDraft({ title: edition.title ?? '', startYearId: edition.startYearId })
            }}
          >
            {texts.admin.editEdition}
          </Button>
          <Button
            variant="secondary"
            aria-label={`${visibilityLabel}: ${name}, ${editionName(edition)}`}
            onClick={() => {
              forget()
              setAsked({ kind: 'visibility' })
            }}
          >
            {visibilityLabel}
          </Button>
        </div>
      )}
      <ErrorMessage>{error && error.field !== 'startYearId' ? error.text : undefined}</ErrorMessage>

      <ConfirmDialog
        open={dialog !== null}
        title={dialog?.title ?? ''}
        confirmLabel={dialog?.label ?? ''}
        pending={dialog?.pending ?? false}
        onConfirm={() => void dialog?.confirm()}
        onClose={close}
        description={
          <div className="flex flex-col gap-3">
            <p>{dialog?.text}</p>
            {asked?.kind === 'restore' && (
              <p className="wrap-break-word">
                <bdi>{asked.file.name}</bdi>
              </p>
            )}
            {asked?.kind === 'save' && <ChangedClasses classes={asked.classes} />}
          </div>
        }
      />
    </article>
  )
}
