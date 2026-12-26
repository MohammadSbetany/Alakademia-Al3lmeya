import { messages } from '@/lib/i18n'

/** The code is only in the memory of the open page: it is gone after a refresh */
export function ActivationCodeNotice({ label, code }: { label: string; code: string }) {
  return (
    <div className="flex flex-col gap-2">
      <p>
        {label}{' '}
        <bdi dir="ltr" className="select-all text-2xl font-bold tracking-widest">
          {code}
        </bdi>
      </p>
      <p>{messages.accounts.code.once}</p>
    </div>
  )
}
