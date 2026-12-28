// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { SkipLink } from '@/components/layout/SkipLink'
import { messages } from '@/lib/i18n'

afterEach(cleanup)

it('moves the keyboard past the menu to the content, which is no stop of its own afterwards', () => {
  render(<><SkipLink /><nav /><main><h1>title</h1></main></>)
  const main = screen.getByRole('main')
  fireEvent.click(screen.getByRole('button', { name: messages.navigation.skip }))
  expect(document.activeElement).toBe(main)
  main.blur()
  expect(main.hasAttribute('tabindex')).toBe(false)
})
