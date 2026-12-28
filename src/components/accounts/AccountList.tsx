'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { TextLink } from '@/components/ui/TextLink'
import type { Account } from '@/lib/accounts'
import { leftToRight, messages } from '@/lib/i18n'
import { AccountActions } from './AccountActions'
import { AccountChange, type Change } from './AccountChange'

const texts = messages.accounts
const CELL = 'p-3 text-start'

/** `ownId` is the admin who looks at the list. Cards on a phone, a table on a computer (19.9) */
export function AccountList({ accounts, ownId }: { accounts: Account[]; ownId: string }) {
  // Here and not beside the account, because a filter can hide the account after the change
  const [notice, setNotice] = useState<{ text: string } | null>(null)
  const noticeRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (notice) noticeRef.current?.focus()
  }, [notice])
  // Here too: a turned tablet changes between the cards and the table while the dialog is open
  const [asked, setAsked] = useState<{ id: string; name: string; change: Change } | null>(null)

  /** Two people can have the same name. Then the buttons and dialogs also say the end of the ID number, as the list shows it */
  const nameOf = ({ fullName, maskedIdNumber }: Account) =>
    accounts.filter((other) => other.fullName === fullName).length > 1 ? `${fullName} ${leftToRight(maskedIdNumber)}` : fullName

  const status = ({ active }: Account) => (
    <StatusBadge tone={active ? 'positive' : 'neutral'}>{active ? texts.active : texts.inactive}</StatusBadge>
  )
  const record = (account: Account) => (
    <TextLink href={`/admin/students/${account.id}`} label={`${messages.academics.pages.record}: ${nameOf(account)}`}>{messages.academics.pages.record}</TextLink>
  )
  const actions = (account: Account) => (
    <AccountActions
      account={account}
      name={nameOf(account)}
      isOwn={account.id === ownId}
      onAsk={(change) => setAsked({ id: account.id, name: nameOf(account), change })}
    />
  )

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
      <ul className="flex flex-col gap-3 lg:hidden">
        {accounts.map((account) => (
          <li
            key={account.id}
            className={`flex flex-col gap-3 rounded-xl border border-line p-4 ${account.active ? 'bg-surface' : 'bg-disabled'}`}
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="min-w-0 text-lg font-bold">{account.fullName}</h2>
              {status(account)}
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
            {account.role === 'STUDENT' && <div className="-ms-3">{record(account)}</div>}
            {actions(account)}
          </li>
        ))}
      </ul>
      {accounts.length > 0 && (
        <div className="hidden overflow-x-auto rounded-xl border border-line bg-surface lg:block">
          <table aria-label={texts.title} className="w-full border-collapse">
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className={CELL}>{texts.fullName}</th>
                <th scope="col" className={CELL}>{texts.role}</th>
                <th scope="col" className={CELL}>{messages.fields.phoneNumber}</th>
                <th scope="col" className={CELL}>{messages.fields.idNumber}</th>
                <th scope="col" className={CELL}>{texts.status}</th>
                <th scope="col" className={CELL}>{texts.list.actions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {accounts.map((account) => (
                <tr key={account.id} className={account.active ? undefined : 'bg-disabled'}>
                  <th scope="row" className={`${CELL} wrap-anywhere`}>{account.fullName}</th>
                  <td className={CELL}>{messages.roles[account.role]}</td>
                  <td className={CELL}><bdi dir="ltr">{account.phoneNumber}</bdi></td>
                  <td className={CELL}><bdi dir="ltr">{account.maskedIdNumber}</bdi></td>
                  <td className={`${CELL} whitespace-nowrap`}>{status(account)}</td>
                  <td className={CELL}>
                    {/* The buttons of all rows stand below each other, with or without the link */}
                    <div className="flex items-center gap-1 whitespace-nowrap">
                      {actions(account)}
                      {account.role === 'STUDENT' && record(account)}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {asked && (
        <AccountChange {...asked} onSaved={(text) => setNotice({ text })} onClose={() => setAsked(null)} />
      )}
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
