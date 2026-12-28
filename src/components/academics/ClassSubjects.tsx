'use client'

import { useState } from 'react'
import { announceSaved } from '@/components/ui/Announcer'
import { removeClassSubjectAction } from '@/app/actions/classes'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import type { ClassSubjectRow } from '@/lib/academics'
import { fillText, messages } from '@/lib/i18n'
import { TeacherNames } from './TeacherNames'
import { useChange } from './use-change'
import { WarningDialog } from './WarningDialog'

const texts = messages.academics
const SEMESTERS = ['FIRST', 'SECOND'] as const

/** The subjects of a class by semester, with their teachers */
export function ClassSubjects({ classId, subjects }: { classId: string; subjects: ClassSubjectRow[] }) {
  const [removing, setRemoving] = useState<ClassSubjectRow | null>(null)
  const change = useChange<{ classSubjectId: string }, null>(removeClassSubjectAction, () => {
    setRemoving(null)
    announceSaved()
  })

  function close() {
    change.back()
    setRemoving(null)
  }

  return (
    <>
      {SEMESTERS.map((semester) => {
        const rows = subjects.filter((subject) => subject.semester === semester)
        return (
          <section key={semester} className="flex flex-col gap-3">
            <h2 className="text-xl font-bold">{texts.semester[semester]}</h2>
            {rows.length === 0 && <p className="text-muted">{texts.new.noSubjects}</p>}
            <ul className="grid gap-3 sm:grid-cols-2">
              {rows.map((row) => (
                <li key={row.id} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
                  <span className="font-bold">{row.subject}</span>
                  <TeacherNames teachers={row.teachers} />
                  <div className="mt-auto flex flex-wrap gap-2">
                    <ButtonLink href={`/admin/offerings/${row.offeringId}`} variant="secondary" label={`${texts.pages.offeringPage}: ${row.subject}`}>
                      {texts.pages.offeringPage}
                    </ButtonLink>
                    <Button
                      variant="secondary"
                      aria-label={`${texts.pages.removeSubject}: ${row.subject}`}
                      onClick={() => setRemoving(row)}
                    >
                      {texts.action.removed}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            <div>
              <ButtonLink href={`/admin/classes/${classId}/subjects/add?semester=${semester}`} variant="secondary">
                {fillText(texts.pages.addToSemester, { semester: texts.semester[semester] })}
              </ButtonLink>
            </div>
          </section>
        )
      })}
      {/* First the question, and then the warnings, if there are any */}
      <ConfirmDialog
        open={removing !== null && change.groups.length === 0}
        title={texts.pages.removeSubject}
        description={removing && fillText(texts.pages.removeSubjectText, { subject: removing.subject })}
        confirmLabel={texts.action.removed}
        danger
        pending={change.pending}
        error={change.error?.text}
        onConfirm={() => removing && change.submit({ classSubjectId: removing.id })}
        onClose={close}
      />
      <WarningDialog groups={change.groups} pending={change.pending} onConfirm={change.confirm} onBack={close} />
    </>
  )
}
