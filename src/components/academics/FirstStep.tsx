import { ButtonLink } from '@/components/ui/ButtonLink'
import { db } from '@/lib/db'
import { findSetupStep } from '@/lib/db/queries/academic-lists'
import { messages } from '@/lib/i18n'

const hint = messages.emptyHint
const texts = messages.academics

const STEPS = {
  year: { text: hint.startYear, href: '/admin/academic-years', link: texts.new.academicYears },
  subjects: { text: hint.startSubjects, href: '/admin/subjects', link: texts.new.subjects },
  class: { text: hint.startClass, href: '/admin/classes/create', link: texts.pages.createClass },
  teachers: { text: hint.startTeachers, href: '/admin/accounts/create', link: messages.accounts.create.title },
  students: { text: hint.startStudents, href: '/admin/accounts/create', link: messages.accounts.create.title },
}

/** Only on the first days of the site: the next step of a new academy. The page has checked that the user is an admin */
export async function FirstStep() {
  const step = await findSetupStep(db)
  if (!step) return null
  const { text, href, link } = STEPS[step]
  return (
    <section className="flex flex-col items-start gap-3 rounded-xl border border-primary bg-tint p-4">
      <h2 className="text-lg font-bold">{hint.start}</h2>
      <p>{text}</p>
      <ButtonLink href={href}>{link}</ButtonLink>
    </section>
  )
}
