import { TextLink } from '@/components/ui/TextLink'
import { messages } from '@/lib/i18n'

/** 6.1: every step of an import shows the subject */
export function ImportHeader({ subject, title }: { subject: { id: string; name: string }; title: string }) {
  return (
    <div>
      <div className="-ms-3">
        <TextLink href={`/admin/question-bank/${subject.id}`}>{messages.questionBankNew.toBank}</TextLink>
      </div>
      <h1 className="text-2xl font-bold">{title}</h1>
      <p className="wrap-anywhere text-muted">{subject.name}</p>
    </div>
  )
}
