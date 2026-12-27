// Server code imports from here. Browser code imports './normalize' directly,
// because the other files of this folder need Node.js and the secrets.
export { computeIdNumberHmac, extractLast4Digits, maskIdNumber } from './hmac'
export { getIpNetwork, getTrustedIpAddress } from './ip'
export { hideErrorDetails, logUnexpectedError } from './log-error'
export { convertArabicDigits, normalizeIdNumber, normalizeName, normalizePhoneNumber } from './normalize'
export { hasOwnOrigin } from './origin'
export { isOwnToken, newToken, tokenKey } from './session-token'
