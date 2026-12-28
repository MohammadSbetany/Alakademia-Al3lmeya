import { Button } from '@/components/ui/Button'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Link } from '@/components/ui/Link'
import { PrintButton } from '@/components/ui/PrintButton'
import { Select } from '@/components/ui/Select'
import { TextLink } from '@/components/ui/TextLink'
import { formatClock, formatMonth, formatWeekday, messages } from '@/lib/i18n'
import type { OfferingSheets as Sheets, Sheet } from '@/lib/lectures'

const texts = messages.lectures.sheet
const KINDS = ['attendance', 'signatures'] as const
// Dark lines, because light ones are lost on paper
const CELL = 'h-9 border border-ink px-1'

function SheetTable({ kind, columns, students }: Sheet & Pick<Sheets, 'kind'>) {
  const attendance = kind === 'attendance'
  return (
    // Half of the outer lines stands outside the table, and paper cuts it off
    <div className="overflow-x-auto p-px print:overflow-visible">
      <table className={`w-full table-fixed border-collapse ${attendance ? 'min-w-[44rem] print:min-w-0' : ''}`}>
        <thead>
          <tr>
            <th scope="col" className={`${CELL} w-9`}>{texts.number}</th>
            <th scope="col" className={`${CELL} text-start ${attendance ? 'w-44' : 'w-1/2'}`}>{texts.name}</th>
            {columns.map(({ day, start }) => (
              <th key={`${day} ${start}`} scope="col" className={`${CELL} px-0`}>
                {Number(day.slice(-2))}
                <span className="block text-xs font-normal">{formatWeekday(day)}</span>
                {start && <span className="block text-xs font-normal">{formatClock(start)}</span>}
              </th>
            ))}
            {!attendance && <th scope="col" className={`${CELL} text-start`}>{texts.signature}</th>}
          </tr>
        </thead>
        <tbody>
          {students.map(({ name, listed }, i) => (
            <tr key={i}>
              <td className={`${CELL} text-center`}>{i + 1}</td>
              <th scope="row" className={`${CELL} py-1 text-start font-normal leading-snug wrap-anywhere`}>{name}</th>
              {attendance ? listed.map((on, column) => <td key={column} className={`${CELL} text-center`}>{on ? '' : '–'}</td>) : <td className={CELL} />}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function NoSheets({ area, offering, kind }: { area: 'admin' | 'teacher'; offering: string; kind: Sheets['kind'] }) {
  const hint = messages.emptyHint
  if (kind === 'signatures') {
    return <EmptyNote text={messages.academics.new.noStudentsInOffering} hint={area === 'admin' ? hint.offeringStudents : hint.adminAddsStudents} />
  }
  if (area === 'teacher') return <EmptyNote text={messages.lectures.noLectures} hint={hint.adminAddsLectures} />
  return <EmptyNote text={messages.lectures.noLectures} href={`${offering}/lectures/weekly`} link={messages.lectures.action.addWeekly} />
}

/** The page of 8.10 and 9.9. On paper one class starts on a new page */
export function OfferingSheets({ area, id, sheets: data }: { area: 'admin' | 'teacher'; id: string; sheets: Sheets }) {
  const { kind, month, months, sheets } = data
  const offering = `/${area}/offerings/${id}`
  const href = `${offering}/sheet`
  const title = texts[kind] + (month ? `: ${formatMonth(month)}` : '')
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
      <div className="print:hidden">
        <div className="-ms-3">
          <TextLink href={offering}>{texts.toOffering}</TextLink>
        </div>
        <h1 className="text-2xl font-bold">{texts.title}</h1>
        <p className="text-muted">
          {data.subject} · {messages.academics.semester[data.semester]} · <bdi dir="ltr">{data.year}</bdi>
        </p>
      </div>
      <nav aria-label={texts.title} className="print:hidden">
        <ul className="grid grid-cols-2 gap-2 sm:max-w-md">
          {KINDS.map((key) => (
            <li key={key}>
              <Link
                href={`${href}?kind=${key}`}
                aria-current={key === kind ? 'page' : undefined}
                className={`flex h-full min-h-11 items-center justify-center rounded-lg border px-2 text-center font-bold ${
                  key === kind ? 'border-primary bg-primary text-on-primary' : 'border-field-border bg-surface hover:bg-tint'
                }`}
              >
                {texts[key]}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {month && (
        // A new field for another month, because a <select> does not follow a new defaultValue
        <form key={month} className="flex flex-wrap items-end gap-3 print:hidden">
          <Select
            label={texts.month}
            name="month"
            options={months.map((value) => ({ value, label: formatMonth(value) }))}
            defaultValue={month}
          />
          <Button type="submit" variant="secondary">{texts.show}</Button>
        </form>
      )}
      {sheets.length > 0 && (
        <div>
          <PrintButton>{texts.print}</PrintButton>
        </div>
      )}
      {sheets.length === 0 && <NoSheets area={area} offering={offering} kind={month ? 'signatures' : kind} />}
      {sheets.map((sheet, i) => (
        <section key={i} className="flex flex-col gap-3 break-after-page last:break-after-auto print:block">
          <h2 className="text-xl font-bold">{title}</h2>
          <p className="print:mb-3">
            <span className="font-bold">{data.subject}</span> · {sheet.className} · {messages.academics.semester[data.semester]} ·{' '}
            <bdi dir="ltr">{data.year}</bdi>
          </p>
          {kind === 'signatures' && <p className="print:mb-3">{texts.date}: ……………………………</p>}
          <SheetTable kind={kind} {...sheet} />
          {sheet.students.some(({ listed }) => listed.includes(false)) && <p className="text-sm print:mt-3">{texts.notListed}</p>}
        </section>
      ))}
    </main>
  )
}
