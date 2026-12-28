// Server code imports from here. Browser code imports './normalize' directly,
// because the other files of this folder need Node.js and the secrets.
export { busyAnswer } from './busy-answer'
export { fromCookie, toCookie } from './cookie-text'
export { hideNumbers } from './hide-numbers'
export { computeIdNumberHmac, extractLast4Digits, hmacWithSecrets, maskIdNumber, siteSecrets, wrapHmac } from './hmac'
export { getIpNetwork, getTrustedIpAddress, lastMissingAddress } from './ip'
export { hideErrorDetails, logOnceAMinute, logUnexpectedError } from './log-error'
export {
  convertArabicDigits, isUsualIdNumber, isUsualPhoneNumber, normalizeIdNumber, normalizeName, normalizePhoneNumber,
} from './normalize'
export { hasOwnOrigin } from './origin'
export { countRequest, MINUTE, secondsLeft } from './request-limit'
export { isOwnToken, newToken, SESSION_COOKIE, tokenKey } from './session-token'
