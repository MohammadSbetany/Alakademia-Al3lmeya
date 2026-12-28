import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import type { Account } from '@/lib/accounts'
import { messages } from '@/lib/i18n'
import type { Change } from './AccountChange'

const texts = messages.accounts

type Props = {
  account: Account
  /** Tells this account from the others of the list */
  name: string
  /** The account of the admin who looks at the list. Nobody can deactivate their own account. */
  isOwn: boolean
  /** Opens the dialog of this change */
  onAsk: (change: Change) => void
}

/** The buttons of one account */
export function AccountActions({ account, name, isOwn, onAsk }: Props) {
  const possible: Change = account.active ? 'deactivate' : 'reactivate'

  return (
    <div className="flex flex-wrap gap-3">
      <ButtonLink
        href={`/admin/accounts/${account.id}/edit`}
        variant="secondary"
        label={`${texts.edit.open}: ${name}`}
      >
        {texts.edit.open}
      </ButtonLink>
      {!(account.active && isOwn) && (
        <Button variant="secondary" aria-label={`${texts[possible].open}: ${name}`} onClick={() => onAsk(possible)}>
          {texts[possible].open}
        </Button>
      )}
    </div>
  )
}
