// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { redirect } from 'next/navigation'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SESSION_CHANNEL } from '@/components/books/session'
import { useLeaveGuard } from '@/components/bulk-save/use-leave-guard'
import { LogoutButton } from '@/components/layout/LogoutButton'
import { messages } from '@/lib/i18n'

const browser = vi.hoisted(() => ({ replacePage: vi.fn(), reloadPage: vi.fn() }))
vi.mock('@/components/books/navigate', () => browser)
const logoutUser = vi.hoisted(() => vi.fn<() => Promise<void>>())
vi.mock('@/app/actions/auth', () => ({ logoutUser }))

let channel: BroadcastChannel
let heard: unknown[]
beforeEach(() => {
  browser.replacePage.mockReset()
  logoutUser.mockReset()
  vi.stubGlobal('confirm', () => true)
  heard = []
  channel = new BroadcastChannel(SESSION_CHANNEL)
  channel.onmessage = ({ data }) => heard.push(data)
})
afterEach(() => {
  cleanup()
  channel.close()
  vi.unstubAllGlobals()
})

function Page() {
  useLeaveGuard(true)
  return <LogoutButton />
}
const logOut = () => {
  render(<Page />)
  fireEvent.click(screen.getByRole('button', { name: messages.navigation.logout }))
}
const browserAsks = () => {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

// First: the next test ends the guard of this document
it('stays on the page when the logout has failed, and still guards the unsaved work', async () => {
  logoutUser.mockRejectedValue(new Error('429'))
  logOut()
  expect((await screen.findByRole('alert')).textContent).toBe(messages.auth.busy)
  expect(browser.replacePage).not.toHaveBeenCalled()
  expect(browserAsks()).toBe(true)
})

it('loads the login as a new page, without a second question, and tells the other tabs nothing but the word', async () => {
  logoutUser.mockImplementation(async () => redirect('/login'))
  logOut()
  await waitFor(() => expect(browser.replacePage).toHaveBeenCalledExactlyOnceWith('/login'))
  expect(browserAsks()).toBe(false)
  await waitFor(() => expect(heard).toEqual(['logout', 'logout']))
})
