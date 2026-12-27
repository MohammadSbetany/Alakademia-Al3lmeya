import { useRouter } from 'next/navigation'
import { useChange } from '@/components/academics/use-change'
import type { Outcome } from '@/lib/academics/change'

/** useChange for the actions of the books, whose input has no warnings to confirm */
export function useBookChange<I extends object, T>(
  action: (input: I) => Promise<Outcome<T>>,
  onSaved: (data: T) => void,
  onRefused: () => void = () => {}
) {
  const router = useRouter()
  return useChange<I, T>(async ({ confirmed: _, ...input }) => {
    const outcome = await action(input as unknown as I)
    if (!outcome.success) {
      onRefused()
      // 13.6 and 13.7: the page shows the new data, and still offers the uploaded file
      if ('error' in outcome && outcome.error === 'academics.staleData') router.refresh()
    }
    return outcome
  }, onSaved)
}
