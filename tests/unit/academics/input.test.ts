import { expect, it } from 'vitest'
import { changeInput } from '@/lib/academics/input'

it('a reason has no sign that the database would refuse', () => {
  expect(changeInput.reason.parse('سافر\0 \ud83dإلى الخارج 💡\n')).toBe('سافر إلى الخارج 💡\n')
  expect(changeInput.reason.safeParse('x'.repeat(501)).success).toBe(false)
})
