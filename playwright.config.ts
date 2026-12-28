import { defineConfig, devices } from '@playwright/test'
import { e2eEnv, HTTPS_PORT, PORT } from './tests/e2e/env'

// Tests that start a browser of their own would only repeat what mobile and desktop do
const OWN_BROWSER = [/the back button brings back no question/, /one exam in (webkit|firefox)/, /large enough in WebKit too/]

const BASE_URL = `http://localhost:${PORT}`

export default defineConfig({
  testDir: 'tests/e2e',
  // The tests share one database, and a user has one session
  workers: 1,
  forbidOnly: !!process.env.CI,
  globalSetup: './tests/e2e/global-setup.ts',
  use: {
    baseURL: BASE_URL,
    // What the hosting proxy would send
    extraHTTPHeaders: { 'x-real-ip': '127.0.0.1' },
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'mobile', use: { ...devices['Desktop Chrome'], viewport: { width: 360, height: 640 } } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } },
    // What students do, every page once, and the parts of admin that depend on the browser, also in the browser of iPhones.
    // It drops the Secure session cookie over http, so it goes through the HTTPS proxy of the setup, with a test certificate.
    // The other files of admin and teachers pass there too, but they take long and show little more about the browser
    {
      name: 'webkit',
      // Only the name of the file: the whole path is compared, and a folder can also begin with books-
      testMatch:
        /\/(accessibility|arabic-rtl|books-[^/]*|exam-taking|lectures|limit|login-flow|other-browsers|practice|ready-results|session)\.spec\.ts$/,
      grepInvert: [
        /within 5 seconds at 1\.6 Mbps/, // Only Chromium can be made slow, and the amount of data is the same
        ...OWN_BROWSER,
      ],
      use: {
        ...devices['Desktop Safari'],
        viewport: { width: 360, height: 640 },
        baseURL: `https://localhost:${HTTPS_PORT}`,
        ignoreHTTPSErrors: true,
      },
    },
    // What admin and teachers do on a computer and what depends on the browser: every page once, date and time fields,
    // the upload, the reader, downloads and copying. All files passed there on 2026-12-28 without a fault of the site.
    // Firefox keeps the Secure cookie on http://localhost, so it needs no proxy
    {
      name: 'firefox',
      testMatch: /\/(accessibility|books-admin|books-reading|exams|lectures|other-browsers|ready-results)\.spec\.ts$/,
      grepInvert: OWN_BROWSER,
      use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 720 } },
    },
  ],
  webServer: {
    command: `npm run build && npm run start -- --port ${PORT}`,
    url: `${BASE_URL}/login`,
    // A server that already runs could use another database
    reuseExistingServer: false,
    timeout: 240_000,
    // Variables that are set here win over the ones in .env
    env: e2eEnv(),
  },
})
