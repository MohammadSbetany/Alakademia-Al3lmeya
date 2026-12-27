import base from './playwright.config'
const server = base.webServer as { command: string }
export default { ...base, outputDir: `test-results/${process.env.E2E_PORT}`, webServer: { ...server, command: `npm run start -- --port ${process.env.E2E_PORT}` } }
