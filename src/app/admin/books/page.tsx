import type { Metadata } from 'next'
import Form from 'next/form'
import { Navigation } from '@/components/layout/Navigation'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { EmptyNote } from '@/components/ui/EmptyNote'
import { Input } from '@/components/ui/Input'
import { Link } from '@/components/ui/Link'
import { Pagination } from '@/components/ui/Pagination'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { TextLink } from '@/components/ui/TextLink'
import { requireAuth, requireRole } from '@/lib/auth'
import { adminBooks } from '@/lib/book-admin'
import { megabytes } from '@/lib/books/form-rules'
import { fillText, formatDate, messages } from '@/lib/i18n'

const texts = messages.books

export const metadata: Metadata = { title: texts.title }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export default async function BooksPage({ searchParams }: Props) {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const params = await searchParams
  const search = typeof params.search === 'string' ? params.search.replaceAll('\0', '').trim().slice(0, 100) : ''
  const missingOnly = params.missing === '1'
  const asked = typeof params.page === 'string' && /^[1-9]\d{0,5}$/.test(params.page) ? Number(params.page) : 1
  const { rows, total, page, pages } = await adminBooks({ search, missingOnly, page: asked })

  function path(number: number) {
    const query = new URLSearchParams({ ...(search && { search }), ...(missingOnly && { missing: '1' }) })
    if (number > 1) query.set('page', String(number))
    return query.size ? `/admin/books?${query}` : '/admin/books'
  }

  return (
    <>
      <Navigation user={user} />
      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6">
        <h1 className="text-2xl font-bold">{texts.title}</h1>
        <Form
          prefetch={false}
          // New fields after each search, because they do not follow a new defaultValue
          key={`${missingOnly}|${search}`}
          action="/admin/books"
          role="search"
          className="flex max-w-xl flex-col gap-3 rounded-xl border border-line bg-surface p-4"
        >
          <Input label={texts.admin.search} name="search" defaultValue={search} maxLength={100} autoComplete="off" />
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" name="missing" value="1" defaultChecked={missingOnly} className="size-5 accent-primary" />
            {texts.filterMissing}
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit">{texts.admin.apply}</Button>
            {(search || missingOnly) && <TextLink href="/admin/books">{texts.admin.clear}</TextLink>}
          </div>
        </Form>
        <p className="text-muted">
          {texts.admin.count} {total}
        </p>
        {rows.length === 0 && (search || missingOnly ? <EmptyNote text={texts.noResults} /> : (
          <EmptyNote
            text={messages.academics.new.noSubjects} hint={messages.emptyHint.books}
            href="/admin/subjects" link={messages.academics.new.subjects}
          />
        ))}
        <ul className="grid gap-3 sm:grid-cols-2">
          {rows.map(({ subjectId, name, stopped, book }) => (
            <li key={subjectId} className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
              <div className="flex items-start justify-between gap-3">
                <h2 className="min-w-0 text-lg font-bold wrap-break-word">
                  <Link href={`/admin/books/${subjectId}`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">
                    {name}
                  </Link>
                </h2>
                {stopped && <StatusBadge tone="neutral">{messages.academics.pages.stopped}</StatusBadge>}
              </div>
              {book ? (
                <dl className="flex flex-wrap gap-x-6 gap-y-1">
                  <Fact name={texts.admin.pageCount}>{String(book.pageCount)}</Fact>
                  <Fact name={texts.admin.fileSize}>{fillText(texts.size, { size: megabytes(book.sizeBytes) })}</Fact>
                  <Fact name={texts.admin.lastUpload}>{formatDate(book.uploadedAt)}</Fact>
                </dl>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p>{texts.none}</p>
                  <ButtonLink href={`/admin/books/${subjectId}`} variant="secondary" label={`${texts.upload}: ${name}`}>
                    {texts.upload}
                  </ButtonLink>
                </div>
              )}
            </li>
          ))}
        </ul>
        <Pagination page={page} pages={pages} href={path} />
      </main>
    </>
  )
}

function Fact({ name, children }: { name: string; children: string }) {
  return (
    <div className="flex gap-2">
      <dt className="text-muted">{name}:</dt>
      <dd>{children}</dd>
    </div>
  )
}
