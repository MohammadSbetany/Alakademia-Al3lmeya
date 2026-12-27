// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ActionForm } from '@/components/ui/ActionForm'
import { Button } from '@/components/ui/Button'
import { messages } from '@/lib/i18n'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
afterEach(cleanup)

const field = () => screen.getByRole<HTMLInputElement>('textbox')
const show = (action: (form: FormData) => Promise<void>, onSubmit = vi.fn()) => {
  render(
    <ActionForm action={action} onSubmit={onSubmit}>
      <input name="search" defaultValue="" />
      <Button type="submit">go</Button>
      <Button type="submit" name="all" value="1">all</Button>
    </ActionForm>
  )
  fireEvent.change(field(), { target: { value: 'كلمة' } })
  return onSubmit
}

it('sends the fields and the button once, and is busy until the answer', async () => {
  let finish = () => {}
  const action = vi.fn((_form: FormData) => new Promise<void>((resolve) => (finish = resolve)))
  const onSubmit = show(action)
  fireEvent.click(screen.getByRole('button', { name: 'all' }))
  const [busy] = await screen.findAllByRole('button', { name: messages.ui.pending })
  fireEvent.click(busy)
  finish()
  await screen.findByRole('button', { name: 'all' })
  expect(action).toHaveBeenCalledTimes(1)
  expect(onSubmit).toHaveBeenCalledTimes(1)
  expect([...action.mock.calls[0][0]]).toEqual([['search', 'كلمة'], ['all', '1']])
  expect(screen.queryByRole('alert')).toBeNull()
})

it('keeps what was typed when there is no answer, says so, and can be sent again', async () => {
  const action = vi.fn<(form: FormData) => Promise<void>>().mockRejectedValueOnce(new Error('429')).mockResolvedValue()
  show(action)
  fireEvent.click(screen.getByRole('button', { name: 'go' }))
  expect((await screen.findByRole('alert')).textContent).toBe(messages.auth.busy)
  expect(field().value).toBe('كلمة')
  fireEvent.click(screen.getByRole('button', { name: 'go' }))
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  expect(action).toHaveBeenCalledTimes(2)
})
