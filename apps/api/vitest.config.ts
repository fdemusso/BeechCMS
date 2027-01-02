// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { defineConfig } from 'vitest/config'

// Slice-local suites that cross an I/O boundary (real Mailpit + webhook-tester) and therefore
// belong to the Docker-bound flow tier, wherever they live on disk. Pinning them by path keeps
// the unit tier Docker-free without moving a file out of its owning slice (VSA) and without
// losing its coverage: the root-level coverage block below aggregates both projects.
const DOCKER_BOUND_SUITES = ['src/features/automations/executors/action-executors.test.ts']

const SHARED_EXCLUDE = ['**/node_modules/**', '**/dist/**']

export default defineConfig({
  test: {
    reporters: ['verbose'],
    silent: true,
    projects: [
      {
        test: {
          name: 'unit',
          pool: 'forks',
          include: ['src/**/*.test.ts'],
          // Integration tier is owned by vitest.workers.config.ts (real D1 via workerd).
          exclude: [...SHARED_EXCLUDE, 'src/**/test/integration/**', 'src/**/test/scale/**', ...DOCKER_BOUND_SUITES],
          // Tests that log in run bcrypt (about 100 ms alone) and can pass the 5s default when the whole suite runs in parallel.
          testTimeout: 30_000,
        },
      },
      {
        test: {
          name: 'flow',
          pool: 'forks',
          // test/ = cross-slice HTTP flow suites + Docker-backed suites (Sprint 2 layout).
          include: ['test/**/*.test.ts', ...DOCKER_BOUND_SUITES],
          exclude: [...SHARED_EXCLUDE],
          // Real D1 + bcrypt + S3 under 8 turbo workers can exceed the 5s default (Windows especially).
          testTimeout: 30_000,
          globalSetup: ['./test/docker-precheck.runner.ts', './test/global-setup.ts'],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'html'],
      include: ['src/**/*.ts'],
      exclude: [
        // Only code with nothing to test: _config/testing_conventions.md §10.
        'src/**/*.test.ts',
        'src/**/test/**',
        '**/*.d.ts',
        // coverage-ok: development entry point, it only wires createBeechWorker and pings the Docker stack
        'src/index.ts',
        // coverage-ok: fixture data
        'src/shared/db/fixtures/**',
        // coverage-ok: test double
        'src/shared/services/id-generator/sequential-id-generator.ts',
      ],
      thresholds: {
        statements: 78,
        branches: 68,
        functions: 79,
        lines: 80,
      },
    },
  },
})
