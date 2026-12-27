import { useId, type SelectHTMLAttributes } from 'react'
import { messages } from '@/lib/i18n'
import { ErrorMessage } from './ErrorMessage'

type Props = SelectHTMLAttributes<HTMLSelectElement> & {
  label: string
  error?: string
  options: readonly { value: string; label: string }[]
}

export function Select({ label, error, options, id, required, className = '', ...props }: Props) {
  const generatedId = useId()
  const selectId = id ?? generatedId
  const errorId = `${selectId}-error`
  const describedBy = [props['aria-describedby'], error && errorId].filter(Boolean).join(' ')

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={selectId} className="font-bold">
        {label}
        {required && <span className="text-sm font-normal text-muted"> ({messages.ui.required})</span>}
      </label>
      {/* aria-required, not `required`: the browser's own popup may not be in Arabic */}
      <select
        {...props}
        id={selectId}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        className={`min-h-11 w-full min-w-0 rounded-lg border bg-surface px-3 py-2 text-base disabled:cursor-not-allowed disabled:bg-disabled disabled:text-on-disabled ${
          error ? 'border-2 border-danger' : 'border-field-border'
        } ${className}`}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ErrorMessage id={errorId}>{error}</ErrorMessage>
    </div>
  )
}
