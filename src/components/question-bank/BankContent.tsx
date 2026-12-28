import { FoundNews } from '@/components/ui/Announcer'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { Pagination } from '@/components/ui/Pagination'
import { TextLink } from '@/components/ui/TextLink'
import { fillText, messages } from '@/lib/i18n'
import { bankPath, type getBankPage } from '@/lib/question-bank'
import { AddQuestion } from './AddQuestion'
import { BankFilters } from './BankFilters'
import { QuestionCard } from './QuestionCard'

type Props = {
  area: 'admin' | 'teacher'
  search: string
  /** For the next new question */
  newId: string
  data: NonNullable<Awaited<ReturnType<typeof getBankPage>>>
}

const texts = messages.questionBank

export function BankContent({ area, search, newId, data }: Props) {
  const { bank, view, rows, total, pages, empty } = data
  const base = `/${area}/question-bank`

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6">
      <div>
        <div className="-ms-3">
          <TextLink href={base}>{messages.questionBankNew.toBanks}</TextLink>
        </div>
        <h1 className="text-2xl font-bold">{texts.title}</h1>
        <p className="wrap-anywhere text-muted">{bank.name}</p>
      </div>
      {area === 'admin' && (
        <div className="flex flex-wrap items-center gap-3">
          <ButtonLink href={`${base}/${bank.id}/import`} variant="secondary">
            {messages.questionImport.action.open}
          </ButtonLink>
          <div className="-mx-3">
            <TextLink href={`${base}/${bank.id}/imports`}>{messages.examsNew.imports.title}</TextLink>
          </div>
        </div>
      )}
      <AddQuestion key={bank.id} base={base} subjectId={bank.id} newId={newId} />
      {empty ? (
        <p className="rounded-xl border border-line bg-surface p-5">{texts.empty}</p>
      ) : (
        <>
          <BankFilters fields={{ subjectId: bank.id }} search={search} view={view} />
          <FoundNews view={JSON.stringify([search, { ...view, page: 1 }])} count={rows.length} />
          {total === 0 ? (
            <p className="rounded-xl border border-line bg-surface p-5">{texts.nothingFound}</p>
          ) : (
            <p className="text-muted">{fillText(messages.questionBankNew.count, { count: total })}</p>
          )}
          <ul className="flex flex-col gap-4">
            {rows.map((row) => (
              <li key={row.id}>
                <QuestionCard question={row} uses={row.uses} usedElsewhere={row.usedElsewhere}>
                  <div>
                    <ButtonLink
                      href={`${base}/${bank.id}/questions/${row.id}`}
                      variant="secondary"
                      label={`${messages.questionBankNew.open}: ${row.text.slice(0, 80)}`}
                    >
                      {messages.questionBankNew.open}
                    </ButtonLink>
                  </div>
                </QuestionCard>
              </li>
            ))}
          </ul>
          <Pagination page={view.page} pages={pages} href={(number) => bankPath(area, bank.id, { ...view, page: number })} />
        </>
      )}
    </main>
  )
}
