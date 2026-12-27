// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { FormEvent, MouseEvent } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLeaveGuard } from '@/components/bulk-save/use-leave-guard'
import { messages } from '@/lib/i18n'

// Tells React that these are tests
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const confirm = vi.fn<(text?: string) => boolean>()
const left = vi.fn()
let navigation: EventTarget
beforeEach(() => {
  confirm.mockReset()
  left.mockReset()
  navigation = new EventTarget()
  vi.stubGlobal('confirm', confirm)
  vi.stubGlobal('navigation', navigation)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// Stands for next/link and for a form with an action: they work in React's own handlers
const leave = (event: MouseEvent | FormEvent) => {
  event.preventDefault()
  left()
}

function Page({ active }: { active: boolean }) {
  useLeaveGuard(active)
  return (
    <>
      <a href="/other" onClick={leave}><span>link</span></a>
      <a href="/other" target="_blank" onClick={leave}>new tab</a>
      <a href="#list" onClick={leave}>same page</a>
      <button onClick={left}>button</button>
      <form onSubmit={leave}><button type="submit">logout</button></form>
    </>
  )
}

const click = (name: string, keys = {}) => fireEvent.click(screen.getByText(name), keys)
const reload = () => {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}
const navigate = (navigationType: string, cancelable = true) => {
  const event = Object.assign(new Event('navigate', { cancelable }), { navigationType })
  navigation.dispatchEvent(event)
  return event.defaultPrevented
}

describe('useLeaveGuard with unsaved choices', () => {
  beforeEach(() => void render(<Page active />))

  it.each(['link', 'logout'])('asks before "%s", and stays or leaves', (name) => {
    confirm.mockReturnValueOnce(false).mockReturnValueOnce(true)
    click(name)
    expect(confirm).toHaveBeenCalledExactlyOnceWith(messages.bulk.new.leave)
    expect(left).not.toHaveBeenCalled()
    click(name)
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(left).toHaveBeenCalledOnce()
  })

  it('lets the browser ask before a reload', () => {
    expect(reload()).toBe(true)
    expect(confirm).not.toHaveBeenCalled()
  })

  it('asks before the back button', () => {
    confirm.mockReturnValueOnce(false).mockReturnValueOnce(true)
    expect(navigate('traverse')).toBe(true)
    expect(navigate('traverse')).toBe(false)
    expect(confirm).toHaveBeenCalledTimes(2)
  })

  it('does not ask twice for a link, and not when the browser would leave anyway', () => {
    expect(navigate('push')).toBe(false)
    expect(navigate('traverse', false)).toBe(false)
    expect(confirm).not.toHaveBeenCalled()
  })

  it('does not ask when the page stays open', () => {
    click('new tab')
    click('same page')
    click('button')
    click('link', { ctrlKey: true })
    click('link', { metaKey: true })
    click('link', { shiftKey: true })
    expect(confirm).not.toHaveBeenCalled()
    expect(left).toHaveBeenCalledTimes(6)
  })
})

describe('useLeaveGuard without unsaved choices', () => {
  const nothingAsks = () => {
    click('link')
    click('logout')
    expect(reload()).toBe(false)
    expect(navigate('traverse')).toBe(false)
    expect(confirm).not.toHaveBeenCalled()
  }

  it('never asks', () => {
    render(<Page active={false} />)
    nothingAsks()
    expect(left).toHaveBeenCalledTimes(2)
  })

  it('stops asking after the choices are saved', () => {
    const page = render(<Page active />)
    page.rerender(<Page active={false} />)
    nothingAsks()
  })

  it('removes its listeners with the page', () => {
    const page = render(<Page active />)
    page.unmount()
    render(<Page active={false} />)
    nothingAsks()
  })

  it('works in a browser without the Navigation API', () => {
    vi.unstubAllGlobals()
    vi.stubGlobal('confirm', confirm)
    expect('navigation' in window).toBe(false)
    const page = render(<Page active />)
    click('link')
    expect(confirm).toHaveBeenCalledOnce()
    page.unmount()
  })
})
