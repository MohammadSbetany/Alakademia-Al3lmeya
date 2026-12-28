import type { Metadata } from 'next'
import { WarningLine } from '@/components/academics/WarningDialog'
import { Navigation } from '@/components/layout/Navigation'
import { Button } from '@/components/ui/Button'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Input } from '@/components/ui/Input'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { getContinuedWarnings, warningChoices } from '@/lib/continued-warnings'
import { fillText, formatDateTime, messages } from '@/lib/i18n'

const t = messages.continuedWarnings

export const metadata: Metadata = { title: t.title }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export default async function ContinuedWarningsPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { filter, items, page, pages } = await getContinuedWarnings(await searchParams)
  const { from, to, code } = filter
  const href = (number: number) => `/admin/continued-warnings?${new URLSearchParams({ from, to, code, page: String(number) })}`

  return (
    <>
      <Navigation user={user} />
      <main className="page-3xl flex flex-col gap-5 px-4 py-6">
        <div>
          <h1 className="text-2xl font-bold">{t.title}</h1>
          <p className="text-muted">{t.intro}</p>
        </div>
        <form
          // New fields after each change, because they do not follow a new defaultValue
          key={`${from} ${to} ${code}`}
          action="/admin/continued-warnings"
          className="grid gap-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-2"
        >
          <Input label={messages.lectures.new.from} name="from" type="date" dir="ltr" defaultValue={from} />
          <Input label={messages.lectures.new.to} name="to" type="date" dir="ltr" defaultValue={to} />
          <div className="min-w-0 sm:col-span-2">
            <Select label={t.kind} name="code" defaultValue={code} options={[{ value: '', label: t.allKinds }, ...warningChoices()]} />
          </div>
          <Button type="submit" className="justify-self-start">{messages.accounts.list.submit}</Button>
        </form>
        {items.length === 0 && <EmptyNote text={t.empty} hint={from || to || code ? undefined : t.emptyHint} />}
        <ol className="flex flex-col gap-4">
          {items.map(({ at, name, action, warnings, unreadable, students, link }, index) => (
            <li key={index} className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface p-4">
              <h2 className="text-lg font-bold">{action}</h2>
              <p className="text-sm text-muted wrap-anywhere">
                <bdi>{name}</bdi>
                {messages.ui.listSeparator}
                {formatDateTime(at)}
              </p>
              <ul className="flex flex-col gap-2 border-s-4 border-line ps-3 wrap-anywhere">
                {warnings.map((warning, line) => <WarningLine key={line} warning={warning} />)}
                {unreadable && <li>{t.unreadable}</li>}
              </ul>
              {students > 1 && <p>{fillText(t.students, { count: students })}</p>}
              {link && (
                <div className="-ms-3">
                  {/* The place in the list: two of the same action in one minute would have the same name */}
                  <TextLink
                    href={link.href}
                    label={`${link.text} (${index + 1}): ${action}${messages.ui.listSeparator}${formatDateTime(at)}`}
                  >
                    {link.text}
                  </TextLink>
                </div>
              )}
            </li>
          ))}
        </ol>
        <Pagination page={page} pages={pages} href={href} />
      </main>
    </>
  )
}
