// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * SonarQube rules that are wrong for some of our files, applied by `pnpm beech sonar` on every scan.
 * Kept here because a status set on the server is lost with it (`pnpm beech sonar reset --yes`).
 *
 * Name single files unless the reason holds for every future file of a folder. Do not add a rule
 * here to hide a real problem: open an issue. Two cases are deliberately not listed:
 * - S9383 (promise not awaited): write `void` in front of a call that is not awaited on purpose.
 * - S8786 (slow regular expression) in product code: each one needs its own check, because it may
 *   read text written by a user.
 */
export const FALSE_POSITIVES = [
  {
    rule: 'S4036',
    files: ['**/*'],
    reason: 'The CLI and the scripts must run the npm, git and docker that the user has in PATH; the Worker starts no processes.',
  },
  {
    rule: 'S2245',
    files: ['scripts/**/*', 'packages/api-client/src/client.ts'],
    reason: 'Demo data and retry jitter: nothing secret depends on these numbers.',
  },
  {
    rule: 'S8786',
    files: ['scripts/**/*', 'packages/*/scripts/**/*'],
    reason: 'Developer scripts that read files of this repository and the output of its own tools.',
  },
  {
    rule: 'S5852',
    files: ['scripts/**/*'],
    reason: 'Same as S8786.',
  },
  {
    rule: 'S2871',
    files: [
      'apps/api/scripts/bootstrap-d1.mjs',
      'apps/api/src/public/cache/revision-scopes.ts',
      'apps/api/src/shared/rbac/scoped-projection.ts',
      'apps/dashboard/src/features/entry-editor/builder/use-layout-builder.ts',
      'packages/core/src/common/canonical-json.ts',
      'packages/core/src/dashboard-layout/widget-contract.ts',
      'packages/core/src/engine/seeds/seed-registry.ts',
      'packages/core/src/media/media-access.ts',
      'packages/core/src/media/media-usage.ts',
      'scripts/check-migration-numbering.mjs',
      'scripts/test-coverage-diff.mjs',
      'scripts/test-runner.mjs',
    ],
    reason: 'String keys that need the same order in every locale, which localeCompare does not give.',
  },
  {
    rule: 'S9383',
    files: ['apps/dashboard/src/components/builder/column-shell.tsx'],
    reason: 'Array.splice on React nodes: the type of a node includes promises.',
  },
  {
    rule: 'S2699',
    files: ['packages/client/src/query-builder.test.ts', 'packages/core/src/schema/define.test.ts'],
    reason: 'Type tests: the @ts-expect-error lines are the assertions, checked by `pnpm type-check`.',
  },
  {
    rule: 'S6848',
    files: [
      'apps/dashboard/src/features/dashboard/builder/widget-block.tsx',
      'apps/dashboard/src/features/media-library/components/media-file-grid.tsx',
      'apps/dashboard/src/features/media-library/components/media-item-menu.tsx',
      'apps/dashboard/src/features/media-library/components/media-library-browser.tsx',
      'apps/dashboard/src/pages/setup/SetupPage.tsx',
    ],
    reason: 'The element only handles events that bubble up from a control inside it, or gets its role from a library.',
  },
  {
    rule: 'S6845',
    files: [
      'apps/dashboard/src/components/fields/edit/repeater/repeater-branch-item.tsx',
      'apps/dashboard/src/components/ui/data-table/index.tsx',
      'apps/dashboard/src/features/content-toolbar/toolbar-components/search-bar.tsx',
      'apps/dashboard/src/features/oauth-consent/components/consent-screen.tsx',
    ],
    reason: 'The element needs focus: a tooltip trigger or an area used with the keyboard.',
  },
  {
    rule: 'S7727',
    files: [
      'apps/dashboard/src/components/fields/edit/media.tsx',
      'apps/dashboard/src/components/fields/edit/repeater/repeater.tsx',
      'apps/dashboard/src/features/shared/components/card-config-dialog.tsx',
    ],
    reason: 'The callback takes exactly the arguments the array method passes.',
  },
  {
    rule: 'S6671',
    files: ['packages/search-client/src/utils/cache.ts'],
    reason: 'IDBRequest.error is a DOMException, which is an error object.',
  },
  {
    rule: 'S5332',
    files: ['apps/dashboard/src/pages/route-prefetch.ts', 'packages/client/src/media/index.ts'],
    reason: 'Placeholder base for parsing a URL: no request is made.',
  },
  {
    rule: 'S7737',
    files: ['apps/dashboard/src/components/ui/minimal-tiptap/shared.ts', 'packages/core/src/engine/privacy/policies.ts'],
    reason: 'The default object is never changed and all its fields are optional.',
  },
  {
    rule: 'S1848',
    files: ['packages/core/src/engine/validation/field-constraints.ts'],
    reason: 'The RegExp is built only to reject an invalid pattern.',
  },
  {
    rule: 'S7733',
    files: ['apps/api/src/middleware/media-access.middleware.ts'],
    reason: 'The function has already returned for every other method.',
  },
  {
    rule: 'S7767',
    files: ['apps/dashboard/src/components/builder/draft-storage.ts'],
    reason: 'The hash needs the 32-bit wrap; Math.trunc would change its value.',
  },
  {
    rule: 'S3516',
    files: ['apps/dashboard/src/features/dashboard/builder/use-dashboard-builder.ts'],
    reason: 'The mutate callback must always return the draft.',
  },
  {
    rule: 'S2310',
    files: ['scripts/lib/changed-line-coverage.mjs'],
    reason: 'The loop skips the lines it has already merged into the range.',
  },
  {
    rule: 'S6324',
    files: ['scripts/test-runner.mjs'],
    reason: 'The expression strips ANSI escape characters from test output.',
  },
  {
    rule: 'S4822',
    files: ['apps/api/src/shared/services/queue/in-memory-queue-service.ts'],
    reason: 'The try block catches errors thrown before the promise exists; the promise has its own handler.',
  },
  {
    rule: 'S2068',
    files: ['apps/api/src/auth/utils/login-helpers.ts'],
    reason: 'A hash of no account, compared so that login takes the same time for an unknown user.',
  },
]

/** The scanner settings that ignore `entries`, for both the JavaScript and the TypeScript rules. */
export function toScannerParams(entries = FALSE_POSITIVES) {
  const criteria = entries.flatMap(({ rule, files }) => files.map((file) => ({ rule, file })))
  const params = { 'sonar.issue.ignore.multicriteria': criteria.map((_, index) => `e${index}`).join(',') }
  criteria.forEach(({ rule, file }, index) => {
    params[`sonar.issue.ignore.multicriteria.e${index}.ruleKey`] = `*:${rule}`
    params[`sonar.issue.ignore.multicriteria.e${index}.resourceKey`] = file
  })
  return params
}
