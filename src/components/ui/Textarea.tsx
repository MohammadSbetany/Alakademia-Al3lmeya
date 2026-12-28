import { useId, type ReactNode, type Ref, type TextareaHTMLAttributes } from 'react'
import { messages } from '@/lib/i18n'
import { ErrorMessage } from './ErrorMessage'

type Props = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: ReactNode
  error?: string
  ref?: Ref<HTMLTextAreaElement>
}

/** A field for a text with line breaks. It grows with what is typed, where the browser can do that */
export function Textarea({ label, error, id, required, className = '', ...props }: Props) {
  const generatedId = useId()
  const fieldId = id ?? generatedId
  const errorId = `${fieldId}-error`
  const describedBy = [props['aria-describedby'], error && errorId].filter(Boolean).join(' ')

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={fieldId} className="font-bold">
        {label}
        {required && <span className="text-sm font-normal text-muted"> ({messages.ui.required})</span>}
      </label>
      <textarea
        rows={2}
        {...props}
        id={fieldId}
        aria-required={required || undefined}
        aria-invalid={error ? true : props['aria-invalid']}
        aria-describedby={describedBy || undefined}
        className={`field-sizing-content min-h-20 w-full min-w-0 rounded-lg border bg-surface px-3 py-2 text-base ${
          error ? 'border-2 border-danger' : 'border-field-border'
        } ${className}`}
      />
      <ErrorMessage id={errorId}>{error}</ErrorMessage>
    </div>
  )
}
