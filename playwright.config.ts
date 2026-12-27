import { defineConfig, devices } from '@playwright/test'
import { e2eEnv, HTTPS_PORT, PORT } from './tests/e2e/env'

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
    // The books, the ready results and the logout also in the browser of iPhones. It drops the Secure session cookie over http,
    // so it goes through the HTTPS proxy of the setup, with a test certificate
    {
      name: 'webkit',
      // Only the name of the file: the whole path is compared, and a folder can also begin with books-
      testMatch: /\/(books-[^/]*|ready-results|session)\.spec\.ts$/,
      use: {
        ...devices['Desktop Safari'],
        viewport: { width: 360, height: 640 },
        baseURL: `https://localhost:${HTTPS_PORT}`,
        ignoreHTTPSErrors: true,
      },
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
