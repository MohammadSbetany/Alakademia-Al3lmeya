// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { Fold } from '@/components/ui/Fold'

const scrolled = vi.fn()
beforeAll(() => {
  Element.prototype.scrollIntoView = scrolled
})
beforeEach(() => {
  scrolled.mockReset()
  history.replaceState(null, '', '/')
})
afterEach(cleanup)

const Page = ({ open, text = 'one' }: { open?: boolean; text?: string }) => (
  <Fold open={open} summary="class">
    <p id="part">{text}</p>
    <Fold summary="older">
      <p id="deep">deep</p>
    </Fold>
  </Fold>
)
const states = () => [...document.querySelectorAll('details')].map((details) => details.open)

it('is closed or open at the start, and then stays as the person left it when the page comes again', () => {
  const view = render(<Page />)
  expect(states()).toEqual([false, false])
  document.querySelector('details')!.open = true
  view.rerender(<Page text="two" />)
  expect(screen.getByText('two')).toBeTruthy()
  expect(states()).toEqual([true, false])
  cleanup()
  // The class is not the current one any more, for example after "leave"
  const current = render(<Page open />)
  current.rerender(<Page open={false} />)
  expect(states()).toEqual([true, false])
})

it('opens for a link to something inside, also in a part of it, and the keyboard goes on from there', () => {
  history.replaceState(null, '', '/#deep')
  render(<Page />)
  expect(states()).toEqual([true, true])
  expect(scrolled.mock.contexts.at(-1)).toBe(document.getElementById('deep'))
  expect(document.activeElement).toBe(document.getElementById('deep'))
  ;(document.activeElement as HTMLElement).blur()
  expect(document.getElementById('deep')!.hasAttribute('tabindex')).toBe(false)
  cleanup()
  history.replaceState(null, '', '/')
  render(<Page />)
  history.replaceState(null, '', '/#part')
  fireEvent(window, new Event('hashchange'))
  expect(states()).toEqual([true, false])
})

it('stays closed for a link to something else', () => {
  history.replaceState(null, '', '/#other')
  render(<><Page /><p id="other" /></>)
  expect(states()).toEqual([false, false])
  expect(scrolled).not.toHaveBeenCalled()
})

it('is open on paper, and afterwards as before', () => {
  render(<><Page /><Page open /></>)
  fireEvent(window, new Event('beforeprint'))
  expect(states()).toEqual([true, true, true, true])
  fireEvent(window, new Event('afterprint'))
  expect(states()).toEqual([false, false, true, false])
})
