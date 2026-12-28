import type { MakeupRequestRow } from '@/lib/exams'
import { formatDateTime, unbrokenYears, messages } from '@/lib/i18n'
import { examName } from './ExamCard'
import type { ShownRequest } from './RequestCard'

/** `withExam`: for the list of all exams. Only admin gets requests */
export function shownRequest(row: MakeupRequestRow, withExam: boolean): ShownRequest {
  const { id, examId, studentId, name, className, reason, sentAt, started, decision, note, makeup } = row
  return {
    id, examId, studentId, name, className, reason, started, decision, note,
    sentAt: formatDateTime(sentAt),
    makeup: makeup && { start: formatDateTime(makeup.startsAt), end: formatDateTime(makeup.endsAt), withdrawn: makeup.withdrawn },
    exam: withExam
      ? {
          title: examName({ type: row.type, name: row.examName }),
          place: [row.subject, messages.academics.semester[row.semester], unbrokenYears(row.year)].join(messages.ui.listSeparator),
          href: `/admin/exams/${examId}`,
        }
      : null,
  }
}
