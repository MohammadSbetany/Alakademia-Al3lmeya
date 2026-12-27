// Server code imports from here. Browser code imports './normalize' directly,
// because the other files of this folder need Node.js and the secrets.
export { computeIdNumberHmac, extractLast4Digits } from './hmac'
export { getIpNetwork, getTrustedIpAddress } from './ip'
export { hideErrorDetails, logUnexpectedError } from './log-error'
export { convertArabicDigits, normalizeIdNumber, normalizePhoneNumber } from './normalize'
