import path from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['scripts/dev-cli/__tests__/**/*.test.ts'],
    root: path.resolve(import.meta.dirname, '..', '..'),
    coverage: {
      provider: 'v8',
      reporter: ['lcovonly'],
      reportsDirectory: 'coverage/dev-cli',
      include: ['scripts/dev-cli/**/*.ts'],
      exclude: ['scripts/dev-cli/__tests__/**', 'scripts/dev-cli/vitest.config.ts'],
    },
  },
})
