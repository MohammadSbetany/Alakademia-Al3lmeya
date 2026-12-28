import { useId, type ReactNode } from 'react'

/** One part of a main page, with its title */
export function DashboardSection({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3">
      <h2 id={id} className="text-xl font-bold">{title}</h2>
      {children}
    </section>
  )
}
