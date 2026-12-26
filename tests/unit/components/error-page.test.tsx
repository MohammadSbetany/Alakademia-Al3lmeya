// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import ErrorPage from '@/app/error'
import { messages } from '@/lib/i18n'

afterEach(cleanup)

it('shows an Arabic text and a button to try again, and nothing about the error', () => {
  const retry = vi.fn()
  const error = Object.assign(new Error('secret-detail'), { digest: 'secret-digest' })
  const { container } = render(<ErrorPage error={error} retry={retry} />)
  expect(screen.getByRole('heading').textContent).toBe(messages.failed.title)
  expect(container.innerHTML).not.toContain('secret')
  fireEvent.click(screen.getByRole('button', { name: messages.failed.retry }))
  expect(retry).toHaveBeenCalledOnce()
})
