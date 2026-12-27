import { messages } from './messages/ar'

type Noun = keyof typeof messages.nouns
type Forms = Record<'one' | 'two' | 'twoGenitive' | 'few' | 'many' | 'other', string> & { zero?: string }

const rules = new Intl.PluralRules('ar')

/**
 * A number with its noun in the right form. 1 and 2 are only words, without a digit.
 * The last two digits decide for larger numbers: 103 is like 3, and 111 like 11. 100, 101 and 102 are like 100.
 */
export function counted(noun: Noun, count: number, genitive = false): string {
  const forms: Forms = messages.nouns[noun]
  const form = rules.select(count)
  if (form === 'one') return forms.one
  if (form === 'two') return genitive ? forms.twoGenitive : forms.two
  if (form === 'zero') return forms.zero ?? `${count} ${forms.other}`
  return `${count} ${forms[form]}`
}
