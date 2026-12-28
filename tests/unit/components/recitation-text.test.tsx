// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { RecitationText } from '@/components/grades/RecitationText'
import { SemesterRecitationForm } from '@/components/grades/SemesterRecitationForm'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => '/', unstable_rethrow: vi.fn() }))
afterEach(cleanup)

// With digits only, a <bdi> without a direction runs from left to right, so 60 came before 59
it('shows two hizb from right to left, as the texts around them', () => {
  render(<RecitationText of={{ state: 'RECORDED', hizb: [59, 60], result: 'PASSED' }} />)
  expect(screen.getByText('(59، 60)').getAttribute('dir')).toBe('rtl')
  render(<SemesterRecitationForm classId="c1" semester="FIRST" today="2026-12-28" hizb={[59, 60]} students={[]} />)
  expect(screen.getByText('59، 60').getAttribute('dir')).toBe('rtl')
})
