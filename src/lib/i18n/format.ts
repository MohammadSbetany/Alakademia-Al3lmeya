// Times are stored in UTC and shown in Hebron time
const TIME_ZONE = 'Asia/Hebron'

// Western digits (0123); 'arab' shows Arabic-Indic ones. Not confirmed yet: docs/open-questions.md, question 13
const DIGITS = 'latn'

function formatter(options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('ar-PS', { ...options, timeZone: TIME_ZONE, numberingSystem: DIGITS })
}

const DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }
const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit', hour12: true }

const date = formatter(DATE)
const time = formatter(TIME)
const dateTime = formatter({ ...DATE, ...TIME })

export const formatDate = (value: Date) => date.format(value)
export const formatTime = (value: Date) => time.format(value)
export const formatDateTime = (value: Date) => dateTime.format(value)
