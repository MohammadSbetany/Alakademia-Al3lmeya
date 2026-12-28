import { Link } from '@/components/ui/Link'
import type { ExamRow } from '@/lib/exams'
import { fillText, formatDate, formatTime, messages } from '@/lib/i18n'
import { examName, ExamState } from './ExamCard'

const texts = messages.examsNew
const HEAD = 'px-2 py-3 text-start first:ps-3 last:pe-3'
const CELL = 'px-2 py-3 align-top wrap-anywhere first:ps-3 last:pe-3'

/** 13.9: the list of exams on a computer, to compare them. On a phone the same rows are cards */
export function ExamTable({ area, exams }: { area: 'admin' | 'teacher'; exams: ExamRow[] }) {
  return (
    <div className="hidden overflow-x-auto rounded-xl border border-line bg-surface lg:block">
      <table aria-label={messages.exams.title} className="w-full border-collapse">
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={HEAD}>{messages.academics.pages.subject}</th>
            <th scope="col" className={HEAD}>{messages.lectures.new.classLabel}</th>
            <th scope="col" className={HEAD}>{texts.typeLabel}</th>
            <th scope="col" className={HEAD}>{texts.start}</th>
            <th scope="col" className={HEAD}>{texts.end}</th>
            <th scope="col" className={HEAD}>{messages.accounts.status}</th>
            <th scope="col" className={HEAD}>{texts.missingHead}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {exams.map((exam) => (
            <tr key={exam.id}>
              <td className={`${CELL} min-w-36`}>
                {exam.subject}
                <span className="block text-sm whitespace-nowrap text-muted">
                  {messages.academics.semester[exam.semester]} <bdi dir="ltr">{exam.year}</bdi>
                </span>
              </td>
              <td className={`${CELL} min-w-28`}>{exam.classes.join(messages.ui.listSeparator)}</td>
              <th scope="row" className={`${CELL} min-w-32 pt-1 text-start font-normal`}>
                <Link
                  href={`/${area}/exams/${exam.id}`}
                  className="inline-flex min-h-11 items-center font-bold text-primary underline underline-offset-4 hover:text-primary-strong"
                  // Most exams have only the name of their type
                  aria-label={[examName(exam), exam.subject, ...exam.classes, messages.academics.semester[exam.semester], exam.year].join(messages.ui.listSeparator)}
                >
                  {examName(exam)}
                </Link>
                <span className="block text-sm text-muted">
                  {exam.durationMinutes !== null && <span className="block">{`${texts.duration}: ${exam.durationMinutes}`}</span>}
                  <span className="block">{fillText(messages.questionBankNew.count, { count: exam.questionCount })}</span>
                </span>
              </th>
              {/* Without a date the cell stays empty: the last column says that it is missing */}
              <td className={CELL}>{exam.startsAt && <When at={exam.startsAt} />}</td>
              <td className={CELL}>{exam.endsAt && <When at={exam.endsAt} />}</td>
              <td className={CELL}>
                <span className="whitespace-nowrap"><ExamState state={exam.state} /></span>
                {area === 'admin' && exam.outside && <span className="block font-bold">{texts.outsideSemester}</span>}
              </td>
              <td className={`${CELL} min-w-36 font-bold`}>
                {exam.missing.map((part) => texts.missing[part]).join(messages.ui.listSeparator)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** The day and the time below each other, so that the days of two exams are easy to compare */
const When = ({ at }: { at: Date }) => (
  <>
    <span className="block whitespace-nowrap">{formatDate(at)}</span> <span className="block whitespace-nowrap">{formatTime(at)}</span>
  </>
)
