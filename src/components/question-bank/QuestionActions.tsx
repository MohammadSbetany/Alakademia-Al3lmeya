'use client'

import { useState } from 'react'
import { editQuestionAction, setHiddenAction } from '@/app/actions/question-bank'
import { useChange } from '@/components/academics/use-change'
import { announceSaved } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { TextLink } from '@/components/ui/TextLink'
import { useFocusBack } from '@/components/ui/use-focus-back'
import { messages } from '@/lib/i18n'
import type { ContentInput } from '@/lib/question-bank'
import { QuestionForm } from './QuestionForm'

type Props = {
  id: string
  version: number
  content: ContentInput
  hidden: boolean
  /** 4.5: a teacher hides only own questions */
  canHide: boolean
  /** The exams that the viewer may open, with the version that each one has */
  exams: { href: string; label: string; version: number }[]
  /** The bank, without the ID of the question */
  questionsPath: string
}

const texts = messages.questionBank
const confirm = messages.examsNew.confirm

export function QuestionActions({ id, version, content, hidden, canHide, exams, questionsPath }: Props) {
  /** The version that the open form started from */
  const [seen, setSeen] = useState<number | null>(null)
  const [saved, setSaved] = useState(false)
  const [asked, setAsked] = useState(false)
  const hide = useChange<{ hidden: boolean }, null>(
    ({ hidden }) => setHiddenAction({ id, hidden }),
    () => {
      setAsked(false)
      announceSaved()
    }
  )
  const { ref, back } = useFocusBack(seen !== null)
  const close = () => {
    back()
    setSeen(null)
  }
  const action = hidden ? texts.action.show : texts.action.hide
  // 4.4: an edit changes no exam
  const unchanged = saved ? exams.filter((exam) => exam.version !== version) : []

  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="font-bold">
        {saved ? messages.questionBankNew.saved : ''}
      </p>
      {unchanged.length > 0 && (
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="font-bold">{texts.unchangedInExams}</p>
          <ul>
            {unchanged.map((exam) => (
              <li key={exam.href}>
                <TextLink href={exam.href}>{exam.label}</TextLink>
              </li>
            ))}
          </ul>
        </div>
      )}
      {seen === null ? (
        <div className="flex flex-wrap gap-3">
          <Button
            ref={ref}
            onClick={() => {
              setSaved(false)
              setSeen(version)
            }}
          >
            {messages.ui.edit}
          </Button>
          {canHide && (
            <Button
              variant="secondary"
              onClick={() => {
                hide.back()
                setAsked(true)
              }}
            >
              {action}
            </Button>
          )}
        </div>
      ) : (
        <QuestionForm
          initial={content}
          send={({ content, addAnyway }) => editQuestionAction({ id, seenVersion: seen, content, addAnyway })}
          onSaved={() => {
            close()
            setSaved(true)
          }}
          onCancel={close}
          questionHref={(questionId) => `${questionsPath}/${questionId}`}
        />
      )}
      <ConfirmDialog
        open={asked}
        title={action}
        confirmLabel={action}
        description={hidden ? confirm.showQuestion : confirm.hideQuestion}
        pending={hide.pending}
        error={hide.error?.text}
        onConfirm={() => hide.submit({ hidden: !hidden })}
        onClose={() => setAsked(false)}
      />
    </div>
  )
}
