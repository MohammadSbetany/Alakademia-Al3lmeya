import { fillText, messages } from '@/lib/i18n'

const texts = messages.grades

/** The total of the percentages, or the line of 2.4. The mark before each number keeps its percent sign on the same side as in the lists */
export function TotalText({ total, isFull }: { total: string; isFull: boolean }) {
  return fillText(isFull ? texts.total : texts.totalNot100, { total }).replace(/[\d.]+%/g, '\u200e$&')
}
