import { describe, expect, it } from 'vitest'
import { foldText, isFound } from '@/lib/arabic'

const same = (a: string, b: string) => expect(foldText(a)).toBe(foldText(b))

describe('the rule for comparing texts in a search', () => {
  it.each([
    ['hamza above', 'أحمد', 'احمد'], ['hamza below', 'إبراهيم', 'ابراهيم'], ['madda', 'آية', 'اية'], ['wasla', 'ٱلنور', 'النور'],
    ['hamza as a mark of its own', 'ا\u0654حمد', 'أحمد'], ['ى and ي', 'مصطفى', 'مصطفي'], ['ى in the middle of a name', 'منى علي', 'مني على'],
    ['ة and ه', 'فاطمة', 'فاطمه'], ['ؤ and و', 'مؤمن', 'مومن'], ['ئ and ي', 'رائد', 'رايد'], ['ئ at the end', 'هانئ', 'هاني'],
    ['tashkeel', 'مُحَمَّد', 'محمد'], ['dagger alef', 'رحمٰن', 'رحمن'], ['tatweel', 'محمـــد', 'محمد'],
    ['spaces', '  عبد \u00a0\t الله ', 'عبد الله'], ['direction marks', '\u200fعلي\u200e \u202bحسن\u202c', 'علي حسن'],
    ['joiners', 'عبد\u200cالله', 'عبدالله'], ['Arabic digits', 'طالب ٠١٢٣٤٥٦٧٨٩', 'طالب 0123456789'],
    ['Persian digits', 'طالب ۰۱۲۳۴۵۶۷۸۹', 'طالب 0123456789'], ['a Persian keyboard', 'علی کمال', 'علي كمال'],
    ['letters copied from a PDF', 'ﺃﺣﻤﺪ ﷲ', 'أحمد الله'], ['Latin letters', 'KHALED José', 'khaled jose'],
  ])('%s', (_, a, b) => same(a, b))

  it('gives exactly this text', () => expect(foldText('  أَحْمَـد  مُصْطَفَى ٱلْعَطِيَّة ١٢ ABC ')).toBe('احمد مصطفي العطيه 12 abc'))

  it('keeps names apart that are other names', () => {
    for (const [a, b] of [['أحمد', 'حمد'], ['علي', 'علاء'], ['حسن', 'حسين'], ['سمير', 'سمر'], ['عبد الله', 'عبدالله'], ['صابر', 'ثابر']])
      expect(foldText(a)).not.toBe(foldText(b))
  })

  it('keeps signs, and changes nothing the second time', () => {
    for (const text of ['100% a_b \\ -+', 'أحمد (أبو علي)', 'آية ١٢، قال: «نعم»؟']) expect(foldText(foldText(text))).toBe(foldText(text))
    expect(foldText('100% a_b \\')).toBe('100% a_b \\')
  })

  it('leaves nothing of a text without letters, and does not fail with half a character', () => {
    for (const text of ['', '  ', '\u200f', 'ـــ', '\u064e', '\0']) expect(foldText(text)).toBe('')
    expect(foldText('ع\ud800لي')).toBe('علي')
  })

  it('knows every mark of the Arabic script', () => {
    const left = []
    for (let code = 0x600; code <= 0x8ff; code++) {
      const sign = String.fromCodePoint(code)
      if (/\p{M}/u.test(sign) && /[\p{Script=Arabic}\p{Script=Inherited}]/u.test(sign) && foldText(sign)) left.push(code.toString(16))
    }
    expect(left).toEqual([])
  })
})

describe('isFound, for the lists that are already on the page', () => {
  it('finds a part of a name in any form', () => {
    expect(isFound('أحمد مصطفى', ' احمد ')).toBe(true)
    expect(isFound('فاطمة أبو عيشة', 'ه ابو')).toBe(true)
    expect(isFound('أحمد', '')).toBe(true)
    expect(isFound('أحمد', 'محمد')).toBe(false)
  })
  it('compares the words in the typed order, as the account list', () => expect(isFound('علي محمد أحمد', 'محمد علي')).toBe(false))
  it('finds nobody with only tatweel', () => expect(isFound('أحمد', 'ـ')).toBe(false))
})
