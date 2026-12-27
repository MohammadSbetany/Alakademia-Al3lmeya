// Only in the prototype. The site has it in components/academics (AS 4.6)
import { messages } from '@/lib/i18n'
export function ClassName({ of }: { of: { name: string; studyYear: number; year: string } }) {
  return <span className="flex min-w-0 flex-col"><span className="font-bold">{of.name}</span>
    <span className="text-sm text-muted">{messages.academics.studyYear[of.studyYear as 1]} · <bdi dir="ltr" className="whitespace-nowrap">{of.year}</bdi></span></span>
}
