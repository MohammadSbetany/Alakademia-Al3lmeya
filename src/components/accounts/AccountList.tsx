'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { TextLink } from '@/components/ui/TextLink'
import type { Account } from '@/lib/accounts'
import { leftToRight, messages } from '@/lib/i18n'
import { AccountActions } from './AccountActions'

const texts = messages.accounts

/** `ownId` is the admin who looks at the list */
export function AccountList({ accounts, ownId }: { accounts: Account[]; ownId: string }) {
  // Here and not beside the account, because a filter can hide the account after the change
  const [notice, setNotice] = useState<{ text: string } | null>(null)
  const noticeRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (notice) noticeRef.current?.focus()
  }, [notice])

  /** Two people can have the same name. Then the buttons and dialogs also say the end of the ID number, as the list shows it */
  const nameOf = ({ fullName, maskedIdNumber }: Account) =>
    accounts.filter((other) => other.fullName === fullName).length > 1 ? `${fullName} ${leftToRight(maskedIdNumber)}` : fullName

  return (
    <div className="flex flex-col gap-3">
      {notice && (
        <p
          ref={noticeRef}
          tabIndex={-1}
          role="status"
          className="rounded-xl border border-primary bg-tint px-5 py-3 font-bold"
        >
          {notice.text}
        </p>
      )}
      {accounts.length === 0 && (
        <p className="rounded-xl border border-line bg-surface p-5">{texts.list.empty}</p>
      )}
      <ul className="flex flex-col gap-3">
        {accounts.map((account) => (
          <li
            key={account.id}
            className={`flex flex-col gap-3 rounded-xl border border-line p-4 lg:flex-row lg:flex-wrap lg:items-center ${account.active ? 'bg-surface' : 'bg-disabled'}`}
          >
            <div className="flex items-start justify-between gap-3 lg:basis-full">
              <h2 className="min-w-0 text-lg font-bold">{account.fullName}</h2>
              <StatusBadge tone={account.active ? 'positive' : 'neutral'}>
                {account.active ? texts.active : texts.inactive}
              </StatusBadge>
            </div>
            <dl className="grid gap-x-8 gap-y-1 sm:grid-cols-3 lg:flex-1 lg:grid-cols-[7rem_13rem_auto]">
              <Detail name={texts.role}>{messages.roles[account.role]}</Detail>
              <Detail name={messages.fields.phoneNumber}>
                <bdi dir="ltr">{account.phoneNumber}</bdi>
              </Detail>
              <Detail name={messages.fields.idNumber}>
                <bdi dir="ltr">{account.maskedIdNumber}</bdi>
              </Detail>
            </dl>
            {account.role === 'STUDENT' && (
              <div className="-ms-3">
                <TextLink href={`/admin/students/${account.id}`} label={`${messages.academics.pages.record}: ${nameOf(account)}`}>{messages.academics.pages.record}</TextLink>
              </div>
            )}
            <AccountActions
              account={account}
              name={nameOf(account)}
              isOwn={account.id === ownId}
              onSaved={(text) => setNotice({ text })}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}

function Detail({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="text-muted">{name}:</dt>
      <dd>{children}</dd>
    </div>
  )
}
