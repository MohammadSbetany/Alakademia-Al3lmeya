'use client'

import { loginUser } from '@/app/actions/auth'
import { Button } from '@/components/ui/Button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { checkIdentity, type FieldErrors } from '@/lib/auth/form-rules'
import { getMessage, messages } from '@/lib/i18n'
import { textOf, useAuthForm } from './use-auth-form'

function findMistakes(form: FormData): FieldErrors {
  return {
    ...checkIdentity({ phoneNumber: textOf(form, 'phoneNumber'), idNumber: textOf(form, 'idNumber') }),
    // An empty password would use one of the 5 attempts
    ...(textOf(form, 'password') === '' && { password: 'ui.fieldRequired' as const }),
  }
}

/** `notice` is shown until the form is sent, for example that the session has expired */
export function LoginForm({ notice }: { notice?: string }) {
  const { form, sent, kept, fieldErrors, formError } = useAuthForm(loginUser, findMistakes)
  const errorOf = (field: keyof FieldErrors) => fieldErrors[field] && getMessage(fieldErrors[field])
  const { fields } = messages

  return (
    <form {...form} className="flex flex-col gap-5">
      {!sent && <ErrorMessage>{notice}</ErrorMessage>}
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
      <Input
        name="password"
        type="password"
        autoComplete="current-password"
        label={fields.password}
        required
        error={errorOf('password')}
      />
      <label className="flex min-h-11 cursor-pointer items-center gap-3 self-start pe-3">
        <input
          type="checkbox"
          name="rememberMe"
          defaultChecked={kept.rememberMe}
          className="size-5 shrink-0 accent-primary"
        />
        {messages.login.rememberMe}
      </label>
      <ErrorMessage>{formError && getMessage(formError)}</ErrorMessage>
      <Button type="submit">{messages.login.submit}</Button>
    </form>
  )
}
