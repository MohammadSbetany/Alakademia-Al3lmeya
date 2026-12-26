import { StatusBadge } from '@/components/ui/StatusBadge'
import type { Account } from '@/lib/accounts'
import { messages } from '@/lib/i18n'

const texts = messages.accounts

export function AccountList({ accounts }: { accounts: Account[] }) {
  if (accounts.length === 0) {
    return <p className="rounded-xl border border-line bg-surface p-5">{texts.list.empty}</p>
  }
  return (
    <ul className="flex flex-col gap-3">
      {accounts.map((account) => (
        <li
          key={account.id}
          className={`flex flex-col gap-3 rounded-xl border border-line p-4 ${account.active ? 'bg-surface' : 'bg-disabled'}`}
        >
          <div className="flex items-start justify-between gap-3">
            <h2 className="min-w-0 text-lg font-bold">{account.fullName}</h2>
            <StatusBadge tone={account.active ? 'positive' : 'neutral'}>
              {account.active ? texts.active : texts.inactive}
            </StatusBadge>
          </div>
          <dl className="grid gap-x-8 gap-y-1 sm:grid-cols-3">
            <Detail name={texts.role}>{messages.roles[account.role]}</Detail>
            <Detail name={messages.fields.phoneNumber}>
              <bdi dir="ltr">{account.phoneNumber}</bdi>
            </Detail>
            <Detail name={messages.fields.idNumber}>
              <bdi dir="ltr">{account.maskedIdNumber}</bdi>
            </Detail>
          </dl>
        </li>
      ))}
    </ul>
  )
}

function Detail({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="text-muted">{name}:</dt>
      <dd>{children}</dd>
    </div>
  )
}
