'use client'

import { useState } from 'react'
import { createQuestionAction } from '@/app/actions/question-bank'
import { Button } from '@/components/ui/Button'
import { useFocusBack } from '@/components/ui/use-focus-back'
import { messages } from '@/lib/i18n'
import { QuestionForm } from './QuestionForm'

/** `newId` makes a request that is sent twice save one question (AS 20.9) */
export function AddQuestion({ base, subjectId, newId }: { base: string; subjectId: string; newId: string }) {
  /** The ID of the question in the open form */
  const [id, setId] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const { ref, back } = useFocusBack(id !== null)
  const close = () => {
    back()
    setId(null)
  }

  if (id === null) {
    return (
      <div className="flex flex-col items-start gap-2">
        <Button
          ref={ref}
          onClick={() => {
            setSaved(false)
            setId(newId)
          }}
        >
          {messages.questionBank.action.add}
        </Button>
        <p role="status" className="font-bold">
          {saved ? messages.questionBankNew.saved : ''}
        </p>
      </div>
    )
  }

  return (
    <QuestionForm
      send={({ content, addAnyway }) => createQuestionAction({ id, subjectId, content, addAnyway })}
      onSaved={() => {
        close()
        setSaved(true)
      }}
      onCancel={close}
      questionHref={(questionId) => `${base}/${subjectId}/questions/${questionId}`}
    />
  )
}
