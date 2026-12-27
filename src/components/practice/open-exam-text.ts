import { fillText, formatDate, formatTime, messages } from '@/lib/i18n'
import { examName } from '@/lib/practice/rules'

/** 2.5: why practice in this subject is closed, and until when */
export const openExamText = (exam: Parameters<typeof examName>[0] & { endsAt: Date }) =>
  fillText(messages.practice.openExam, { exam: examName(exam), date: formatDate(exam.endsAt), time: formatTime(exam.endsAt) })
