import { devices } from '@playwright/test'
import base from './playwright.config'
const server = base.webServer as { command: string }
export default {
  ...base,
  outputDir: 'test-results/firefox',
  webServer: { ...server, command: `npm run start -- --port ${process.env.E2E_PORT}` },
  projects: [{ name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 720 } } }],
}
