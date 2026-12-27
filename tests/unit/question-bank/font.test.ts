import { expect, it } from 'vitest'
import { needsQuranFont } from '@/lib/question-bank/font'

it('decides for all texts of a question together', () => {
  expect(needsQuranFont([])).toBe(false)
  expect(needsQuranFont(['ما حكم النية؟', 'سنة', 'فرض'])).toBe(false)
  expect(needsQuranFont(['ما حكم النية؟', 'سنة', 'ﷻ'])).toBe(true)
})
