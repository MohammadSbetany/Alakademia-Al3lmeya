// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NavLink } from '@/components/layout/NavLink'

const path = vi.hoisted(() => ({ now: '' }))
vi.mock('next/navigation', () => ({ usePathname: () => path.now }))

afterEach(cleanup)

describe('NavLink', () => {
  it.each([
    ['/admin/classes', 'page'],
    ['/admin/classes/123', 'true'],
    ['/admin/classes/123/edit', 'true'],
    ['/admin/offerings/9', 'true'],
    ['/admin/classes-old', null],
    ['/admin/accounts', null],
    ['/admin', null],
  ])('on %s is marked %s', (now, mark) => {
    path.now = now
    render(
      <NavLink href="/admin/classes" also={['/admin/offerings']}>
        classes
      </NavLink>
    )
    expect(screen.getByRole('link').getAttribute('aria-current')).toBe(mark)
  })
})
