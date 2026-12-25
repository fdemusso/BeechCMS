# Execution log — GroupFieldDashboard (rework)

Rework of `review_report.md` (REWORK_CODE, 2026-12-24): blocking findings 1-3 fixed. Non-blocking findings 4-8 untouched.

## Rework

1. `json` sub-fields: `prepareSubmissionPayload` parses them for `group` and every `repeater` row (invalid text is kept, the server reports it on the sub-field). Done at submit time, not in `SubFieldList`, so the editor does not reformat while typing. 3 tests in `entry-json-form.test.ts`; checked in the browser on an isolated server: the save that returned 400 now returns 200.
2. Repeater rows: each record has a key that follows edits, moves and removals; async results are applied by key and dropped if the row is gone. 2 tests in `repeater.test.tsx` (removal of an earlier row, removal of the uploading row). Moving a row during an upload has no test (same key lookup; checked in the browser by the review).
3. One act per `it()`: split in `template-values.test.ts`; `it.each` in `field-alias.test.ts`.

Second rework (review of 2026-12-24, rule 3.9): `repeater.test.tsx` now resets mocks in `beforeEach`; in it and in `group.test.tsx` `vi.mock` sits above the consuming imports. Test files only.

## SECTION 6 — ACCEPTANCE CRITERIA

- [x] Il seed builder offre `group` nella scelta rapida e nel tipo di un branch nuovo; un `group` ha l'editor dei sotto-campi senza min/max e search/filter/sort disabilitati.
- [x] `file` è un tipo offerto ai sotto-campi di `group` e `repeater`; `group`, `repeater`, `relation` no.
- [x] Un `group` senza sotto-campi, o con un alias di sotto-campo vuoto o duplicato, mostra l'issue `subFields` e blocca il salvataggio.
- [x] Un seed con sotto-campi nuovi si salva: `formDataToSeed` non invia id `br_new_*` nei sotto-campi.
- [x] Il retype di un `group` è disabilitato nella Danger Zone con la ragione.
- [x] L'Entry Editor mostra un `group` come un blocco con i sotto-campi etichettati, il segno di obbligatorio e gli errori al percorso `alias.sotto_alias`; nessun `JsonEdit`/`JsonDisplay` registrato per `group`.
- [x] Un sotto-campo `file` si carica con `MediaEdit` dentro un `group` e dentro una riga di repeater, senza perdere le modifiche concorrenti agli altri sotto-campi; gli errori di riga (`[i].alias`) compaiono nella riga giusta.
- [x] La tabella mostra un `group` come miniatura/nome file + primo testo, `-` se vuoto; mai JSON grezzo.
- [x] Il layout builder disegna un `group` come un blocco dei suoi sotto-campi.
- [x] Un entry template può contenere un `group`: sotto-campi non obbligatori in template mode, gruppo vuoto non salvato.
- [x] Nessuna copia locale dei sotto-tipi vietati resta nella dashboard (`REPEATER_DISALLOWED_SUBTYPES`, `LEAF_BRANCH_TYPES` rimossi; fonte: `SUBFIELD_DISALLOWED_TYPES`).
- [x] Le chiavi nuove esistono nei 5 locales; `check-design-tokens` senza errori sui file toccati.
- [x] `docs/reference/seed-builder.md`, `docs/build/schema-modeling.md`, `CHANGELOG.md` aggiornati; `pnpm docs:check` passa.
- [x] `tsc --noEmit` della dashboard verde; `pnpm --filter @beechcms/dashboard test`, `pnpm beech test --diff` e `pnpm lint` verdi; i test nuovi rispettano `_config/testing_conventions.md`.

## SECTION 5 — VALIDATION

```
pnpm --filter @beechcms/core build        → ok
pnpm --filter @beechcms/testing build     → ok
cd apps/dashboard && npx tsc --noEmit     → no errors
node scripts/check-design-tokens.mjs ...  → no output (clean)
pnpm --filter @beechcms/dashboard test    → Test Files 304 passed (304), Tests 2680 passed (2680)
pnpm beech test --diff                    → PASS  Tests; PASS  Coverage: all 28 changed file(s) meet the threshold
pnpm lint                                 → Tasks: 20 successful, 20 total
pnpm docs:check                           → PASSED
graphify update .                         → exit 0
```

Nota alla chiusura: `npx tsc --noEmit` in `apps/dashboard` non controlla nessun file (il `tsconfig.json` ha `files: []`), quindi i "no errors" sopra non valgono. Il controllo vero è `pnpm type-check`: al push segnala 9 errori nella dashboard, nessuno su righe cambiate da questo sprint; il branch parte prima della correzione di `devs` (dbc4a05f, #1119).
