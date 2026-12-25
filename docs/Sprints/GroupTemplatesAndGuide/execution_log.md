# Execution log — GroupTemplatesAndGuide (2026-12-25)

**Outcome: REJECTED** (see `stages/01_sprint_planning/output/rejections.md`). The plan's locale key layout breaks `locales.test.ts`. All tasks are otherwise implemented, uncommitted.

## Acceptance criteria

- [ ] In creazione e in modifica il menu inserisce `image`, `seo`, `cta` e il tipo si salva. *(Creation verified by e2e; in edit mode only the menu's presence is tested, not a save.)*
- [x] "Article" ha `cover` come gruppo facoltativo con immagine e alt obbligatori; `person`, `event`, `contact` invariati.
- [x] I gruppi pronti e `article.cover` nascono da una sola definizione.
- [x] La copertina-gruppo appare in galleria, nel Kanban (con e senza card) e in testa al layout predefinito.
- [x] Il server salva un gruppo con immagine nello slot Media e lo rifiuta negli altri slot.
- [x] Un gruppo `seo` sta nella scheda SEO del layout predefinito.
- [x] `isImageMediaBranch`, avatar delle relazioni e Fatal 1b non cambiano.
- [x] Le chiavi nuove esistono, tradotte, in tutte e cinque le lingue. *(But too deep, see outcome.)*
- [x] Il caso e2e porta i tre gruppi dal seed builder alla Public API, e un alt mancante è rifiutato.
- [x] `POSTS_CSV_DISABLED_TEXT` corrisponde al testo mostrato per `posts`.
- [x] La guida è raggiungibile da menu e indice, copre gli otto punti e `pnpm docs:check` passa.
- [x] `defineField.group()` è documentato in `schema-manifest.md`.
- [x] Nessun test esistente cambiato fuori dalla tabella; nessuna migrazione; in `apps/api` cambiato solo il test.
- [x] Type-check, lint, lint di design e test passano. *(After the key rename, see "After the rejection".)*

## Validation

| Command | Result |
| :--- | :--- |
| `pnpm --filter @beechcms/core build`, `pnpm type-check` | pass (21/21 tasks) |
| `pnpm lint` | pass (20/20) |
| `check-design-tokens.mjs --format agent` on touched `.tsx` | pass, no output |
| `pnpm --filter @beechcms/core test` | pass, 90 files, 1730 tests |
| `pnpm --filter @beechcms/dashboard test` | **FAIL**: 2 files, 7 tests failed; 2774 passed of 2781 |
| `pnpm --filter @beechcms/api test` | pass, 2886 and 1049 tests |
| `pnpm docs:check` | pass |
| `test-coverage-diff.mjs --base origin/devs` (temporary index) | pass; 4 `apps/api` files NOT MEASURED (workerd tier) |
| `turbo run build --filter=@beechcms/dashboard` | pass (6/6) |
| `@beechcms/e2e type-check` | pass |
| `playwright test group-templates` | pass, 2/2 (installed Chrome, see Notes) |
| `playwright test bulk-transfer -g ...` | pass, 3/3 (installed Chrome) |
| `graphify update .` | done |

## Notes

- Dashboard failures: 5 are `locales.test.ts` (this sprint, the reason for the rejection). 2 are `dashboard-builder-dialog.test.tsx` "reloading from the conflict prompt ...": files untouched by the sprint, 16/16 pass when the file runs alone, so flaky in the full run.
- The coverage run selects related tests only and did not report the locale failure.
- e2e: Playwright's bundled Chromium is not installed and was not downloaded. Both runs used the installed Chrome through a temporary config (`channel: 'chrome'`), deleted afterwards.
- Pre-existing, outside the sprint: reloading within about 300 ms of creating a content type restores the old schema from the persisted query cache ("Seed not found"). The e2e navigates through the sidebar.
- The plan asks for canonical `posts` in core tests; core cannot import `@beechcms/testing` (circular), so they use local fixtures.
- `pnpm-lock.yaml` restored. `ROADMAP.md` was already modified before this run.

## After the rejection

The preset locale keys were flattened to `seedBuilder.presets.<id>.<alias>Label` / `.altHint` in the plan, the five locale files
and `field-presets.ts` (a rename only). Re-run after it: `pnpm --filter @beechcms/dashboard test` 2781 passed of 2781 (the two
`dashboard-builder-dialog` cases passed as well), `pnpm type-check` and `pnpm lint` exit 0.

## After the review

The review verdict was REWORK_CODE for the names of three `describe()` blocks only; the product code passed every check, also in
the browser. By Flavio's rule for the overnight run (relaunch stage 02 only for serious problems, otherwise fix directly):

- Blocking finding 1: the three blocks now name the symbol under test.
- Non-blocking 1: a Kanban card without a card layout now looks at the declared image fields (file first, then group) before it
  guesses from strings containing `/`; one unit case added.
- Non-blocking 2: the guide says when the SEO group sits in the SEO tab.
- Non-blocking 3 (Kanban "group by column" menu) is in code this sprint does not touch: reported to Flavio, not investigated.

No reviewer issued a PASS for this sprint.
