import { messages } from '@/lib/i18n'

type Props = { name: string; active: boolean; idLast4?: string }

export function TeacherName({ name, active, idLast4 }: Props) {
  return (
    <span className="font-bold">
      {name}
      {idLast4 && (
        <bdi dir="ltr" className="ms-2 text-sm font-normal text-muted">
          ****{idLast4}
        </bdi>
      )}
      {!active && <span className="ms-2 text-sm font-normal text-muted">({messages.academics.inactive})</span>}
    </span>
  )
}
