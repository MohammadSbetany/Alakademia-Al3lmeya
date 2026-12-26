'use client'

import { activateAccount } from '@/app/actions/auth'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { checkCode, checkIdentity, checkNewPassword, type FieldErrors } from '@/lib/auth/form-rules'
import { getMessage, messages } from '@/lib/i18n'
import { textOf, useAuthForm } from './use-auth-form'

function findMistakes(form: FormData): FieldErrors {
  return {
    ...checkIdentity({ phoneNumber: textOf(form, 'phoneNumber'), idNumber: textOf(form, 'idNumber') }),
    ...checkCode(textOf(form, 'code')),
    ...checkNewPassword({
      password: textOf(form, 'password'),
      passwordConfirmation: textOf(form, 'passwordConfirmation'),
    }),
  }
}

export function ActivationForm() {
  const { form, kept, fieldErrors, formError } = useAuthForm(activateAccount, findMistakes)
  const errorOf = (field: keyof FieldErrors) => fieldErrors[field] && getMessage(fieldErrors[field])
  const { fields } = messages

  return (
    <form {...form} className="flex flex-col gap-5">
      <Input
        name="phoneNumber"
        kind="phone"
        label={fields.phoneNumber}
        required
        defaultValue={kept.phoneNumber}
        error={errorOf('phoneNumber')}
      />
      <Input
        name="idNumber"
        kind="idNumber"
        label={fields.idNumber}
        required
        defaultValue={kept.idNumber}
        error={errorOf('idNumber')}
      />
      <Input name="code" kind="activationCode" label={fields.code} required error={errorOf('code')} />
      <Input
        name="password"
        type="password"
        autoComplete="new-password"
        label={fields.newPassword}
        hint={messages.activate.passwordHint}
        required
        error={errorOf('password')}
      />
      <Input
        name="passwordConfirmation"
        type="password"
        autoComplete="new-password"
        label={fields.passwordConfirmation}
        required
        error={errorOf('passwordConfirmation')}
      />
      <ErrorMessage>{formError && getMessage(formError)}</ErrorMessage>
      <Button type="submit">{messages.activate.submit}</Button>
    </form>
  )
}
