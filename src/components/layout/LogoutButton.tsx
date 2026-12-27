'use client'

import { logoutUser } from '@/app/actions/auth'
import { SESSION_CHANNEL } from '@/components/books/session'
import { Button } from '@/components/ui/Button'
import { messages } from '@/lib/i18n'

/** An open book, exam or question bank in another tab asks the server again, and disappears */
function tellOtherTabs() {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(SESSION_CHANNEL)
  channel.postMessage('logout')
  channel.close()
}

export function LogoutButton() {
  return (
    <form action={logoutUser} onSubmit={tellOtherTabs}>
      <Button type="submit" variant="secondary">
        {messages.navigation.logout}
      </Button>
    </form>
  )
}
