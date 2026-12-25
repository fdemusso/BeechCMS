# Verdict
REWORK_CODE

The production code conforms to the plan and no functional defect was found. The only blocking findings are `MUST`
violations of `_config/testing_conventions.md` in new tests; the fix is test-only.

# Findings

## Blocking
1. **Rule 5.4: error-path tests assert the status only, not the error identity.** A 400 raised for any other reason
   (schema rejection, invalid body) keeps them green. Assert the error `field` (`errors[].field`) or code as well:
   - `apps/api/src/features/content/handlers/update.test.ts:145`: expect `cover.alt`.
   - `apps/api/src/features/content/handlers/update.test.ts:152`: expect `gallery[0]._id`.
   - `apps/api/src/features/content/test/integration/content-subfield-localization.integration.test.ts:136`: expect `cover.alt`.
   - `apps/api/src/features/draft/test/integration/draft-localization.integration.test.ts:214`: expect `gallery[0]._id`.
2. **Rule 1.5: `it()` names without an expected outcome.** A failure line does not say what should have happened.
   - `packages/core/src/engine/localization/localized-fields.test.ts:37`: `'answers for %s'`.
   - `packages/core/src/engine/validation/localized-schema.test.ts:263`: `'judges a required group sent as %s on update'`.

## Non-blocking
3. `packages/core/src/engine/localization/localized-fields.test.ts:131`: titled "replaces a non-localized sub-field and
   removes an omitted one", but it sends no replacement value and asserts only the removal.
4. `apps/api/src/features/automations/executors/edit-field.executor.test.ts:44`: a case added to a test file the plan does
   not name (declared in the execution log; added to cover the new line). No existing expectation changed.
5. A localized sub-field whose stored dictionary holds only languages no longer registered cannot be read and sent back:
   `{ cover: { alt: { de: 'Schuh' } } }` with locales `it,en` answers 400 `cover.alt: string`. Top-level localized fields
   behave the same way (`{ body: { de: 'x' } }`), so this is inherited, not introduced here. Omitting the sub-field keeps it.

# Verification Evidence

| Command | Observed |
| :--- | :--- |
| `pnpm build` | exit 0 (7 of 12 tasks from turbo cache) |
| `pnpm type-check` | exit 0 (7 of 21 from turbo cache) |
| `pnpm --filter @beechcms/core test` | 90 files, 1713 tests passed |
| `pnpm --filter @beechcms/api test` | 234 files / 2886 tests and 127 files / 1047 tests passed; the content and public sub-field suites appear in the log |
| `pnpm --filter @beechcms/dashboard test` | 304 files passed, 2686 tests |
| `node scripts/test-coverage-diff.mjs --base origin/devs` (temporary `GIT_INDEX_FILE`, `git add -N`) | exit 0; 47 changed files meet the threshold; 4 workerd-only files not measured (`bulk.handler.ts`, `draft.handler.ts`, `public-edit.ts`, `seed-media-purge.ts`) |
| `pnpm lint`, then `pnpm exec turbo run lint --force` | exit 0; forced run 20/20 with no cache |
| `pnpm docs:generate`, `pnpm --filter @beechcms/mcp build`, `pnpm docs:check` | exit 0; `git diff HEAD` hash identical before and after (generated files are current) |

**Runtime checks**
- A throwaway integration test (real Hono app, middleware and D1 in workerd; deleted afterwards) confirmed: a title-only
  update, protected and public, leaves `cover` and `gallery` untouched; a title-only draft followed by two sub-field drafts
  and publish keeps `it`/`en`/`de` on the right row and adds the new row; `?lang=en` returns flat values with fallback;
  public `cover: null` empties only the group.
- A throwaway node script against the built core covered `{}`, blank strings, wrong types, duplicate `_id`, unregistered
  languages and a legacy `_id`-less write. Only finding 5 came out of it.

**Code read**: all production diffs, the two new core files, the new tests, the handler paths around the changes, the
import worker's validation call, and the docs diff. The building blocks (signatures, messages, issue shapes) match the
plan. No D1 access, hardcoded field name, cross-slice import, new import cycle, migration or `apps/dashboard` change.

**Not verified**
- No `pnpm beech dev` / `wrangler dev` session: the local database and Docker volumes were not to be touched, and the
  runtime checks ran on the test D1 instead. No UI changed.
- Import of sub-fields without the default language has no test; checked by reading `import-chunk.worker.ts` only.
- The `?lang` cache key for sub-field-only projects has no cache test; it follows `registryUsesLocalization`.

# Sprint Documentation
SubfieldLocalizationServer (sprint 4 of 6 of the `group` series): `text`, `richtext` and `json` sub-fields of a `group` or
`repeater` can be `localized` on the server. Writes merge per language, repeater rows paired by `_id`; a write without
`_id` that would drop translations answers 400. Required checks run on the merged value and ignore a default translation
that was already missing. Bulk edit and `edit_field` refuse such containers. No migration.
Deviation: one extra unit case in `edit-field.executor.test.ts`. Limitations: the dashboard cannot edit these sub-fields
until Sprint 5 (saving a seed from the seed builder drops the flag); no search, filter or sort on sub-fields.
