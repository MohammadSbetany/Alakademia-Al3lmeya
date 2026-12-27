const TONES = {
  positive: 'border-primary bg-tint text-primary-strong',
  neutral: 'border-field-border bg-disabled text-on-disabled',
}

/** Always with text, so the status does not depend on color alone */
export function StatusBadge({ tone, children }: { tone: keyof typeof TONES; children: string }) {
  return (
    <span className={`inline-block shrink-0 rounded-full border px-3 text-sm font-bold ${TONES[tone]}`}>
      {children}
    </span>
  )
}
