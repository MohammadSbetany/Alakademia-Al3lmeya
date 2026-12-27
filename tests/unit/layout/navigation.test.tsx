// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Navigation } from '@/components/layout/Navigation'
import type { Role } from '@/generated/prisma/client'
import { messages } from '@/lib/i18n'

const path = vi.hoisted(() => ({ now: '' }))
vi.mock('next/navigation', () => ({ usePathname: () => path.now }))
vi.mock('@/components/layout/LogoutButton', () => ({ LogoutButton: () => null }))
vi.mock('@/lib/auth', () => ({ dashboardPath: (role: Role) => `/${role.toLowerCase()}/dashboard` }))
afterEach(cleanup)

const show = (role: Role, now = '') => {
  path.now = now
  render(<Navigation user={{ id: 'u', role, fullName: 'User' }} />)
  return within(screen.getByRole('navigation'))
}

describe('the navigation', () => {
  it('has the exams for students only', () => {
    expect(show('STUDENT').getByRole('link', { name: messages.examTaking.listTitle }).getAttribute('href')).toBe('/student/exams')
    for (const role of ['ADMIN', 'TEACHER'] as const) {
      cleanup()
      expect(show(role).queryByText(messages.examTaking.listTitle)).toBeNull()
    }
  })

  it.each([['/student/exams', 'page'], ['/exams/1', 'true'], ['/student/classes', null]])('on %s marks the exams %s', (now, mark) => {
    const link = show('STUDENT', now).getByRole('link', { name: messages.examTaking.listTitle })
    expect(link.getAttribute('aria-current')).toBe(mark)
  })
})
