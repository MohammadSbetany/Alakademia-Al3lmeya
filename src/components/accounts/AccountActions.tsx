'use client'

import { unstable_rethrow, useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { deactivateAccount, reactivateAccount, resetLogin } from '@/app/actions/account-management'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import type { Account, AccountResult } from '@/lib/accounts'
import { getMessage, messages } from '@/lib/i18n'
import { ActivationCodeNotice } from './ActivationCodeNotice'

const texts = messages.accounts

type Change = 'deactivate' | 'reactivate' | 'reset'
type Props = {
  account: Account
  /** The account of the admin who looks at the list. Nobody can deactivate their own account. */
  isOwn: boolean
  onSaved: (message: string) => void
}

/** The buttons of one account. Nothing is sent before admin confirms it in the dialog. */
export function AccountActions({ account, isOwn, onSaved }: Props) {
  const [change, setChange] = useState<Change | null>(null)
  const [error, setError] = useState<string>()
  const [code, setCode] = useState<string>()
  const [pending, startTransition] = useTransition()
  const router = useRouter()

  function open(next: Change) {
    setError(undefined)
    setChange(next)
  }

  function confirm() {
    if (!change) return
    startTransition(async () => {
      if (change === 'reset') {
        const result = await send(() => resetLogin(account.id))
        if (result.success) setCode(result.data.code)
        else setError(getMessage(result.error))
        return
      }
      const save = change === 'deactivate' ? deactivateAccount : reactivateAccount
      const result = await send(() => save(account.id))
      if (!result.success) {
        setError(getMessage(result.error))
        return
      }
      setChange(null)
      onSaved(`${texts[change].done} ${account.fullName}`)
    })
  }

  function close() {
    setChange(null)
    setCode(undefined)
    // The own session has ended with the reset, so this goes to the login page
    if (code && isOwn) router.refresh()
  }

  const button = (name: Change) => (
    <Button variant="secondary" aria-label={`${texts[name].open}: ${account.fullName}`} onClick={() => open(name)}>
      {texts[name].open}
    </Button>
  )

  return (
    <div className="flex flex-wrap gap-3">
      <ButtonLink
        href={`/admin/accounts/${account.id}/edit`}
        variant="secondary"
        label={`${texts.edit.open}: ${account.fullName}`}
      >
        {texts.edit.open}
      </ButtonLink>
      {account.active && button('reset')}
      {account.active ? !isOwn && button('deactivate') : button('reactivate')}
      {change && (
        <ConfirmDialog
          open
          title={`${texts[change].title} ${account.fullName}`}
          description={change === 'reset' && isOwn ? texts.reset.ownText : texts[change].text}
          confirmLabel={texts[change].open}
          danger={change !== 'reactivate'}
          pending={pending}
          error={error}
          onConfirm={confirm}
          result={code && <ActivationCodeNotice label={texts.code.renewed} code={code} />}
          onClose={close}
        />
      )}
    </div>
  )
}

// Without a connection there is no answer. The dialog stays open, so admin can try again.
async function send<T>(action: () => Promise<AccountResult<T>>): Promise<AccountResult<T>> {
  try {
    return await action()
  } catch (error) {
    unstable_rethrow(error) // A redirect, for example to the login page
    return { success: false, error: 'auth.busy' }
  }
}
