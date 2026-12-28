// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import ErrorPage from '@/app/error'
import GlobalErrorPage from '@/app/global-error'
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
  expect(screen.getByRole('link', { name: messages.notFound.toStart }).getAttribute('href')).toBe('/')
})

it('shows the same without the layout, with a button that loads the page again', () => {
  const html = renderToStaticMarkup(<GlobalErrorPage />)
  expect(html).toMatch(/^<html lang="ar" dir="rtl">/)
  expect(html).toContain(`<title>${messages.failed.title}</title>`)
  expect(html).toContain(messages.failed.text)
  // A form without an action loads the same address again
  expect(html).toMatch(new RegExp(`<form><button type="submit"[^>]*>${messages.failed.retry}</button>`))
  expect(html).toMatch(new RegExp(`<form action="/"><button type="submit"[^>]*>${messages.notFound.toStart}</button>`))
})
