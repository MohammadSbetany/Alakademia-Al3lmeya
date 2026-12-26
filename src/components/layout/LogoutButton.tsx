import { logoutUser } from '@/app/actions/auth'
import { Button } from '@/components/ui/Button'
import { messages } from '@/lib/i18n'

export function LogoutButton() {
  return (
    <form action={logoutUser}>
      <Button type="submit" variant="secondary">
        {messages.navigation.logout}
      </Button>
    </form>
  )
}
