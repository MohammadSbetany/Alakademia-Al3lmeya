import type { ClassSummary } from '@/lib/academics'
import { leftToRight, messages } from '@/lib/i18n'

/** The study year and the academic year, to show beside a class wherever admin sees or chooses one (4.6) */
export function ClassPeriod({ studyYear, year }: Pick<ClassSummary, 'studyYear' | 'year'>) {
  return (
    <>
      {messages.academics.studyYear[studyYear]} · <bdi dir="ltr" className="whitespace-nowrap">
        {year.name}
      </bdi>
    </>
  )
}

export function ClassName({ of }: { of: ClassSummary }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="font-bold">{of.name}</span>
      <span className="text-sm text-muted">
        <ClassPeriod {...of} />
      </span>
    </span>
  )
}

/** For an <option>, which can hold only text */
export const classText = ({ name, studyYear, year }: ClassSummary) =>
  [name, messages.academics.studyYear[studyYear], leftToRight(year.name)].join(messages.ui.listSeparator)
