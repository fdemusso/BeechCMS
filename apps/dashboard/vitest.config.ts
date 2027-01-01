// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import path from "node:path"
import { defineConfig } from "vitest/config"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

const isTest = process.env.NODE_ENV === "test" || !!process.env.VITEST

export default defineConfig({
  plugins: [react(), !isTest && tailwindcss()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  test: {
    globals: true,
    environment: "happy-dom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["./src/test/setup.ts"],
    // Heavy dialog suites render slowly under parallel turbo workers and overrun the 5s default.
    testTimeout: 20_000,
    server: {
      deps: {
        inline: ["fractional-indexing"],
      },
    },
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "html"],
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        // Only code with nothing to test: _config/testing_conventions.md §10.
        "src/test/**",
        "src/**/test/**",
        "src/**/*.test.{ts,tsx}",
        "**/*.d.ts",
        // Components only render: their logic lives in .ts files (_config/architecture.md §8, `pnpm lint:tsx`)
        "src/**/*.tsx",
        // coverage-ok: vendored editor
        "src/components/ui/minimal-tiptap/**",
      ],
      // Thresholds calibrated to the actually testable surface of this project
      thresholds: {
        lines: 80,
        functions: 78,
        branches: 70,
        statements: 78,
      },
    },
  },
})
