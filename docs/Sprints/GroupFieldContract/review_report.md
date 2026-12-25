# Verdict
PASS

# Findings

Nessuno. Il re-review (dopo il rework del 2026-12-16) conferma che i due finding bloccanti del report precedente sono chiusi; il resto della revisione precedente resta valido perché il rework ha toccato solo due file di test.

Osservazioni non bloccanti (nessuna azione richiesta):
- `packages/core/src/engine/query/serialize.test.ts:93` fa serialize + deserialize in un `it()` (round-trip): un solo comportamento, accettato.
- Il piano scrive `PATCH` con `cover: null`; il router espone solo `PUT /:slug/:id` e il test usa `PUT`. Errore del piano, nessun impatto sul codice.
- `docs/api/**` contiene ~141 file modificati/nuovi estranei allo sprint (typedoc ha rigenerato la deriva accumulata su `devs`): il diff della PR sarà rumoroso.
- `stages/00_ideation/output/feature_brief.md` è modificato nel working tree: file di stage, non codice.
- Il lavoro è tutto non committato (`git rev-parse devs HEAD` coincidono): il commit è del gate umano.
- `@beechcms/cli` `sdk-parity.test.ts` fallisce per una differenza di catalogo (111 vs 118 operazioni) e `rbac/roles-section.test.tsx` è intermittente sotto carico: entrambi estranei al diff (`git diff devs --stat -- packages/cli packages/mcp/src` è vuoto; il secondo passa 5/5 da solo).

# Verification Evidence

Chiusura dei finding precedenti, letti nel codice e rieseguiti da me:
- Finding 1: `packages/core/src/engine/validation/schema-builders.test.ts:335` (valido → URL restituito, un ACT) e `:345` (estensione fuori da `accept`, un ACT) sono ora due `it()`.
- Finding 2: `apps/api/src/shared/utils/media-utils.test.ts:191` (dato deserializzato) e `:197` (dato grezzo da DB) sono ora due `it()`, ciascuno con un solo ACT.
- `npx vitest run` in `packages/core` su `schema-builders.test.ts` + `composite-branch.test.ts` → 76/76 passati, 0 falliti (letto dal JSON report).
- `npx vitest run` in `apps/api` su `media-utils.test.ts` → 26/26 passati, 0 falliti.
- `npx tsc --noEmit` in `packages/core` e `apps/api` → "No errors found". `pnpm lint` → "ESLint: No issues found".

Dal primo giro (ancora validi, nessun file di produzione cambiato dal rework):
- Build `core`/`testing`/`mcp` ok; `tsc` core/api/dashboard senza errori; `pnpm docs:check` → FACT-CHECK PASSED; `check-design-tokens` senza errori.
- `pnpm turbo run test --continue --force`: tutti verdi tranne i due fallimenti estranei sopra. Tier workers (`content-group`, `seed-repeater-media-purge`, `seed-repeater`) → 20/20 con D1 e R2 reali.
- Mutazione: tolto `'group'` da `MEDIA_BEARING_BRANCH_TYPES` → 2 integration e 2 unit falliscono; file ripristinato.
- Invariant audit: nessun accesso D1 fuori da core, nessun id hardcoded fuori dai seed canonici `br_12`/`br_13`, nessun import cross-slice nuovo, nessuna copia locale di `REPEATER_DISALLOWED_SUBTYPES`, nulla di SECTION 7 toccato.
- Plan conformance: firme di `composite-branch.ts`, DDL `group: { sqlType: 'TEXT' }`, messaggi Fatal 10/10b/17, `CSV_REQUIRES_FLAT_SEED`, detail del retype e seed canonici identici al piano.
- Runtime: flusso HTTP verificato dall'integration tier con D1/R2 reali (create/read/clear/public/export/purge/retype). Dashboard non avviata: nessuna UX nuova, solo ponte di compilazione, e l'utente non vuole controlli nel browser per modifiche UI.
- Acceptance criteria (SECTION 6): tutti soddisfatti; l'ultimo ("nuovi test conformi a `testing_conventions.md`") ora passa. "`pnpm beech test` verde" è condizionato ai due fallimenti estranei documentati. Non ho eseguito il wrapper `pnpm beech test`, ma direttamente turbo e il tier workers.

# Sprint Documentation
- Introdotto il tipo `group` (`BranchType`): un oggetto di sotto-campi con nome, salvato come `TEXT` JSON nella stessa forma fisica del repeater; nessuna migrazione D1, nessun bump di `SCHEMA_FINGERPRINT_VERSION`. Assente o con tutti i sotto-campi vuoti si legge `null` (mai `{}` né `[]`).
- Nuova unica sorgente `composite-branch.ts` in core (`COMPOSITE_BRANCH_TYPES`, `SUBFIELD_DISALLOWED_TYPES`, `isCompositeBranch`, `isGroupValueEmpty`): sostituisce le due copie divergenti dei sotto-tipi vietati. `file` diventa legale come sotto-campo di `group` e `repeater` (con `accept`/`maxSize`); `repeater`, `group`, `relation` restano vietati; un `group` senza `fields` è fatale.
- L'obbligatorietà dei sotto-campi si applica solo se il gruppo è presente (`groupSchema`, unico punto); un gruppo obbligatorio vuoto è `required-field`; gli errori portano il percorso `cover.alt`.
- Media: `MEDIA_BEARING_BRANCH_TYPES` (`media-utils.ts`) è l'unica sorgente dei filtri di `extractMediaKeysFromData` e `seed-media-purge.ts`; `richtext` resta escluso. Deviazione dal piano precedente: il Task 9 originale citava un simbolo inesistente e fu ripianificato (`rejections.md`, 2026-12-16).
- Retype da/verso `group` → 422; CSV rifiutato (`content-csv-requires-flat-seed`), NDJSON lossless; `group` ha `filter`/`sort`/`search` `false` di default.
- Dashboard: solo ponte di compilazione (icona, `JsonDisplay`/`JsonEdit` temporanei, label nelle 5 lingue); il seed builder non offre `group` (Sprint 2).
- Limiti noti: i sotto-campi non sono filtrabili/ordinabili né indicizzati dalla ricerca full-text; `localized` sui sotto-campi resta fatale fino allo Sprint 3; il rilevamento "usato da" della libreria media (rami `feature/media-*`) va riallineato a `MEDIA_BEARING_BRANCH_TYPES` quando atterra; `@beechcms/cli` `sdk-parity` fallisce già per una differenza di catalogo estranea allo sprint.
