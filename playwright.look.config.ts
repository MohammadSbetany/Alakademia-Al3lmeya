import base from './playwright.firefox.config'
export default { ...base, testMatch: /firefox-look\.ts$/, timeout: 90_000 }
