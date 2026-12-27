import { searchQuestionsAction } from '@/app/actions/question-bank'
import { ActionForm } from '@/components/ui/ActionForm'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { messages } from '@/lib/i18n'
import type { BankView } from '@/lib/question-bank'

const texts = messages.questionBankNew
const { list } = messages.accounts
const ALL = { value: '', label: list.all }
const DIFFICULTIES = [ALL, ...Object.entries(messages.questionBank.difficulty).map(([value, label]) => ({ value, label }))]
const VISIBILITY = [ALL, { value: 'no', label: texts.visible }, { value: 'yes', label: texts.hidden }]
const USAGE = [ALL, { value: 'yes', label: texts.used }, { value: 'no', label: texts.unused }]

const chosen = (value: boolean | undefined) => (value === undefined ? '' : value ? 'yes' : 'no')

/** The search words are sent in the body, never in the address (12.7) */
export function BankFilters({
  search, view, fields, action = searchQuestionsAction,
}: {
  search: string
  view: BankView
  /** What the action needs to know the bank */
  fields: Record<string, string>
  action?: (form: FormData) => Promise<void>
}) {
  const narrowed = Boolean(view.difficulty || view.hidden !== undefined || view.used !== undefined || view.mine)

  return (
    <ActionForm
      // New fields after each search, because a <select> does not follow a new defaultValue
      key={[search, view.difficulty, view.hidden, view.used, view.mine].join('|')}
      action={action}
      role="search"
      className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4"
    >
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Input label={texts.search} name="search" defaultValue={search} maxLength={100} autoComplete="off" />
      {/* Closed on a new page, so the questions are near the top of a phone */}
      <details open={narrowed}>
        <summary className="min-h-11 cursor-pointer content-center rounded-lg font-bold">{texts.filter}</summary>
        <div className="grid gap-4 pt-2 sm:grid-cols-3">
          <Select label={messages.examsNew.difficulty} name="difficulty" options={DIFFICULTIES} defaultValue={view.difficulty ?? ''} />
          {/* 8.1: an exam takes no hidden questions */}
          {!('examId' in fields) && (
            <Select label={texts.visibility} name="hidden" options={VISIBILITY} defaultValue={chosen(view.hidden)} />
          )}
          <Select label={texts.usage} name="used" options={USAGE} defaultValue={chosen(view.used)} />
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" name="mine" value="yes" defaultChecked={view.mine} className="size-5 accent-primary" />
            {messages.questionBank.mine}
          </label>
        </div>
      </details>
      <div className="flex flex-wrap gap-3">
        <Button type="submit">{list.submit}</Button>
        {(search || narrowed) && (
          <Button type="submit" variant="secondary" name="all" value="1">
            {texts.showAll}
          </Button>
        )}
      </div>
    </ActionForm>
  )
}
