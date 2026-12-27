import { decimal, gradeText, hundredths, keyOf, readNumber } from '@/lib/grades'

// What the form of the activities grades keeps for a field. The same text as the key of activitiesField() on the server,
// so it can be compared with what is saved. '' is no grade, and '!…' is something that is no valid number

export function textOfValue(value: string, max: string): string {
  if (value === '' || value.startsWith('!')) return value.slice(1)
  const [n, d] = value.split('/').map(BigInt)
  return 100n % d === 0n ? hundredths({ n, d }) : gradeText({ n, d }, decimal(max))
}

export function valueOfText(text: string, saved: string, max: string): string {
  // The rounded text of the saved grade, typed again, is no change
  if (text.trim() === textOfValue(saved, max)) return saved
  const read = readNumber(text, max)
  return read === undefined ? `!${text}` : read === null ? '' : keyOf(decimal(read))
}
