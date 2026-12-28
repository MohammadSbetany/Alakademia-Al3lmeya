import type { ReactNode } from 'react'
import { WarningDialog } from '@/components/academics/WarningDialog'
import type { WarningCode, WarningGroup } from '@/lib/academics'
import { messages } from '@/lib/i18n'
import { normalizePhoneNumber } from '@/lib/security/normalize'

type Props = {
  warning: { groups: WarningGroup[]; pending: boolean; onConfirm: () => void; onBack: () => void }
  /** As typed. The ID number is not shown here: a page shows only its last characters */
  phoneNumber?: string
  /** In place of the phone number, for the warnings of many accounts */
  children?: ReactNode
}

/** W57 to W59, all in one dialog. It shows how the phone number is saved, because the person must type the same number at the login */
export function NumberWarnings({ warning, phoneNumber = '', children }: Props) {
  const has = (wanted: WarningCode) => warning.groups.some(({ warnings }) => warnings.some(({ code }) => code === wanted))
  return (
    <WarningDialog
      {...warning}
      confirmLabel={has('W59') ? messages.accounts.create.admin : undefined}
      details={
        children ?? (has('W57') && (
          <p>
            {messages.accounts.savedPhone} <bdi dir="ltr" className="font-bold">{normalizePhoneNumber(phoneNumber)}</bdi>
          </p>
        ))
      }
    />
  )
}
