import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
export default defineConfig({ envDir: false, resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['tests/grades/*.test.ts'], environment: 'node', globalSetup: 'tests/setup/global-setup.ts', setupFiles: 'tests/setup/each-file.ts',
    fileParallelism: false, testTimeout: 300000, hookTimeout: 120000 } })
