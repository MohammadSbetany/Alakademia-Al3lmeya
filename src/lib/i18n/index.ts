import { messages } from './messages/ar'

type Keys<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${Keys<T[K]>}`
}[keyof T & string]

/** A dotted path to one text, for example 'auth.invalidCredentials' */
export type MessageKey = Keys<typeof messages>

export function getMessage(key: MessageKey): string {
  let value: unknown = messages
  for (const part of key.split('.')) value = (value as Record<string, unknown>)[part]
  return value as string
}

export { counted } from './counted'
export { formatClock, formatDate, formatDateTime, formatDay, formatMonth, formatSlot, formatTime, formatWeekday, leftToRight, unbrokenYears } from './format'
export { hizbNumbers, semesterRecitationResult, requiredHizb } from './hizb'
export { fillText, warningDates, warningText } from './warnings'
export { messages }
