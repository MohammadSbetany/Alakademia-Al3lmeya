'use client'

import { useState } from 'react'
import { importQuestionsAction } from '@/app/actions/question-import'
import { useChange } from '@/components/academics/use-change'
import { FoundNews } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Link } from '@/components/ui/Link'
import { Pagination } from '@/components/ui/Pagination'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { TextLink } from '@/components/ui/TextLink'
import { fillText, messages } from '@/lib/i18n'
import type { pageOf, PreviewFilter, PreviewItem, PreviewQuestion } from '@/lib/question-import/preview'
import { LETTERS } from './QuestionCard'
import { QuestionText } from './QuestionText'

type Props = ReturnType<typeof pageOf> & {
  previewId: string
  subject: { id: string; name: string }
  /** When the same file was imported before, already as text */
  importedBefore: string | null
  filter: PreviewFilter | undefined
}

const texts = messages.questionImport
const labels = messages.questionImportNew
const FILTERS = ['valid', 'errors', 'duplicates', 'notes'] as const

/** It stays on the screen while admin turns pages and changes the filter, so the selection stays (6.6) */
export function FilePreview(props: Props) {
  const { previewId, subject, items, page, pages, totals, filter, importedBefore, allInBank } = props
  /** Only the numbers whose selection is not the one of the beginning */
  const [changed, setChanged] = useState<ReadonlyMap<number, boolean>>(new Map())
  const [asked, setAsked] = useState(false)
  const [done, setDone] = useState<{ imported: number; skipped: number } | null>(null)
  const change = useChange<{ changed: number[] }, { imported: number; skipped: number }>(
    ({ changed }) => importQuestionsAction({ previewId, changed }),
    (result) => {
      setAsked(false)
      setDone(result)
    }
  )

  const bank = `/admin/question-bank/${subject.id}`
  const path = (view: { filter?: PreviewFilter; page?: number }) => {
    const query = new URLSearchParams()
    if (view.filter) query.set('filter', view.filter)
    if (view.page && view.page > 1) query.set('page', String(view.page))
    return `${bank}/import/${previewId}${query.size > 0 ? `?${query}` : ''}`
  }
  const count = [...changed.values()].reduce((sum, chosen) => sum + (chosen ? 1 : -1), props.selected)

  function select(question: PreviewQuestion, chosen: boolean, atFirst: boolean) {
    const next = new Map(changed)
    if (chosen === atFirst) next.delete(question.number)
    else next.set(question.number, chosen)
    setChanged(next)
  }

  if (done) {
    return (
      <div role="status" className="flex flex-col items-start gap-2 rounded-xl border border-line bg-surface p-4">
        <p className="font-bold">{fillText(texts.imported, { count: done.imported })}</p>
        {done.skipped > 0 && <p>{fillText(texts.skipped, { count: done.skipped })}</p>}
        <div className="-mx-3 flex flex-col items-start gap-2">
          <TextLink href={bank}>{messages.questionBankNew.toBank}</TextLink>
          <TextLink href={`${bank}/imports`}>{messages.examsNew.imports.title}</TextLink>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-4">
        <p className="font-bold">{fillText(texts.totals, totals)}</p>
        {importedBefore && <p>{fillText(texts.sameFile, { date: importedBefore })}</p>}
        {totals.errors > 0 && <p>{texts.fixInWord}</p>}
        {allInBank ? (
          <p className="font-bold">{texts.allInBank}</p>
        ) : (
          <>
            <p>{fillText(labels.selected, { count })}</p>
            <Button
              disabled={count === 0}
              onClick={() => {
                change.back()
                setAsked(true)
              }}
            >
              {texts.action.confirm}
            </Button>
          </>
        )}
        <div className="-mx-3">
          <TextLink href={`${bank}/import`}>{labels.again}</TextLink>
        </div>
      </div>

      <nav aria-label={labels.filterLabel}>
        <ul className="flex flex-wrap gap-2">
          {[undefined, ...FILTERS].map((name) => (
            <li key={name ?? 'all'}>
              <Link
                href={path({ filter: name })}
                aria-current={name === filter ? 'true' : undefined}
                className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-3 font-bold ${
                  name === filter ? 'border-primary bg-primary text-on-primary' : 'border-field-border bg-surface hover:bg-tint'
                }`}
              >
                {name ? labels.filter[name] : messages.accounts.list.all}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <FoundNews view={filter ?? ''} count={items.length} />
      {items.length === 0 && (
        <p className="rounded-xl border border-line bg-surface p-5">{messages.questionBank.nothingFound}</p>
      )}
      <ul className="flex flex-col gap-4">
        {items.map((item, index) => (
          <li key={item.kind === 'question' ? item.number : `other-${page}-${index}`}>
            <Item item={item} chosen={item.kind === 'question' ? changed.get(item.number) : undefined} onSelect={select} />
          </li>
        ))}
      </ul>
      <Pagination page={page} pages={pages} href={(number) => path({ filter, page: number })} />

      <ConfirmDialog
        open={asked}
        title={texts.action.confirm}
        confirmLabel={texts.action.confirm}
        description={fillText(messages.examsNew.confirm.importQuestions, { subject: subject.name, count })}
        pending={change.pending}
        error={change.error?.text}
        onConfirm={() => change.submit({ changed: [...changed.keys()].sort((a, b) => a - b) })}
        onClose={() => setAsked(false)}
      />
    </div>
  )
}

type ItemProps = {
  item: PreviewItem
  /** Undefined: as at the beginning */
  chosen: boolean | undefined
  onSelect: (question: PreviewQuestion, chosen: boolean, atFirst: boolean) => void
}

function Item({ item, chosen, onSelect }: ItemProps) {
  if (item.kind === 'other') {
    return (
      <div className="flex flex-col gap-2 rounded-xl border border-dashed border-field-border p-4">
        <p className="font-bold">{item.object && !item.text ? texts.problem.object : texts.otherText}</p>
        {item.text && <QuestionText text={item.text} question={[item.text]} />}
        {item.object && item.text && <ErrorMessage>{texts.problem.object}</ErrorMessage>}
      </div>
    )
  }

  const { number, text, options, correct, difficulty, problems, notes } = item
  const all = [text, ...options.map((option) => option.text)]
  // 6.6, the same rule as selectedAtFirst(), which the server uses
  const atFirst = problems.length === 0 && !notes.includes('similar')
  const name = fillText(labels.number, { number })

  return (
    <article aria-label={name} className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">{name}</h2>
        <StatusBadge tone="neutral">{messages.questionBank.difficulty[difficulty]}</StatusBadge>
      </div>
      {text && (
        <p className="text-lg font-bold">
          <QuestionText text={text} question={all} />
        </p>
      )}
      <ol className="flex flex-col gap-2 sm:grid sm:grid-cols-2">
        {options.map((option, index) => {
          const right = correct !== null && option.letter === correct
          return (
            <li key={index} className={`flex gap-2 rounded-lg border px-3 py-2 ${right ? 'border-primary bg-tint' : 'border-line'}`}>
              {option.letter !== null && <span className="shrink-0 font-bold">{LETTERS[option.letter]})</span>}
              <div className="min-w-0 flex-1">
                <QuestionText text={option.text} question={all} />
                {right && (
                  <span className="block text-sm font-bold text-primary-strong">
                    <span aria-hidden="true">✓ </span>
                    {messages.examsNew.correctAnswer}
                  </span>
                )}
              </div>
            </li>
          )
        })}
      </ol>
      {problems.map((problem, index) => (
        <p key={index} className="font-bold text-danger">
          <span aria-hidden="true">✕ </span>
          {fillText(texts.problem[problem.code], 'letter' in problem ? { letter: LETTERS[problem.letter] } : {})}
        </p>
      ))}
      {notes.map((note) => (
        <p key={note} className="text-muted">
          <span aria-hidden="true">! </span>
          {texts.note[note]}
        </p>
      ))}
      {problems.length === 0 && (
        <label className="flex min-h-11 items-center gap-2 self-start font-bold">
          <input
            type="checkbox"
            checked={chosen ?? atFirst}
            onChange={(event) => onSelect(item, event.target.checked, atFirst)}
            aria-label={`${labels.select}: ${name}`}
            className="size-5 accent-primary"
          />
          {labels.select}
        </label>
      )}
    </article>
  )
}
