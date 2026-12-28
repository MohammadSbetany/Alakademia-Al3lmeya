import Link from 'next/link'
import type { ExamRow } from '@/lib/exams'
import { fillText, formatDateTime, messages } from '@/lib/i18n'
import { examName, ExamState } from './ExamCard'

const texts = messages.examsNew
const HEAD = 'p-3 text-start'
const CELL = 'p-3 align-top wrap-anywhere'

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
              <td className={`${CELL} min-w-32`}>
                {exam.subject}
                <span className="block text-sm text-muted">
                  {messages.academics.semester[exam.semester]} <bdi dir="ltr">{exam.year}</bdi>
                </span>
              </td>
              <td className={`${CELL} min-w-28`}>{exam.classes.join(messages.ui.listSeparator)}</td>
              <th scope="row" className={`${CELL} min-w-40 pt-1 text-start font-normal`}>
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
              <td className={CELL}>{exam.startsAt && formatDateTime(exam.startsAt)}</td>
              <td className={CELL}>{exam.endsAt && formatDateTime(exam.endsAt)}</td>
              <td className={CELL}>
                <span className="whitespace-nowrap"><ExamState state={exam.state} /></span>
                {area === 'admin' && exam.outside && <span className="block font-bold">{texts.outsideSemester}</span>}
              </td>
              <td className={`${CELL} font-bold`}>
                {exam.missing.map((part) => texts.missing[part]).join(messages.ui.listSeparator)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
