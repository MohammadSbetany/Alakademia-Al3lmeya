// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { announce, Announcer, FoundNews, ListNews } from '@/components/ui/Announcer'
import { Pagination } from '@/components/ui/Pagination'
import { AttendanceForm } from '@/components/lectures/AttendanceForm'
import { fillText, messages } from '@/lib/i18n'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const spoken = () => document.querySelector('[data-announcer]')!.textContent
const wait = (ms = 2000) => act(() => vi.advanceTimersByTime(ms))
const found = (count: number) => fillText(messages.pagination.found, { count })
const position = (number: number, count: number) => fillText(messages.books.position, { number, count })

describe('Announcer', () => {
  it('is a status region that is there before the text, and says the same text again', () => {
    render(<Announcer />)
    const region = document.querySelector('[data-announcer]')!
    expect(region.getAttribute('role')).toBe('status')
    expect(spoken()).toBe('')
    act(() => announce('saved'))
    wait()
    expect(spoken()).toBe('saved')
    act(() => announce('saved'))
    expect(spoken()).toBe('')
    wait()
    expect(spoken()).toBe('saved')
  })

  it('says two texts that come together one after the other', () => {
    render(<Announcer />)
    act(() => { announce('one'); announce('two'); announce('one') })
    wait()
    expect(spoken()).toBe('one. two')
  })
})

describe('the news of a list', () => {
  const list = (view: string, count: number) => <><Announcer /><FoundNews view={view} count={count} /></>

  it('says how many results a new search has, and nothing about the first list or a change of the data', () => {
    const { rerender } = render(list('', 20))
    wait()
    expect(spoken()).toBe('')
    rerender(list('', 19))
    wait()
    expect(spoken()).toBe('')
    rerender(list('محمد', 3))
    wait()
    expect(spoken()).toBe(found(3))
  })

  it('waits while somebody types', () => {
    const { rerender } = render(list('', 20))
    for (const [text, count] of [['م', 9], ['مح', 5], ['محم', 2]] as const) {
      rerender(list(text, count))
      wait(100)
    }
    expect(spoken()).toBe('')
    wait()
    expect(spoken()).toBe(found(2))
  })

  it('says nothing for an empty text', () => {
    const news = (view: string, text: string) => <><Announcer /><ListNews view={view} text={text} /></>
    const { rerender } = render(news('a', 'x'))
    rerender(news('b', ''))
    wait()
    expect(spoken()).toBe('')
  })

  it('says the page after a link of the pages, and nothing when a list has only one', () => {
    const pages = (page: number, count: number) => <><Announcer /><Pagination page={page} pages={count} href={String} /></>
    const { rerender } = render(pages(1, 3))
    rerender(pages(2, 3))
    wait()
    expect(spoken()).toBe(position(2, 3))
    rerender(pages(1, 1))
    wait()
    expect(spoken()).toBe(position(2, 3)) // The old text, not a new one
  })

  it('works for the search in the attendance, which never asks the server', () => {
    const row = (id: string, name: string) => ({ id, name, className: 'class', status: null })
    render(
      <>
        <Announcer />
        <AttendanceForm
          lecture={{ id: 'l', day: '2026-12-28', start: '08:00', end: '09:00' }}
          rows={[row('1', 'أحمد'), row('2', 'محمد'), row('3', 'محمود')]}
        />
      </>
    )
    fireEvent.change(screen.getByLabelText(messages.lectures.new.search), { target: { value: 'محم' } })
    wait()
    expect(spoken()).toBe(found(2))
  })
})
