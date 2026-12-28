import { expect, it } from 'vitest'
import { compareArabic } from '@/lib/arabic'
import { readSource, sourceFiles } from '../source-files'

it('puts the forms of a letter beside each other, and counts "ال"', () => {
  const inOrder = ['آدم', 'إبراهيم', 'ابراهيم', 'احمد بدر', 'أحمد زيد', 'احمد يوسف', 'الخليل', 'بلال', 'تامر', 'هاني', 'ياسر']
  expect(inOrder.toReversed().sort(compareArabic)).toEqual(inOrder)
})

it('has a fixed order for texts that look the same', () => {
  const [a, b] = ['علي', 'علي\u200f']
  expect([a, b].sort(compareArabic)).toEqual([b, a].sort(compareArabic))
  expect(compareArabic(a, a)).toBe(0)
})

it('is the only Arabic order in the code', () => {
  const others = sourceFiles.filter((file) => /Intl\.Collator|localeCompare\([^)]*,/.test(readSource(file)))
  expect(others).toEqual(['lib/arabic/sort.ts'])
})
