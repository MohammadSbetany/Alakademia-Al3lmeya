import { useId, type SelectHTMLAttributes } from 'react'
import { messages } from '@/lib/i18n'
import { ErrorMessage } from './ErrorMessage'
import { Icon } from './Icon'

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
      {/* With the look of the browser, Safari ignores the height. So the field has its own look and arrow */}
      <div className="relative">
        {/* aria-required, not `required`: the browser's own popup may not be in Arabic */}
        <select
          {...props}
          id={selectId}
          aria-required={required || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={`peer min-h-11 w-full min-w-0 appearance-none rounded-lg border bg-surface py-2 ps-3 pe-10 text-base disabled:cursor-not-allowed disabled:bg-disabled disabled:text-on-disabled ${
            error ? 'border-2 border-danger' : 'border-field-border'
          } ${className}`}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <Icon name="down" className="pointer-events-none absolute inset-y-0 end-3 my-auto size-5 peer-disabled:text-on-disabled" />
      </div>
      <ErrorMessage id={errorId}>{error}</ErrorMessage>
    </div>
  )
}
