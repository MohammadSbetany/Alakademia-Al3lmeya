import { dashboardPath, type CurrentUser } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { Logo } from './Logo'
import { LogoutButton } from './LogoutButton'
import { NavLink } from './NavLink'

/** The top of every page that needs a login */
export function Navigation({ user }: { user: CurrentUser }) {
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto grid max-w-5xl grid-cols-[1fr_auto] items-center gap-x-4 px-4 pt-3 sm:grid-cols-[1fr_auto_auto] sm:gap-x-6">
        <p className="flex items-center gap-2 font-bold text-primary sm:pb-3">
          <Logo className="h-9" />
          {messages.app.name}
        </p>
        <nav aria-label={messages.navigation.label} className="order-last col-span-2 sm:order-none sm:col-span-1 sm:self-end">
          <ul className="flex flex-wrap gap-x-5">
            <li>
              <NavLink href={dashboardPath(user.role)}>{messages.navigation.dashboard}</NavLink>
            </li>
            {user.role === 'ADMIN' && (
              <li>
                <NavLink href="/admin/accounts">{messages.navigation.accounts}</NavLink>
              </li>
            )}
          </ul>
        </nav>
        <div className="sm:pb-3">
          <LogoutButton />
        </div>
      </div>
    </header>
  )
}
