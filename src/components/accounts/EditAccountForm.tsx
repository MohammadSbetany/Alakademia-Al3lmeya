'use client'

import { editAccount } from '@/app/actions/account-management'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { IdNumberInput } from '@/components/ui/IdNumberInput'
import { Input } from '@/components/ui/Input'
import type { Account } from '@/lib/accounts'
import { checkAccountChanges } from '@/lib/accounts/form-rules'
import { messages } from '@/lib/i18n'
import { NumberWarnings } from './NumberWarnings'
import { useAccountForm } from './use-account-form'

const texts = messages.accounts

type Props = { account: Pick<Account, 'id' | 'fullName' | 'phoneNumber' | 'maskedIdNumber'> }

export function EditAccountForm({ account }: Props) {
  const { form, kept, errorOf, formError, isSaved, warning } = useAccountForm(editAccount, checkAccountChanges)

  return (
    <form {...form} className="flex flex-col gap-5">
      <input type="hidden" name="id" value={account.id} />
      <input type="hidden" name="shownName" value={account.fullName} />
      <input type="hidden" name="shownPhone" value={account.phoneNumber} />
      <Input
        name="fullName"
        label={texts.fullName}
        required
        autoComplete="off"
        defaultValue={kept?.fullName ?? account.fullName}
        error={errorOf('fullName')}
      />
      <Input
        name="phoneNumber"
        kind="phone"
        autoComplete="off"
        label={messages.fields.phoneNumber}
        required
        defaultValue={kept?.phoneNumber ?? account.phoneNumber}
        error={errorOf('phoneNumber')}
      />
      <p>
        {texts.edit.currentIdNumber} <bdi dir="ltr">{account.maskedIdNumber}</bdi>
      </p>
      <IdNumberInput
        name="idNumber"
        label={texts.edit.newIdNumber}
        hint={texts.edit.newIdNumberHint}
        defaultValue={kept?.idNumber}
        error={errorOf('idNumber')}
      />
      <ErrorMessage>{formError}</ErrorMessage>
      <Button type="submit" className="sm:self-start">{texts.edit.submit}</Button>
      <NumberWarnings warning={warning} phoneNumber={kept?.phoneNumber} />
      <p role="status" className="font-bold text-primary">
        {isSaved && texts.edit.saved}
      </p>
    </form>
  )
}
