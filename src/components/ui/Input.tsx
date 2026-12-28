import { useId, type InputHTMLAttributes, type Ref } from 'react'
import { messages } from '@/lib/i18n'
import { ErrorMessage } from './ErrorMessage'

// Fields for numbers: typed left to right, with a number keyboard on phones.
// Never type="number", which drops leading zeros.
const KINDS = {
  phone: { type: 'tel', inputMode: 'tel', autoComplete: 'tel' },
  idNumber: { type: 'text', inputMode: 'numeric', autoComplete: 'off', autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false },
} as const

type Props = InputHTMLAttributes<HTMLInputElement> & {
  label: string
  /** A short rule that is shown before there is an error */
  hint?: string
  error?: string
  kind?: keyof typeof KINDS
  ref?: Ref<HTMLInputElement>
}

export function Input({ label, hint, error, kind, id, required, className = '', ...props }: Props) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  const hintId = `${inputId}-hint`
  const errorId = `${inputId}-error`
  const describedBy = [props['aria-describedby'], hint && hintId, error && errorId].filter(Boolean).join(' ')

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={inputId} className="font-bold">
        {label}
        {required && <span className="text-sm font-normal text-muted"> ({messages.ui.required})</span>}
      </label>
      {hint && (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      )}
      {/* aria-required, not `required`: the browser's own popup may not be in Arabic */}
      <input
        {...(kind && { dir: 'ltr', ...KINDS[kind] })}
        // Safari would show 2026/12/28 for 28/12/2026
        {...((props.type === 'date' || props.type === 'time') && { dir: 'ltr' })}
        {...props}
        id={inputId}
        aria-required={required || undefined}
        aria-invalid={error ? true : props['aria-invalid']}
        aria-describedby={describedBy || undefined}
        className={`min-h-11 w-full min-w-0 rounded-lg border bg-surface px-3 py-2 text-base disabled:cursor-not-allowed disabled:bg-disabled disabled:text-on-disabled ${
          error ? 'border-2 border-danger' : 'border-field-border'
        } ${kind ? 'text-end' : ''} ${className}`}
      />
      <ErrorMessage id={errorId}>{error}</ErrorMessage>
    </div>
  )
}
