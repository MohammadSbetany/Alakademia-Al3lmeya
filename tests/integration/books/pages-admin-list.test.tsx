import { clearCookies } from '../setup/next-mocks'
import type { ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import BooksPage from '@/app/admin/books/page'
import AdminDashboardPage from '@/app/admin/dashboard/page'
import { db } from '@/lib/db'
import { fillText, messages } from '@/lib/i18n'
import { subject, year } from '../academics/world'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { newEdition, newFile, replaceFile } from './world'

// The form is for client navigation, which needs a router
vi.mock('next/form', () => ({ default: (props: ComponentProps<'form'>) => <form {...props} /> }))

const texts = messages.books
const open = async (searchParams: Record<string, string> = {}) =>
  renderToStaticMarkup(await BooksPage({ searchParams: Promise.resolve(searchParams) }))
const names = (html: string) => [...html.matchAll(/<h2[^>]*><a[^>]*>([^<]*)<\/a>/g)].map(([, name]) => name)

beforeEach(clearCookies)

describe('who may open the list', () => {
  itIsOnlyForAdmins(() => open())
})

describe('the list of books', () => {
  let withBook: string
  let file: string

  beforeAll(async () => {
    withBook = await subject('فقه')
    const stopped = await subject('تفسير')
    await db.subject.update({ where: { id: stopped }, data: { stoppedAt: new Date() } })
    const first = await newEdition(withBook)
    const newest = await newEdition(withBook, { startYearId: await year(2031) })
    await replaceFile(first.id, { pageCount: 999 })
    file = await replaceFile(newest.id, {
      pageCount: 212, sizeBytes: 3 * 1024 * 1024, uploadedAt: new Date('2026-05-03T10:00:00Z'),
    })
    await newFile(newest.id, { pageCount: 888 }) // An older file is not shown
  })

  it('shows every subject, with the numbers of the newest edition or the button to upload', async () => {
    await logInAs('ADMIN')
    const html = await open()
    expect(names(html).sort()).toEqual(['تفسير', 'فقه'])
    expect(html).toContain('>212<')
    expect(html).toContain(fillText(texts.size, { size: 3 }))
    expect(html).toContain('2026')
    expect(html).not.toContain('999')
    expect(html).not.toContain('888')
    expect(html).toContain(texts.none)
    expect(html).toContain(`aria-label="${texts.upload}: تفسير"`)
    expect(html).toContain(messages.academics.pages.stopped)
    expect(html).not.toContain(file) // No ID of a file, and so no key
  })

  it('filters, searches and says when nothing matches', async () => {
    await logInAs('ADMIN')
    expect(names(await open({ missing: '1' }))).toEqual(['تفسير'])
    expect(names(await open({ search: ' قه ' }))).toEqual(['فقه'])
    expect(names(await open({ search: 'فِقـه' }))).toEqual(['فقه'])
    expect(names(await open({ search: '\0 قه\0' }))).toEqual(['فقه']) // The database refuses this character
    const none = await open({ search: 'قه', missing: '1' })
    expect(names(none)).toEqual([])
    expect(none).toContain(texts.noResults)
  })

  it('searches for the signs %, _ and \\ as they are, and not for any text', async () => {
    await logInAs('ADMIN')
    for (const search of ['%', '_', '\\', 'ف%ه', 'ف_ه', '%%']) expect(names(await open({ search })), search).toEqual([])
    const odd = ['نسبة 50%', 'سيرة_نبوية', 'نحو\\صرف']
    for (const name of odd) await subject(name)
    expect(names(await open({ search: '%' }))).toEqual([odd[0]])
    expect(names(await open({ search: '_' }))).toEqual([odd[1]])
    expect(names(await open({ search: '\\' }))).toEqual([odd[2]])
  })

  it('shows 20 subjects on a page, with the filter and the search kept', async () => {
    for (let i = 10; i < 31; i++) await subject(`حديث ${i}`)
    await logInAs('ADMIN')
    const first = await open({ search: 'حديث', missing: '1' })
    expect(names(first)).toHaveLength(20)
    expect(first).toContain(`search=${encodeURIComponent('حديث')}&amp;missing=1&amp;page=2`)
    expect(names(await open({ search: 'حديث', missing: '1', page: '2' }))).toEqual(['حديث 30'])
    // Behind the end, and no number at all
    expect(names(await open({ search: 'حديث', page: '99' }))).toEqual(['حديث 30'])
    expect(names(await open({ search: 'حديث', page: 'x' }))).toHaveLength(20)
  })

  it('is linked from the dashboard', async () => {
    await logInAs('ADMIN')
    expect(renderToStaticMarkup(await AdminDashboardPage())).toContain('href="/admin/books"')
  })
})
