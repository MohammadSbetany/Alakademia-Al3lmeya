import { describe, expect, it } from 'vitest'
import { semesterRecitationResult, requiredHizb } from '@/lib/i18n'

describe('the word for the hizb follows how many there are', () => {
  it.each([
    [[5], 'تسميع الحزب 5: اجتاز', 'الحزب المطلوب'],
    [[5, 6], 'تسميع الحزبين 5، 6: اجتاز', 'الحزبان المطلوبان'],
    [[5, 6, 7], 'تسميع الأحزاب 5، 6، 7: اجتاز', 'الأحزاب المطلوبة'],
    [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 'تسميع الأحزاب 1، 2، 3، 4، 5، 6، 7، 8، 9، 10، 11: اجتاز', 'الأحزاب المطلوبة'],
  ])('%j', (numbers, result, required) => {
    expect(semesterRecitationResult(numbers, 'PASSED')).toBe(result)
    expect(requiredHizb(numbers)).toBe(required)
  })
})
