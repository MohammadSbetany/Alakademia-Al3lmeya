import type { ShownRecitation } from '@/lib/db/queries/grade-pages'
import { messages } from '@/lib/i18n'

const texts = messages.semesterRecitation

/** The result of the semester recitation in few words, beside the word that says what it is */
export function RecitationText({ of }: { of: ShownRecitation }) {
  if (of.state !== 'RECORDED') return of.state === 'MISSING' ? texts.none : texts.noMainClass
  return (
    <>
      {texts[of.result]} <bdi dir="rtl" className="text-muted">({of.hizb.join(messages.ui.listSeparator)})</bdi>
    </>
  )
}
