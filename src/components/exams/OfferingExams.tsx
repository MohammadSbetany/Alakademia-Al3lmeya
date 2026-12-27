import { Pagination } from '@/components/ui/Pagination'
import type { getOfferingExams } from '@/lib/exams'
import { messages } from '@/lib/i18n'
import { AddExam } from './AddExam'
import { ExamCard } from './ExamCard'

type Props = {
  area: 'admin' | 'teacher'
  offeringId: string
  exams: Awaited<ReturnType<typeof getOfferingExams>>
  href: (page: number) => string
}

/** 13.5: the exams on the page of an offering, with the buttons that add one (7.2, 7.3) */
export function OfferingExams({ area, offeringId, exams, href }: Props) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">{messages.exams.title}</h2>
      <AddExam key={offeringId} area={area} offeringId={offeringId} />
      {exams.rows.length === 0 && <p className="text-muted">{messages.exams.empty}</p>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {exams.rows.map((exam) => (
          <li key={exam.id} className="min-w-0">
            <ExamCard area={area} exam={exam} />
          </li>
        ))}
      </ul>
      <Pagination page={exams.page} pages={exams.pages} href={href} />
    </section>
  )
}
