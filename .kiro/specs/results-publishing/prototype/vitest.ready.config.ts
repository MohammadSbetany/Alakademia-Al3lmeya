import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
export default defineConfig({ envDir: false, resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['tests/ready/*.test.ts'], environment: 'node', globalSetup: 'tests/integration/setup/global-setup.ts', setupFiles: 'tests/integration/setup/each-file.ts',
    fileParallelism: false, testTimeout: 300000, hookTimeout: 120000 } })
