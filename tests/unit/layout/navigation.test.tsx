// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Navigation } from '@/components/layout/Navigation'
import type { CurrentUser } from '@/lib/auth'

const path = vi.hoisted(() => ({ now: '' }))
vi.mock('next/navigation', () => ({ usePathname: () => path.now }))
// The logout button is a Server Action
vi.mock('@/components/layout/LogoutButton', () => ({ LogoutButton: () => null }))

afterEach(cleanup)

const open = (role: CurrentUser['role'], now: string) => {
  path.now = now
  render(<Navigation user={{ id: 'x', role, fullName: 'x' } as CurrentUser} />)
  return screen.getAllByRole('link').slice(1) // The first link is the logo
}

describe('Navigation', () => {
  it.each([
    ['TEACHER', ['/teacher/dashboard', '/teacher/lectures', '/teacher/offerings', '/teacher/exams']],
    ['STUDENT', ['/student/dashboard', '/student/lectures', '/student/classes', '/student/subjects', '/student/exams']],
    ['ADMIN', ['/admin/dashboard', '/admin/accounts', '/admin/classes', '/admin/waiting']],
  ] as const)('has the links of %s, at most five', (role, links) => {
    expect(open(role, links[0]).map((link) => link.getAttribute('href'))).toEqual(links)
  })

  it('marks the open page', () => {
    const marked = open('STUDENT', '/student/lectures').filter((link) => link.hasAttribute('aria-current'))
    expect(marked.map((link) => link.getAttribute('href'))).toEqual(['/student/lectures'])
  })

  it.each([['/student/exams', 'page'], ['/exams/1', 'true'], ['/student/classes', null]])('on %s marks the exams of a student %s', (now, mark) => {
    const exams = open('STUDENT', now).find((link) => link.getAttribute('href') === '/student/exams')
    expect(exams!.getAttribute('aria-current')).toBe(mark)
  })
})
