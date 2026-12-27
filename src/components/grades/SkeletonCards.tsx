import { messages } from '@/lib/i18n'

/** Cards in the place of a list that is being calculated (design 11.5) */
export function SkeletonCards() {
  return (
    <div role="status" className="flex flex-col gap-3">
      <span className="sr-only">{messages.ui.pending}</span>
      {[1, 2, 3].map((card) => (
        <div key={card} aria-hidden="true" className="h-40 animate-pulse rounded-xl border border-line bg-surface motion-reduce:animate-none" />
      ))}
    </div>
  )
}
