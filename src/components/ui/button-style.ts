// Shared by Button and ButtonLink. Not in Button.tsx: a server component cannot read values from a client file.
export const BUTTON =
  'inline-flex select-none min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border px-5 py-2 text-base font-bold print:hidden'

export const VARIANTS = {
  primary: 'border-primary bg-primary text-on-primary hover:bg-primary-strong',
  secondary: 'border-field-border bg-surface text-ink hover:bg-tint',
  danger: 'border-danger bg-danger text-on-primary hover:bg-danger-strong',
}
