import { dashboardPath, type CurrentUser } from '@/lib/auth'
import { messages } from '@/lib/i18n'
import { NavLink } from './NavLink'

/** The top of every page that needs a login */
export function Navigation({ user }: { user: CurrentUser }) {
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-5xl flex-col px-4 pt-3 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
        <p className="font-bold text-primary sm:pb-2">{messages.app.name}</p>
        <nav aria-label={messages.navigation.label}>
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
      </div>
    </header>
  )
}
