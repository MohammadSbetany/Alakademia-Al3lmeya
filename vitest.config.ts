import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Tests never read .env
  envDir: false,
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: ['tests/unit/**/*.test.{ts,tsx}'], environment: 'node' },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.{ts,tsx}'],
          environment: 'node',
          globalSetup: 'tests/integration/setup/global-setup.ts',
          setupFiles: 'tests/integration/setup/each-file.ts',
          // Test files share one database, so they run one at a time
          fileParallelism: false,
          // Making a database takes long while other work runs on the computer. Tests about speed have their own limits
          hookTimeout: 90_000,
          testTimeout: 30_000,
        },
      },
    ],
  },
})
