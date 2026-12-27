'use client'

import { useState } from 'react'
import { addNewQuestionAction } from '@/app/actions/exam-questions'
import { QuestionForm } from '@/components/question-bank/QuestionForm'
import { Button } from '@/components/ui/Button'
import { newId } from '@/components/ui/new-id'
import { useFocusBack } from '@/components/ui/use-focus-back'
import { fillText, messages } from '@/lib/i18n'

/** 8.5: into the bank and into the exam in one change */
export function NewExamQuestion({ examId, bankPath }: { examId: string; /** The bank of the subject */ bankPath: string }) {
  /** The ID of the question in the open form (AS 20.9) */
  const [id, setId] = useState<string | null>(null)
  const [added, setAdded] = useState<number | null>(null)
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
            setAdded(null)
            setId(newId())
          }}
        >
          {messages.questionBank.action.add}
        </Button>
        <p role="status" className="font-bold">
          {added === null ? '' : fillText(messages.examsNew.added, { count: added })}
        </p>
      </div>
    )
  }

  return (
    <QuestionForm
      send={({ content, addAnyway, confirmed }) => addNewQuestionAction({ examId, id, content, addAnyway, confirmed })}
      onSaved={(data) => {
        close()
        setAdded(data.added)
      }}
      onCancel={close}
      questionHref={(questionId) => `${bankPath}/questions/${questionId}`}
    />
  )
}
