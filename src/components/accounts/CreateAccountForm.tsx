'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { createAccount } from '@/app/actions/account-management'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { IdNumberInput } from '@/components/ui/IdNumberInput'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { checkSingleAccount, NEW_ACCOUNT_ROLES } from '@/lib/accounts/form-rules'
import { messages } from '@/lib/i18n'
import { NumberWarnings } from './NumberWarnings'
import { useAccountForm } from './use-account-form'

const texts = messages.accounts
// The role cannot be changed later, so admin must choose it
export const ROLE_OPTIONS = [
  { value: '', label: texts.create.chooseRole },
  ...NEW_ACCOUNT_ROLES.map((role) => ({ value: role, label: messages.roles[role] })),
]
// Only in the form for one account (4.11)
const WITH_ADMIN = [...ROLE_OPTIONS, { value: 'ADMIN', label: messages.roles.ADMIN }]

export function CreateAccountForm() {
  const [round, setRound] = useState(0)
  // A new key gives an empty form
  return <Form key={round} onAnother={() => setRound(round + 1)} />
}

function Form({ onAnother }: { onAnother: () => void }) {
  const { form, kept, errorOf, formError, saved, warning } = useAccountForm(createAccount, checkSingleAccount)
  if (saved) return <Created {...saved} onAnother={onAnother} />

  return (
    <form {...form} className="flex flex-col gap-5">
      <Input
        name="fullName"
        label={texts.fullName}
        required
        autoComplete="off"
        defaultValue={kept?.fullName}
        error={errorOf('fullName')}
      />
      <Input
        name="phoneNumber"
        kind="phone"
        autoComplete="off"
        label={messages.fields.phoneNumber}
        required
        defaultValue={kept?.phoneNumber}
        error={errorOf('phoneNumber')}
      />
      <IdNumberInput
        name="idNumber"
        label={messages.fields.idNumber}
        required
        defaultValue={kept?.idNumber}
        error={errorOf('idNumber')}
      />
      <Select
        // A <select> does not follow a new defaultValue
        key={kept?.role}
        name="role"
        label={texts.role}
        required
        options={WITH_ADMIN}
        defaultValue={kept?.role}
        error={errorOf('role')}
      />
      <ErrorMessage>{formError}</ErrorMessage>
      <Button type="submit" className="sm:self-start">{texts.create.title}</Button>
      <NumberWarnings warning={warning} phoneNumber={kept?.phoneNumber} />
    </form>
  )
}

function Created({ fullName, onAnother }: { fullName: string; onAnother: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  // The form is gone, so move to what replaced it, in the same moment. A screen reader reads it then.
  useLayoutEffect(() => ref.current?.focus(), [])

  return (
    <div className="flex flex-col gap-5">
      <div ref={ref} tabIndex={-1} className="flex flex-col gap-2 rounded-xl border border-primary bg-tint p-5">
        <h2 className="text-lg font-bold">
          {texts.create.done} {fullName}
        </h2>
        <p>{texts.create.canLogIn}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button onClick={onAnother}>{texts.create.another}</Button>
        <ButtonLink href="/admin/accounts" variant="secondary">
          {texts.toList}
        </ButtonLink>
      </div>
    </div>
  )
}
