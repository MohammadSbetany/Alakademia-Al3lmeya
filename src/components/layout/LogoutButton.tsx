'use client'

import { logoutUser } from '@/app/actions/auth'
import { replacePage } from '@/components/books/navigate'
import { tellOtherTabs } from '@/components/books/session'
import { stopGuarding } from '@/components/bulk-save/use-leave-guard'
import { ActionForm } from '@/components/ui/ActionForm'
import { Button } from '@/components/ui/Button'
import { messages } from '@/lib/i18n'

/** A full load, so nothing of the old session stays in the memory of the page. The person has already agreed to leave */
function leave() {
  tellOtherTabs('logout') // Again: now it is certain, and the first question of the other tabs can have come too early
  stopGuarding()
  replacePage('/login')
}

export function LogoutButton() {
  return (
    // The other tabs also hear about a logout whose answer never comes back to this one
    <ActionForm action={logoutUser} onSubmit={() => tellOtherTabs('logout')} onRedirect={leave} className="max-w-36">
      <Button type="submit" variant="secondary">
        {messages.navigation.logout}
      </Button>
    </ActionForm>
  )
}
