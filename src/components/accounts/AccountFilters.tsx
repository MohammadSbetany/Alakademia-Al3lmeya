import { searchAccounts } from '@/app/actions/account-management'
import { ActionForm } from '@/components/ui/ActionForm'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import type { ListView } from '@/lib/accounts'
import { messages } from '@/lib/i18n'

const { list, role, status, active, inactive } = messages.accounts
const ALL = { value: '', label: list.all }
const ROLES = [ALL, ...Object.entries(messages.roles).map(([value, label]) => ({ value, label }))]
const STATUSES = [ALL, { value: 'active', label: active }, { value: 'inactive', label: inactive }]

export function AccountFilters({ search, view }: { search: string; view: ListView }) {
  const filtered = Boolean(search || view.role || view.status)

  return (
    <ActionForm
      // New fields after each search, because a <select> does not follow a new defaultValue
      key={[search, view.role, view.status].join('|')}
      action={searchAccounts}
      role="search"
      className="grid gap-4 rounded-xl border border-line bg-surface p-4 sm:grid-cols-[2fr_1fr_1fr]"
    >
      <Input label={list.search} name="search" defaultValue={search} maxLength={100} autoComplete="off" />
      <Select label={role} name="role" options={ROLES} defaultValue={view.role ?? ''} />
      <Select label={status} name="status" options={STATUSES} defaultValue={view.status ?? ''} />
      <div className="flex flex-wrap gap-3 sm:col-span-full">
        <Button type="submit">{list.submit}</Button>
        {filtered && (
          <Button type="submit" variant="secondary" name="all" value="1">
            {list.clear}
          </Button>
        )}
      </div>
    </ActionForm>
  )
}
