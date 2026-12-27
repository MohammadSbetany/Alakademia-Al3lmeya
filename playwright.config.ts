import { defineConfig, devices } from '@playwright/test'
import { e2eEnv } from './tests/e2e/env'

// E2E_PORT, when something else uses 3100
const PORT = Number(process.env.E2E_PORT || 3100)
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
