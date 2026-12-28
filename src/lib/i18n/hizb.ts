import { messages } from './messages/ar'
import { fillText } from './warnings'

const texts = messages.semesterRecitation

/** One hizb, two, or more. The noun is definite, so 11 and 100 need no other form */
const formOf = (numbers: number[]) => (numbers.length > 2 ? 'more' : numbers.length === 2 ? 'two' : 'one')

/** With the Arabic comma between them */
export const hizbNumbers = (numbers: number[]) => numbers.join(messages.ui.listSeparator)

/** The required hizb, two or more, without the numbers */
export const requiredHizb = (numbers: number[]) => texts.required[formOf(numbers)]

/** The result of a semester recitation, with its hizb numbers */
export const semesterRecitationResult = (numbers: number[], result: 'PASSED' | 'NOT_PASSED') =>
  fillText(texts.result, {
    hizb: fillText(texts.numbered[formOf(numbers)], { numbers: hizbNumbers(numbers) }),
    result: texts[result],
  })
