type Props = {
  id?: string
  /** The Arabic text; nothing is shown without it */
  children?: string
}

export function ErrorMessage({ id, children }: Props) {
  if (!children) return null

  return (
    <p id={id} role="alert" className="flex items-start gap-2 text-sm text-danger">
      {/* An icon, so the error does not depend on color alone */}
      <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="mt-1 size-4 shrink-0">
        <path d="M10 1a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM9 5h2v6H9V5Zm0 8h2v2H9v-2Z" />
      </svg>
      <span>{children}</span>
    </p>
  )
}
