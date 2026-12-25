# Execution log — SubfieldLocalizationDashboard (2026-12-25)

Plan implemented in full (Tasks 1–9) on `feature/group-field-dashboard`. Nothing committed.

## Acceptance criteria

- [x] Seed builder: `localized` switches on for `text`/`richtext`/`json` sub-fields of a `plain` group or repeater and is kept on save (the switch is tested on a text sub-field; the save mapping spreads sub-fields, checked by reading `seed-form-mapping.ts`)
- [x] Confidential/restricted container: switch disabled with the reason; making it confidential drops `localized` from sub-fields
- [x] Switcher appears when the only localized content is a sub-field, and changes the text inside groups and rows
- [x] Files, non-localized sub-fields, row order and `_id` unchanged on language change
- [x] Badge, missing note and "Copy from default" in sub-fields; no copy when read-only
- [x] Live, draft and template use the same `buildPayload`; live/draft send changed languages, create sends all filled ones (template path not tested end to end: it shares the create branch with empty opened values)
- [x] Every sent row keeps `_id` and all non-localized sub-fields
- [x] Clearing one language sends `null` for it only; an empty rich text doc or `{}` is not a translation
- [x] `cover.alt.en` / `gallery[0].alt.en` fold to the sub-field with `EN:` (UI tested for `cover.alt.en`; the repeater path in `foldFieldErrors`)
- [x] List and group summary show the default language (kanban and trash use the same `useLocalizeEntryData`, not tested separately)
- [x] Bulk edit does not offer containers with localized sub-fields
- [x] One language: no switcher, badge or note; text saved under the default locale
- [x] Seed without localized content: no settings request, payloads unchanged (existing suite green)
- [x] `components/fields` imports nothing from `features/`; no re-export from `localized-form.ts`; no new dependency; no new `any`
- [x] New keys in five languages; `localizedBlockedSubField` removed
- [x] No file of `packages/` or `apps/api` touched; only the existing tests named in the plan modified
- [x] `docs/features/localization.md` and `CHANGELOG.md` updated

## Validation

| Command | Result |
|---|---|
| `pnpm build` | exit 0 |
| `pnpm type-check` | exit 0 |
| `pnpm --filter @beechcms/dashboard test` | 308 files, 2748 tests passed |
| `pnpm lint` | exit 0 |
| `pnpm lint:tests` | exit 0 |
| `node scripts/check-design-tokens.mjs --format agent <24 .tsx>` | exit 0, no findings |
| `node scripts/test-coverage-diff.mjs --base origin/devs` (temporary index, untracked included) | exit 0: all 57 changed files meet the changed-line threshold |
| `pnpm docs:check` | exit 0 |

`graphify update .` run.

## Notes

- `use-entry-editor-dialog.test.tsx`: besides new cases, the `rpc` mock gained a `settings.$get` route and one `vi.fn` (the harness had none).
- The coverage run lists some `apps/api` files (from earlier sprints on the branch) as NOT MEASURED (workerd tier has no V8 coverage); the script still passes.
- `pnpm-lock.yaml`: its only change, the `deprecated:` line for tw-animate-css (already there before the sprint), was restored.
- No browser check done; the manual check in Section 5 is left to the user.

## After the review

The review verdict was REWORK_CODE for two hand-written test fixtures only; the product code passed every check, also in the
browser. By Flavio's rule for the overnight run (relaunch stage 02 only for serious problems, otherwise fix directly) both
fixtures now derive from `CANONICAL_SEEDS`, with the same assertions. Re-run after the fix: the two test files,
`pnpm type-check` and `pnpm lint`. No reviewer issued a PASS for this sprint.
