import { formatDate } from '@/lib/i18n'

/** A day, written YYYY-MM-DD, in Arabic. Midnight UTC is the same day in Hebron */
export const dayText = (day: string) => formatDate(new Date(`${day}T00:00:00Z`))

export function DateRange({ from, to }: { from: string; to: string }) {
  return (
    <>
      {dayText(from)} – {dayText(to)}
    </>
  )
}
