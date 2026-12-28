import type { Metadata } from 'next'
import { LectureCard } from '@/components/lectures/LectureCard'
import { Navigation } from '@/components/layout/Navigation'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Pagination } from '@/components/ui/Pagination'
import { requireAuth, requireRole } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { getTeacherLectures, type PageOf, type TeacherLecture } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.lectures.page.mine }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const texts = messages.lectures
const SECTIONS = [
  ['today', texts.page.today],
  ['next', texts.page.next],
  ['past', texts.page.past],
] as const

export default async function TeacherLecturesPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])

  const found = await getTeacherLectures(user.id, await searchParams)
  // Each part keeps its page when another one is turned
  const href = (key: (typeof SECTIONS)[number][0]) => (number: number) =>
    `/teacher/lectures?${new URLSearchParams({
      today: String(found.today.page),
      next: String(found.next.page),
      past: String(found.past.page),
      [key]: String(number),
    })}`

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
        <h1 className="text-2xl font-bold">{texts.page.mine}</h1>
        {!found.teaches ? (
          <EmptyNote text={messages.academics.note.noAssignments} hint={messages.emptyHint.assigned} />
        ) : SECTIONS.every(([key]) => found[key].items.length === 0) ? (
          <EmptyNote text={texts.noLectures} hint={messages.emptyHint.adminAddsLectures} />
        ) : (
          SECTIONS.map(([key, title]) => (
            <Section key={key} title={title} today={key === 'today'} lectures={found[key]} href={href(key)} />
          ))
        )}
      </main>
    </>
  )
}

function Section({ title, today, lectures, href }: {
  title: string
  today: boolean
  lectures: PageOf<TeacherLecture>
  href: (page: number) => string
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">{title}</h2>
      {lectures.items.length === 0 && <p className="text-muted">{texts.noLectures}</p>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {lectures.items.map((lecture) => (
          <li key={lecture.id}>
            <Lecture lecture={lecture} today={today} />
          </li>
        ))}
      </ul>
      <Pagination page={lectures.page} pages={lectures.pages} href={href} />
    </section>
  )
}

function Lecture({ lecture, today }: { lecture: TeacherLecture; today: boolean }) {
  const { id, subject, classes, state } = lecture
  // 9.3: a lecture of today that has started and takes place
  const open = today && state !== 'NOT_STARTED' && state !== 'CANCELLED'
  const missing = state === 'NOT_RECORDED' || state === 'PARTLY'

  return (
    <LectureCard
      title={subject}
      href={`/teacher/lectures/${id}`}
      slot={lecture}
      badge={{ text: texts.state[state], positive: state === 'RECORDED' }}
      lines={[classes.join(messages.ui.listSeparator)]}
    >
      {open && (
        <div className="flex flex-col items-start gap-1 pt-1">
          {missing && <p className="font-bold text-primary">{texts.recordToday}</p>}
          <ButtonLink href={`/teacher/lectures/${id}`} label={`${texts.action.record}: ${subject}`}>
            {texts.action.record}
          </ButtonLink>
        </div>
      )}
    </LectureCard>
  )
}
