import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AcademicRecord } from '@/components/academics/AcademicRecord'
import { RecordAttempts } from '@/components/exams/RecordAttempts'
import { RecordGrades } from '@/components/grades/RecordGrades'
import { Navigation } from '@/components/layout/Navigation'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { TextLink } from '@/components/ui/TextLink'
import { getStudentRecord, hebronDay } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { oneState } from '@/lib/db/one-state'
import { recordGrades } from '@/lib/db/queries/grade-pages'
import { getRecordAttempts } from '@/lib/exams'
import { messages } from '@/lib/i18n'
import { getRecordAttendance } from '@/lib/lectures'

export const metadata: Metadata = { title: messages.academics.pages.record }

export default async function StudentRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const record = await getStudentRecord((await params).id)
  if (!record) notFound()
  const attendance = await getRecordAttendance(record.student.id)
  const attempts = await getRecordAttempts({ id: user.id, role: 'ADMIN' }, record.student.id)
  // getStudentRecord() gave null for the ID of a teacher or admin, so this is a student
  const grades = (await oneState((tx) => recordGrades(tx, record.student.id, new Date())))!
  const places = Object.fromEntries(
    record.memberships.flatMap((m) => m.enrollments.map((e) => [e.id, { subject: e.subject, className: m.class.name, open: m.open }]))
  )
  const today = hebronDay(new Date())
  const texts = messages.academics

  return (
    <>
      <Navigation user={user} />
      <main className="page-2xl flex flex-col gap-5 px-4 py-6">
        <div>
          <div className="-ms-3">
            <TextLink href="/admin/accounts">{messages.accounts.toList}</TextLink>
          </div>
          <h1 className="text-2xl font-bold">{record.student.name}</h1>
          <p className="flex flex-wrap items-center gap-2 text-muted">
            {texts.pages.record}
            {!record.student.active && <StatusBadge tone="neutral">{texts.inactive}</StatusBadge>}
          </p>
        </div>
        <AcademicRecord record={record} attendance={attendance} today={today} />
        <RecordGrades grades={grades} places={places} name={record.student.name} today={today} />
        <RecordAttempts attempts={attempts} years={record.memberships.map((m) => m.class.year)} />
      </main>
    </>
  )
}
