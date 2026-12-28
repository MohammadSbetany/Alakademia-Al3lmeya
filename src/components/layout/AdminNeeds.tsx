import { waitingCount } from '@/components/academics/WaitingCount'
import { followUpCount } from '@/components/exams/FollowUpCount'
import { requestCount } from '@/components/exams/RequestCount'
import { decisionCount, pendingCount, readyCount } from '@/components/grades/GradeCounts'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { examsPath } from '@/lib/exams'
import { messages } from '@/lib/i18n'
import { currentAlarms } from '@/lib/operations'
import { TaskList } from './TaskList'

const texts = messages.dashboard

/** What waits for admin: the numbers of the cards that are above zero, the most urgent first. The page has checked that the user is an admin */
export async function AdminNeeds({ adminId }: { adminId: string }) {
  const tasks = await Promise.all([
    { href: '/admin/makeup-requests', title: messages.makeups.requestsTitle, number: requestCount(adminId) },
    { href: examsPath('admin', { followUp: true }), title: texts.followUp, number: followUpCount(adminId) },
    { href: '/admin/grades/results', title: messages.grades.pendingTitle, number: pendingCount() },
    { href: '/admin/grades/decisions', title: messages.grades.decisionsTitle, number: decisionCount() },
    { href: '/admin/grades/release?ready=1', title: texts.ready, number: readyCount() },
    { href: '/admin/waiting', title: messages.academics.page.waiting, lines: [texts.waitingList], number: waitingCount() },
  ].map(async ({ number, ...task }) => ({ id: task.href, ...task, count: await number })))
  const open = tasks.filter(({ count }) => count > 0)
  if (open.length > 0) return <TaskList tasks={open} />
  // Not beside the alarm, which AlarmNotice shows above
  if ((await currentAlarms())?.some(({ since }) => since)) return null
  return <EmptyNote text={texts.nothing} />
}

/** As high as three rows, so that the cards below hardly move when the numbers come */
export function NeedsLoading() {
  return (
    <div role="status" className="grid gap-2 sm:grid-cols-2 sm:gap-3">
      <span className="sr-only">{messages.ui.pending}</span>
      {[1, 2, 3].map((row) => (
        <div key={row} aria-hidden="true" className="h-13 animate-pulse rounded-xl border border-line bg-surface motion-reduce:animate-none" />
      ))}
    </div>
  )
}
