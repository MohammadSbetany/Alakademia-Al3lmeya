import { fillText, messages } from '@/lib/i18n'

const texts = messages.academics

/** The current teachers of an offering, with a note when nobody can teach it */
export function TeacherNames({ teachers }: { teachers: { name: string; active: boolean }[] }) {
  if (teachers.length === 0) return <span className="text-sm font-bold text-danger">{texts.note.noTeacher}</span>
  const names = teachers.map((t) => (t.active ? t.name : `${t.name} (${texts.inactive})`))

  return (
    <>
      <span className="text-sm">
        {fillText(texts.pages.teachers, { names: names.join(messages.ui.listSeparator) })}
      </span>
      {teachers.every((t) => !t.active) && (
        <span className="text-sm font-bold text-danger">{texts.note.noActiveTeacher}</span>
      )}
    </>
  )
}
