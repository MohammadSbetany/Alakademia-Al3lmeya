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

/** A phone does not show them: `hidden lg:block` on the line of the list */
const onlyWide = (link: HTMLElement) => link.closest('li')!.classList.contains('hidden')

describe('Navigation', () => {
  it.each([
    ['TEACHER', ['/teacher/dashboard', '/teacher/lectures', '/teacher/offerings', '/teacher/exams']],
    ['STUDENT', ['/student/dashboard', '/student/lectures', '/student/classes', '/student/subjects', '/student/exams']],
    ['ADMIN', ['/admin/dashboard', '/admin/accounts', '/admin/classes', '/admin/waiting']],
  ] as const)('has the links of %s, at most five', (role, links) => {
    const bar = open(role, links[0]).filter((link) => !onlyWide(link))
    expect(bar.map((link) => link.getAttribute('href'))).toEqual(links)
  })

  it.each([
    ['TEACHER', ['/teacher/question-bank', '/books']],
    ['STUDENT', ['/student/grades', '/books']],
    ['ADMIN', ['/admin/lectures', '/admin/exams', '/admin/subjects', '/admin/books']],
  ] as const)('has more links for %s on a computer, after those of the phone', (role, links) => {
    const all = open(role, '/')
    const wide = all.filter(onlyWide)
    expect(wide.map((link) => link.getAttribute('href'))).toEqual(links)
    expect(all.slice(-links.length)).toEqual(wide)
  })

  it('marks the open page', () => {
    const marked = open('STUDENT', '/student/lectures').filter((link) => link.hasAttribute('aria-current'))
    expect(marked.map((link) => link.getAttribute('href'))).toEqual(['/student/lectures'])
  })

  it.each([
    ['ADMIN', '/admin/books/1', '/admin/books'], ['ADMIN', '/books/1', '/admin/books'], ['ADMIN', '/admin/lectures/missing', '/admin/lectures'],
    ['TEACHER', '/teacher/question-bank/1', '/teacher/question-bank'], ['TEACHER', '/books/1', '/books'], ['STUDENT', '/books', '/books'],
  ] as const)('for %s on %s marks only %s', (role, now, href) => {
    const marked = open(role, now).filter((link) => link.hasAttribute('aria-current'))
    expect(marked.map((link) => link.getAttribute('href'))).toEqual([href])
  })

  it.each([['/student/exams', 'page'], ['/exams/1', 'true'], ['/student/classes', null]])('on %s marks the exams of a student %s', (now, mark) => {
    const exams = open('STUDENT', now).find((link) => link.getAttribute('href') === '/student/exams')
    expect(exams!.getAttribute('aria-current')).toBe(mark)
  })
})
