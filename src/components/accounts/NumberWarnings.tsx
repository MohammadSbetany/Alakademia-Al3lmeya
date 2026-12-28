import type { ReactNode } from 'react'
import { WarningDialog } from '@/components/academics/WarningDialog'
import type { WarningGroup } from '@/lib/academics'
import { messages } from '@/lib/i18n'
import { normalizePhoneNumber } from '@/lib/security/normalize'

type Props = {
  warning: { groups: WarningGroup[]; pending: boolean; onConfirm: () => void; onBack: () => void }
  /** As typed. The ID number is not shown here: a page shows only its last characters */
  phoneNumber?: string
  /** In place of the phone number, for the warnings of many accounts */
  children?: ReactNode
}

/** W57 and W58. It shows how the phone number is saved, because the person must type the same number at the login */
export function NumberWarnings({ warning, phoneNumber = '', children }: Props) {
  const otherPhone = warning.groups.some(({ warnings }) => warnings.some(({ code }) => code === 'W57'))
  return (
    <WarningDialog
      {...warning}
      details={
        children ?? (otherPhone && (
          <p>
            {messages.accounts.savedPhone} <bdi dir="ltr" className="font-bold">{normalizePhoneNumber(phoneNumber)}</bdi>
          </p>
        ))
      }
    />
  )
}
