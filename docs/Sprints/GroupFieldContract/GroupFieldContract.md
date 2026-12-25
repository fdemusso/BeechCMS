# Sprint: GroupFieldContract

Serie: `stages/01_sprint_planning/output/backlog/ROADMAP.md` — Sprint 1 di 5 (**NEXT**).
Brief: `stages/00_ideation/output/feature_brief.md`.
Re-piano 2026-12-16 (`output/rejections.md`): corretto Task 9 (media). Stato lasciato dall'executor: Task 1-8 già
applicati sul ramo `feature/group-field-contract` (core `tsc` verde); da fare Task 9-14 e relativi test. I Task 1-8
non cambiano.

### Pre-Computation Analysis

**a) God Nodes (graphify CLI, grafo rigenerato 2026-12-14 con `graphify update . --force`)**

| Nodo | Sorgente | Perché conta |
|------|----------|--------------|
| `BranchType` | `packages/core/src/engine/types.ts:L16` | Unione che cambia; `graphify affected` (depth 2) restituisce 36 nodi in core. |
| `Branch` | `packages/core/src/engine/types.ts:L87` | Porta `fields` (sotto-schema), oggi documentato come solo-repeater. |
| `resolvePolicies()` | `packages/core/src/engine/privacy/policies.ts:L104` | Grado 24: DDL indici, filtri, ordinamento, ricerca, fingerprint, dashboard leggono i suoi default. |
| `schemaForBranch()` | `packages/core/src/engine/validation/schema-builders.ts:L489` | Unico dispatcher dei validatori dei valori; chiamato da `compileSeedSchema`, `repeaterSchema`, `localizedSchema`, `cache.ts`. |

`graphify explain "schemaForBranch"` → `<-- compileSeedSchema() [calls]`, `<-- repeaterSchema() [calls]`,
`<-- localizedSchema() [calls]`, `<-- cache.ts [imports]`.
`graphify explain "resolvePolicies"` → chiamato da `generateIndexes()`, `branchIndexes()`, `buildFilterableColumns()`,
`assertFilterable()`, `assertSortable()`, `validateSortColumn()`, `.getAllVectors()`, `applyPrivacy()`, `FieldEdit()`,
`schema-fingerprint.ts`.

Limite del grafo: gli import cross-package via `@beechcms/core` (api, dashboard) non sono risolti come archi. Come da
euristica di `tooling_graphify.md` (simbolo noto → lookup diretto), i consumatori di `'repeater'` e di `BranchType`
fuori da core sono stati enumerati con `grep` esatto (`'repeater'`, `Record<BranchType`, `BRANCH_TYPES`).

**b) Confini architetturali toccati**

- `@beechcms/core`
  - `engine/types.ts` — `BranchType` + `'group'`; doc di `fields`, `localized`, `minItems`/`maxItems`.
  - `engine/validation/composite-branch.ts` (nuovo) — unica sorgente del vocabolario dei sotto-campi e della regola
    "gruppo vuoto".
  - `engine/seeds/seed-validation.ts` (Fatal 10 generalizzato, Fatal 10b nuovo, messaggio di Fatal 17).
  - `engine/validation/schema-builders.ts` (`groupSchema`, item schema condiviso, `file` ammesso).
  - `engine/query/serialize.ts`, `engine/ddl/ddl.ts`, `engine/privacy/policies.ts`.
  - `engine/seeds/seed-types-generator.ts`, `engine/introspection/schema-fingerprint.ts` (solo doc).
  - `transfer/flat-seed.ts`, `dashboard-layout/seed-layout.ts`, `schema/define.ts`, `schema/manifest.types.ts` (doc).
- `apps/api`
  - `shared/utils/media-utils.ts:L131` e `features/seeds/seed-media-purge.ts:L59`: due filtri inline identici
    (`file|json|repeater`) che oggi decidono quali branch portano media; Task 9 li unifica in una costante esportata
    e vi aggiunge `group`. Da qui dipendono `extractMediaKeysFromData` (purge per entry: `handlers/delete.ts:L64`,
    `handlers/trash.ts:L149`, `jobs/retention-sweep.ts:L96`) e la purge del seed.
  - `public/query/query-builder.ts:L153`, `features/automations/filters/filter-translation.ts:L23` (mappa filtro).
  - `features/seeds/seeds.schema.ts:L16` (`BRANCH_TYPES`), `features/seeds/seeds.destructive.ts:L283-316` (retype).
  - `shared/content/constants.ts:L19` (testo `CSV_REQUIRES_FLAT_SEED`).
  - Write path, import NDJSON, entry template, automazioni `edit_field`, MCP, draft, bulk: **nessuna modifica** —
    conformi via `validateAndSanitizeSeedPayload` / `validateSeedDefinitions` / `serializeForDb`.
- `packages/testing` — `seeds/canonical.seeds.ts` (+2 branch su `posts`).
- `apps/dashboard` — solo ponte di compilazione: `features/seed-builder/lib/field-types.ts`,
  `components/fields/registry.ts`, 5 file `locales/*.json`. Nessuna nuova UX.
- Docs: `docs/build/schema-modeling.md`, `docs/reference/internal-content.md`, `CHANGELOG.md`.

**c) `graphify affected` (depth 2) — prova di controllo delle rotture**

```
affected BranchType (depth 2) → ddl.ts (BRANCH_TYPE_SQL: Record<BranchType,…> → errore di compilazione atteso),
                                localization.ts, query.ts, serialize.ts, flat-seed.ts, cache.ts (BranchFingerprint),
                                schema-builders.ts, revision-ddl.ts, seed-ddl.ts, relation-audit.ts,
                                search-support.ts, vector-extractor.ts, seed-validation.ts, tag-migration.ts,
                                kanban.ts, entry-template.ts, policies.ts, validation/index.ts, row-mapping.ts,
                                core/src/index.ts (+ i rispettivi *.test.ts)
explain schemaForBranch       → compileSeedSchema, repeaterSchema, localizedSchema, cache.ts
explain resolvePolicies       → 24 connessioni (vedi a)
grep Record<BranchType        → ddl.ts:L37 (core), seed-builder/lib/field-types.ts:L19 (dashboard)
grep switch esaustivi         → seed-types-generator.ts:L61 (`const _never: never`)
```

Rotture attese e gestite: `BRANCH_TYPE_SQL` (Task 5), `tsTypeForBranch` (Task 7), `FIELD_TYPE_ICONS` (Task 13).
Nessun altro `switch` esaustivo su `BranchType` (grep). `relation-audit.ts`, `search-support.ts`,
`vector-extractor.ts`, `revision-ddl.ts`, `row-mapping.ts`, `entry-template.ts`, `tag-migration.ts`, `cache.ts`
leggono `type` solo per rami `relation`/`text`/`richtext`/`file` o in modo generico su `fields`: un `group` vi passa
come un tipo non speciale, verificato a lettura. `vector-extractor.ts` indicizza solo i branch con `search` attivo:
i compositi hanno `search` di default `false` (Task 6), quindi i sotto-campi non entrano nella ricerca full-text
(limite documentato, Task 14).

### VETO Audit

- **YAGNI.** Nessuna tabella, nessuna migrazione D1: il `group` usa la stessa forma fisica del repeater (colonna
  `TEXT` con JSON), aggiungere o togliere sotto-campi non emette DDL. Un solo modulo nuovo (`composite-branch.ts`) che
  sostituisce due copie oggi divergenti dell'insieme dei sotto-tipi vietati (`seed-validation.ts:L199`,
  `schema-builders.ts:L420`). Nessun nuovo membro di `FilterType` (il `group` riusa la semantica del filtro `repeater`).
  Nessuna UX: lo Sprint 2 la porta; qui solo il ponte che la compilazione e la sicurezza dei dati impongono.
  La localizzazione dei sotto-campi resta rifiutata (Fatal 17) fino allo Sprint 3.
- **Botanical Invariant.** Tutte le regole vivono in `@beechcms/core`: vocabolario e regola di vuoto in
  `composite-branch.ts`, validità del seed in `validateSeedDefinitions`, validità del valore in `groupSchema`,
  forma su DB in `serializeForDb`/`deserializeFromDb`. API, import, MCP, CLI, automazioni e dashboard non aggiungono
  regole. Nessuna query D1 nuova; nessuna query bypassa `apiToDb`/`dbToApi`. I seed canonici usano id `br_12`,
  `br_13`, sotto-campi `br_12a…`, mai alias come riferimento persistente.
- **VSA.** API: `shared/utils`, `public/query`, `features/seeds` (file propri), `features/automations` (file
  proprio); nessun import nuovo tra feature. Dashboard: `features/seed-builder/lib` e `components/fields` (condiviso),
  importano solo da `@beechcms/core` e `@/components`.
- **Cloudflare purity.** Solo codice puro in core; nessun job, nessun ORM, nessun cambio DDL fuori dal motore.
- **Esito:** nessuna violazione. Piano approvato.

HANDOFF -> caveman_coder

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Ogni pezzo della serie (seed builder, editor, localizzazione dei sotto-campi, modelli `image`/`seo`/`cta`) legge un
`group` dal motore: il tipo, la forma del valore (oggetto, mai array; assente = `null`), le regole sui sotto-campi
(`file` ammesso, obbligatorietà imposta lato server) e il trattamento nel rilevamento media. Finché il contratto non è
stabile in `@beechcms/core` non c'è nulla su cui costruire, e una forma sbagliata qui diventa contratto pubblico (il
caso `cover[0].image` che il brief vuole evitare).

Aggiungere un membro a `BranchType` rompe la compilazione di `ddl.ts`, del generatore di tipi e della dashboard nello
stesso istante: lo sprint porta con sé il ponte minimo della dashboard, così che ogni merge su `devs` resti verde.

- **Botanical Engine:** core è l'unica autorità su seed (boot/apply), valori (scrittura) e forma su DB. Nessun
  consumatore duplica le regole; le due copie oggi divergenti dei sotto-tipi vietati vengono unificate.
- **VSA:** le modifiche API stanno nei file proprietari degli slice; nessuna logica di dominio si sposta in api o
  dashboard.
- **Nessuna migrazione (brief §2.1):** i seed esistenti, compresi i repeater con `maxItems: 1`, restano identici
  byte per byte nella forma e nel fingerprint (nessun bump di `SCHEMA_FINGERPRINT_VERSION`).

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Core — tipo**
- `types.ts:L16`: `BranchType` = 10 membri, ultimo `'repeater'`.
- `types.ts:L191-198`: `fields?: Branch[]` documentato come solo-repeater, "no nested `repeater`, `relation`, or
  `file`". `types.ts:L155-163`: `localized` "never on repeater sub-fields". `types.ts:L200-218`: `minItems`/`maxItems`.

**Core — validazione del seed (boot / apply)**
- `seed-validation.ts:L197-237` Fatal 10: solo `branch.type === 'repeater'`; insieme locale
  `REPEATER_DISALLOWED_SUBTYPES = {repeater, relation, file}` (`L199`); controlla id/alias dei sotto-campi.
- `L277-310` Fatal 11 / Warning 10: `minItems`/`maxItems` su tipo ≠ `repeater` → warning "repeater-only".
- `L382-417` Fatal 17: un sotto-campo con `localized` ≠ `false` è fatale (`L407-414`), qualunque sia il contenitore
  (itera `branch.fields` di ogni branch).
- `fields` non vuoto non è richiesto oggi per il repeater.
- Chiamanti: seeds API (`seeds.helpers.ts`), MCP (`seeds.mcp.ts`), CLI `validate`, manifest — nessuno da toccare.
- Generici su `fields` (nessun ramo per tipo): `candidate-ids.ts:L40`, `seeds.helpers.ts:L67-79,L353`,
  `tag-options.ts:L103-117`, `seed-definition-diff.ts:L29-33`.

**Core — validazione dei valori (scrittura)**
- `schema-builders.ts:L420` seconda copia di `REPEATER_DISALLOWED_SUBTYPES`; `repeaterSchema` (`L429-466`):
  shape `z.object` dei sotto-campi via `schemaForBranch(sub, options)`, required per `options.operation`
  (`requiredOnCreate`/`requiredOnUpdate`) solo se `options.enforceRequiredFields`, `superRefine` con
  `isEffectivelyEmpty` → issue `path: [sub.alias]`, `Expected non-empty(required)` (issue #444); chiavi sconosciute
  rimosse da `z.object` (rinomina/rimozione sotto-campo). Poi `z.array` + min/max e `withEmptyPreprocessing`.
- `withEmptyPreprocessing` (`L60-71`): `''` → `null`/`undefined` secondo `allowNull`; `null` passa solo se
  `allowNull`.
- `fileSchema(branch, allowNull)` (`L366-414`): legge `fileOptions` del branch passato (`accept`, `maxSize`
  dichiarato) → funziona invariato su un sotto-campo.
- `BRANCH_SCHEMA_BUILDERS` (`L469-480`): nessuna voce `group` → `schemaForBranch` lancerebbe `Unhandled branch type`.
- `isEffectivelyEmpty` (`emptiness.ts:L18`): `null`/`undefined`, stringa pulita vuota, array vuoto, oggetto senza
  chiavi, richtext vuoto. `false` NON è vuoto.
- `detectMissingRequired` (`validation/index.ts:L137-192`): obbligatorietà di primo livello su `parsedData[alias]`.
- Percorso dell'errore: `buildFieldPath(issuePath)` (`validation/index.ts:L376`) → `ValidationDetail.field`.
- `allowNull`: `false` in create (`create.ts:L72`), public-add, import, entry template; `true` in update, draft,
  bulk, kanban-move, public-edit, automazioni.

**Core — forma su DB e derivati**
- `serialize.ts:L127-128`: repeater → `JSON.stringify(array | [])`; `L146-150`: repeater letto → array o `[]`.
- `ddl.ts:L37` `BRANCH_TYPE_SQL: Record<BranchType, BranchSqlDef>`; `L47` repeater `TEXT`.
- `policies.ts:L106-118`: `isRepeater` → default `filter`/`sort`/`search` = `false`.
- `seed-types-generator.ts:L55-60` repeater → `Array<{ … }>`; `L61-65` guardia di esaustività `never`.
- `schema-fingerprint.ts:L49-50,L92`: `fields` proiettato ricorsivamente per qualsiasi tipo.
- `flat-seed.ts:L14-20` `NON_FLAT_BRANCH_TYPES` (senza `group`).
- `query.ts:L366-370`: `is_empty`/`is_not_empty` per `FilterType` `tags|json|repeater` tratta `NULL`, `'[]'`, `'{}'`.
- `seed-layout.ts:L140` `CARD_FORBIDDEN_TYPES = {richtext, json, repeater}`.
- `kanban.ts:L63-65` `NON_AXIS_TYPES`: irrilevante, `isAxisCandidate` accetta solo tags/boolean.
- `define.ts:L57-77` `defineField.repeater` con `fields` obbligatorio.

**API**
- Nessuna costante condivisa esiste (verificato con grep): `extractMediaKeysFromData` (`media-utils.ts:L124-137`)
  filtra con `type !== 'file' && !== 'json' && !== 'repeater'` (`L131`, nessun `richtext`), e
  `seed-media-purge.ts:L58-60` ripete lo stesso filtro per scegliere le colonne da leggere. La scansione ricorsiva
  (`collectMediaKeysRecursive`, `L62-112`) attraversa oggetti e array: un `file` dentro repeater è già trovato se il
  branch passa il filtro. Consumatori di `extractMediaKeysFromData`: `content/handlers/delete.ts:L64`,
  `handlers/trash.ts:L149`, `jobs/retention-sweep.ts:L96`, `seed-media-purge.ts:L66`. I template sono scansionati
  su tutti i valori (`extractMediaKeysFromValue`, `shared/storage/entry-template-media.ts:L27`), senza filtro per tipo.
- **Rilevamento "usato da" della libreria media: assente da questo albero.** `d1-media-usage.repository.ts`,
  `cached-media-usage.repository.ts`, `media-usage.repository.ts` e la feature `media-library` esistono solo sui
  rami `feature/media-*` non mergiati in `devs`; il piano precedente li citava per errore. Non si toccano qui: quando
  quei rami atterreranno, il loro rilevamento va riallineato alla costante del Task 9 (nota in Sezione 7).
- Copertura media esistente per il repeater: `seeds/test/integration/seed-repeater-media-purge.integration.test.ts`
  (D1 e R2 reali, purge di un seed con media in `repeater` e `json`): è il modello per il test del `group`.
- `query-builder.ts:L153-154` e `filter-translation.ts:L16-25`: `repeater` → `FilterType 'repeater'`, default `'text'`.
- `seeds.schema.ts:L16-19` `BRANCH_TYPES` (enum di `newType` del retype); `seeds.destructive.ts:L310-316` rifiuta
  il retype da/verso `repeater` con 422.
- `constants.ts:L19` `CSV_REQUIRES_FLAT_SEED` elenca i tipi non piatti.
- `public-routes.ts:L39-63` (`GET /:seed/schema`) non proietta `fields` nemmeno per il repeater: invariato.

**Dashboard (solo per il ponte)**
- `field-types.ts:L15-30`: `FIELD_TYPES` (scelta rapida) e `FIELD_TYPE_ICONS: Record<BranchType, Icon>`.
- `registry.ts:L41-62`: senza registrazione un tipo cade su `DefaultEdit` (input di testo) → salverebbe una stringa
  su un `group`.
- `locales/*.json`: `seedBuilder.fieldTypes.repeater` (it "Ripetitore").

**Test esistenti di riferimento**
- `packages/core/src/engine/validation/schema-builders.test.ts`, `engine/seeds/seed-validation.test.ts`,
  `engine/query/serialize.test.ts`, `engine/seeds/seed-types-generator.test.ts`,
  `engine/introspection/schema-fingerprint.test.ts`, `transfer/flat-seed.test.ts`, `engine/privacy/policies.test.ts`.
- `apps/api/src/features/content/test/integration/content-repeater.integration.test.ts` (forma della suite:
  `defineSeed` locali + harness), `features/media-library/test/integration/media-library-unused-sources.integration.test.ts`,
  `features/seeds/test/integration/seed-repeater.integration.test.ts`.
- Seed canonici: `packages/testing/src/seeds/canonical.seeds.ts` (`posts` ha `br_01…br_11`, 48 file consumatori).

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Creati
- `packages/core/src/engine/validation/composite-branch.ts`
- `packages/core/src/engine/validation/composite-branch.test.ts`
- `apps/api/src/features/content/test/integration/content-group.integration.test.ts`

Modificati — core
- `packages/core/src/engine/types.ts`
- `packages/core/src/engine/validation/index.ts` (re-export)
- `packages/core/src/engine/seeds/seed-validation.ts` (+ `.test.ts`)
- `packages/core/src/engine/validation/schema-builders.ts` (+ `.test.ts`)
- `packages/core/src/engine/query/serialize.ts` (+ `.test.ts`)
- `packages/core/src/engine/ddl/ddl.ts`
- `packages/core/src/engine/privacy/policies.ts` (+ `.test.ts`)
- `packages/core/src/engine/seeds/seed-types-generator.ts` (+ `.test.ts`)
- `packages/core/src/engine/introspection/schema-fingerprint.ts` (solo doc) (+ `.test.ts`)
- `packages/core/src/transfer/flat-seed.ts` (+ `.test.ts`)
- `packages/core/src/dashboard-layout/seed-layout.ts`
- `packages/core/src/schema/define.ts` (+ `define.test.ts`), `packages/core/src/schema/manifest.types.ts` (doc)

Modificati — api
- `apps/api/src/shared/utils/media-utils.ts` (+ `media-utils.test.ts`)
- `apps/api/src/features/seeds/seed-media-purge.ts` (+ `seeds/test/integration/seed-repeater-media-purge.integration.test.ts`)
- `apps/api/src/public/query/query-builder.ts` (+ `.test.ts`)
- `apps/api/src/features/automations/filters/filter-translation.ts`
- `apps/api/src/features/seeds/seeds.schema.ts`, `apps/api/src/features/seeds/seeds.destructive.ts`
- `apps/api/src/shared/content/constants.ts`
- `apps/api/src/features/seeds/test/integration/seed-repeater.integration.test.ts`

Modificati — testing, dashboard, docs
- `packages/testing/src/seeds/canonical.seeds.ts`
- `apps/dashboard/src/features/seed-builder/lib/field-types.ts`, `apps/dashboard/src/components/fields/registry.ts`
- `apps/dashboard/src/locales/{it,en,de,fr,es}.json`
- `docs/build/schema-modeling.md`, `docs/reference/internal-content.md`, `CHANGELOG.md`
- Generati: `packages/mcp/resources/**` (build MCP), `docs/api/**` (typedoc)

Escluso: qualsiasi UX nuova della dashboard, localizzazione dei sotto-campi, modelli di seed, guida (Sprint 2–5).

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### Task 1 — Tipo `group` e documentazione di `Branch`

File: `packages/core/src/engine/types.ts`.

- `L16`: `export type BranchType = 'text' | 'number' | 'boolean' | 'json' | 'date' | 'richtext' | 'file' | 'tags' | 'relation' | 'repeater' | 'group'`
- Riscrivere i docblock (solo prosa, nessun cambio di forma):
  - `fields` (`L191-198`): sotto-schema di `repeater` (ogni elemento dell'array) e di `group` (l'unico oggetto);
    sotto-campi: tutti i tipi tranne `repeater`, `group`, `relation`; regola in `composite-branch.ts`, imposta da
    `seed-validation.ts` e `schema-builders.ts`; obbligatorio e non vuoto per `group`.
  - `localized` (`L155-163`): "never on sub-fields of `repeater` or `group`" (fino allo Sprint 3).
  - `minItems`/`maxItems`: invariati ("repeater-only"); aggiungere che un `group` non li accetta (warning).

### Task 2 — Modulo `composite-branch.ts` (unica sorgente)

File: crea `packages/core/src/engine/validation/composite-branch.ts` (header SPDX MIT come `file-branch.ts`).
Re-export dal barrel della validazione accanto a `resolveFileOptions` (`validation/index.ts:L13-14`), così che arrivi
in `@beechcms/core` (lo userà la dashboard nello Sprint 2).

Building block esatti:

```ts
/** Branch types whose value is a JSON document of named sub-fields (`fields`). */
export const COMPOSITE_BRANCH_TYPES: ReadonlySet<BranchType>   // = { 'repeater', 'group' }

/** Types a sub-field of a composite branch may NOT have: no nesting, no foreign keys. */
export const SUBFIELD_DISALLOWED_TYPES: ReadonlySet<BranchType> // = { 'repeater', 'group', 'relation' }

export function isCompositeBranch(branch: Pick<Branch, 'type'>): boolean

/**
 * True when a `group` value carries nothing: null, undefined, '' or a plain object whose every DECLARED sub-field
 * is effectively empty. A boolean sub-field counts as empty when it is `false`.
 */
export function isGroupValueEmpty(value: unknown, fields: readonly Branch[]): boolean
```

Regole di `isGroupValueEmpty`:
- `null`, `undefined`, `''` → `true`.
- oggetto semplice (`isPlainObject`, `primitives.ts`) → `true` se per ogni `sub` di `fields`:
  `isEffectivelyEmpty(value[sub.alias], sub.type)` oppure (`sub.type === 'boolean'` e il valore è `false`). Le chiavi
  non dichiarate non contano. `fields` vuoto → `true`.
- qualsiasi altro valore (array, numero, stringa non vuota, booleano) → `false`, così lo schema segnala l'errore di
  tipo invece di ingoiarlo.
- Perché `false` conta come vuoto: un form vuoto con un interruttore spento non deve rendere "presente" un gruppo
  facoltativo e far scattare i suoi sotto-campi obbligatori (brief §2.4).

### Task 3 — Validazione del seed

File: `packages/core/src/engine/seeds/seed-validation.ts`.

- **Fatal 10** (`L197-237`): applicare a ogni branch con `isCompositeBranch(branch)`; sostituire l'insieme locale
  `L199` con `SUBFIELD_DISALLOWED_TYPES`. Messaggio del tipo vietato:
  `` `branch '${alias}': sub-field '${sub.alias}' has disallowed type '${sub.type}'. Sub-fields of a ${branch.type} cannot be 'repeater', 'group' or 'relation'.` ``
  Controlli di id/alias invariati (formato, unicità per contenitore). Un `file` sotto-campo diventa legale.
- **Fatal 10b** (nuovo, nello stesso blocco): `branch.type === 'group'` con `fields` assente o vuoto →
  `` `branch '${alias}': a group needs at least one sub-field in 'fields'.` `` (il repeater resta com'è: nessuna
  regola nuova su seed esistenti).
- **Riservati sui sotto-campi:** nessuna regola nuova. I sotto-campi non sono colonne SQL (`BranchItemRow` li tratta
  così, `repeater-branch-item.tsx:L70-72`): `reservedBranchAliasReason` resta solo di primo livello.
- **Warning 10** (`L286-291`): testo "(repeater-only)" invariato; vale già per `group` (tipo ≠ `repeater`).
- **Fatal 17** (`L407-414`): logica invariata (qualsiasi sotto-campo `localized` ≠ `false` è fatale); messaggio
  `` `… cannot be localized. Sub-fields of a repeater or group are never localized.` ``. Lo Sprint 3 la rivede.

### Task 4 — Validazione dei valori

File: `packages/core/src/engine/validation/schema-builders.ts`.

- Eliminare `REPEATER_DISALLOWED_SUBTYPES` (`L416-420`); usare `SUBFIELD_DISALLOWED_TYPES` dal Task 2. Un sotto-campo
  `file` passa quindi da `schemaForBranch` → `fileSchema(sub, …)` con `accept`/`maxSize` del sotto-campo, stesse
  regole e stessi limiti noti del primo livello (dimensione dichiarata dal client).
- Estrarre da `repeaterSchema` (`L430-453`) una funzione privata
  `compositeObjectSchema(fields: Branch[], options: ResolvedOptions): z.ZodTypeAny` che costruisce lo `z.object` dei
  sotto-campi (filtrati da `SUBFIELD_DISALLOWED_TYPES`), il calcolo dei required per `options.operation` /
  `enforceRequiredFields` e il `superRefine` di `isEffectivelyEmpty` (commento #444 spostato con lei).
  `repeaterSchema` la usa per l'item: comportamento identico (i test esistenti del repeater non cambiano).
- Nuova `groupSchema(branch, options)`, registrata in `BRANCH_SCHEMA_BUILDERS` (`group: (branch, options) => groupSchema(branch, options)`):
  - preprocess: se `isGroupValueEmpty(val, branch.fields ?? [])` → fallback (`null` se `options.allowNull`, altrimenti
    `undefined`). Diverso da `withEmptyPreprocessing`: qui anche `null` con `allowNull: false` diventa `undefined`,
    così un payload letto (`cover: null`) e rimandato in create non dà 400.
  - un valore non oggetto semplice (array compreso) → issue `Expected object` sul percorso del branch.
  - altrimenti `compositeObjectSchema(branch.fields ?? [], options)`; wrapping `optional()` / `nullable()` come in
    `withEmptyPreprocessing`.
  - output: oggetto con le sole chiavi dichiarate che hanno un valore; chiavi sconosciute rimosse (stessa regola del
    repeater).
  - errori di un sotto-campo: path `[alias, subAlias]` → `ValidationDetail.field` costruito da `buildFieldPath`
    (`validation/index.ts:L376`), quindi l'errore è del sotto-campo, non dell'entry.
- Obbligatorietà di primo livello: nessuna modifica a `detectMissingRequired`. Un `group` obbligatorio con valore
  vuoto esce dal preprocess come `null`/`undefined` → `isEffectivelyEmpty` → `required-field` (create e update). Un
  `group` facoltativo vuoto non valida i suoi sotto-campi (brief §2.4).
- Update: il valore del `group` sostituisce per intero quello salvato (stessa semantica del repeater; il merge per
  lingua arriva nello Sprint 3). `null` con `allowNull: true` svuota la colonna.
- Doc di `localizedSchema` (`L497-499`): "repeater and group sub-fields".
- `validation/cache.ts:L108-111`: nessuna modifica (`sub` e il tipo entrano già nella chiave).

### Task 5 — Forma su DB e DDL

- `serialize.ts` `serializeForDb` (`L127-128`): `case 'group'`: oggetto semplice con almeno una chiave →
  `JSON.stringify(value)`; qualsiasi altra cosa → `null`. Aggiornare il commento `L81`.
- `deserializeFromDb` (`L145-150`, dopo il controllo `null`): `case 'group'`: stringa → `parseJsonSafe`; oggetto
  semplice → oggetto; altrimenti (stringa vuota, JSON non valido, array) → `null`. Mai `{}` e mai `[]` in uscita: un
  gruppo assente si legge `null` in dashboard, API pubblica e SDK (decisione richiesta dal brief §4).
- `ddl.ts:L47`: `group: { sqlType: 'TEXT' }, // Serialized JSON object of named sub-fields`.
  Nessun indice: `generateIndexes`/`branchIndexes` leggono `resolvePolicies` (Task 6).

### Task 6 — Default delle policy

File: `packages/core/src/engine/privacy/policies.ts:L106`.
- `const isRepeater = branch.type === 'repeater'` → `const isComposite = isCompositeBranch(branch)` e uso nei tre
  default `L116-118`. Effetto: un `group` ha `filter`/`sort`/`search` `false` di default (brief §2.10). Override
  espliciti invariati come per il repeater. Classificazione e `public` valgono per l'intero campo.

### Task 7 — Generatore di tipi, fingerprint, manifest

- `seed-types-generator.ts`: fattorizzare l'oggetto inline del repeater (`L56-58`) in una funzione privata
  `objectTypeFor(fields: Branch[]): string` (→ `{ a: T; b?: U }`, `optional()` e `propName()` esistenti).
  `case 'repeater'` → `Array<${objectTypeFor(…)}>`; `case 'group'` → `objectTypeFor(…)`. La guardia `never` resta.
  Esempio atteso: `cover?: { image: string; alt: string; caption?: string }`.
- `schema-fingerprint.ts:L49`: doc "Repeater and group sub-fields". Nessun cambio di proiezione, nessun bump di
  `SCHEMA_FINGERPRINT_VERSION` (i seed senza `group` mantengono il fingerprint).
- `define.ts:L57-77`: `defineField.group` con la stessa firma di `repeater`:
  `group: (input: Omit<ManifestBranch, 'type' | 'fields'> & { fields: ManifestBranch[] }): ManifestBranch => …`.
  Doc `L57-60`: "`relation`, `repeater` and `group` narrow their input". `manifest.types.ts:L28`: "`repeater` and
  `group` sub-fields".

### Task 8 — CSV, card, filtri

- `flat-seed.ts:L14-20`: aggiungere `'group'` a `NON_FLAT_BRANCH_TYPES` (brief §2.11: CSV rifiutato con
  `csv_requires_flat_seed`, NDJSON disponibile).
- `constants.ts:L19`: `'CSV cannot represent relation, repeater, group, tags or json fields — request format=ndjson'`.
- `seed-layout.ts:L140`: `'group'` in `CARD_FORBIDDEN_TYPES`.
- `query-builder.ts:L153` e `filter-translation.ts:L23`: `case 'group'` mappato a `'repeater'` (stessa colonna JSON,
  stesso `is_empty`/`is_not_empty` di `query.ts:L366-370`, che già tratta `'{}'`). Nessun nuovo `FilterType`. Gli
  altri operatori restano bloccati da `filter: false` (Task 6), come per il repeater.

### Task 9 — Media

Decisione: estrarre UNA costante condivisa invece di editare due filtri inline: oggi i due filtri sono copie che
devono restare identiche, e il rilevamento "usato da" dei rami `feature/media-*` dovrà riusarla.

File: `apps/api/src/shared/utils/media-utils.ts`.
- Nuovo export (dopo i pattern, prima di `safeDecodeKey`):
  `export const MEDIA_BEARING_BRANCH_TYPES: ReadonlySet<BranchType> = new Set<BranchType>(['file', 'json', 'repeater', 'group'])`
  con docblock: i branch il cui valore può contenere URL `/api/media/…`; `richtext` resta escluso come oggi (cambio di
  comportamento fuori ambito). Importare `BranchType` da `@beechcms/core` (già importa `Seed` da lì, `L11`).
- `L131`: sostituire la condizione con `if (!MEDIA_BEARING_BRANCH_TYPES.has(branch.type)) continue`.
- Docblock `L116` (`Cerca nei campi file, json e repeater`): aggiungere `group`.

File: `apps/api/src/features/seeds/seed-media-purge.ts`.
- `L59`: `.filter(branch => MEDIA_BEARING_BRANCH_TYPES.has(branch.type))`, import dal modulo già usato a `L13`.
  Senza questa riga il job di purge non leggerebbe la colonna del `group` e i suoi file resterebbero orfani in R2
  dopo l'eliminazione del seed.

Effetto: purge per entry (`delete.ts`, `trash.ts`, `retention-sweep.ts`) e purge del seed trattano `group` come
portatore di media; la scansione ricorsiva trova già un `file` dentro un oggetto. Nessuna modifica a
`entry-template-media.ts` (scansiona ogni valore senza filtro per tipo). Il rilevamento "usato da" non fa parte di
questo albero (Sezione 2): nessuna riga qui lo tocca.

### Task 10 — Retype e enum dei tipi

- `seeds.schema.ts:L16-17`: `'group'` in coda a `BRANCH_TYPES`.
- `seeds.destructive.ts:L310-316`: rifiutare il retype da/verso `group` come per `repeater` (stesso 422 e stesso
  `type`), detail `"Retyping to or from 'repeater' or 'group' is not supported."`; doc `L283-284` allineato.

### Task 11 — Seed canonici

File: `packages/testing/src/seeds/canonical.seeds.ts`, seed `posts`, in coda a `br_11`:

```ts
{
  id: 'br_12', alias: 'cover', label: 'Cover', type: 'group', policies: { public: true },
  fields: [
    { id: 'br_12a', alias: 'image', label: 'Image', type: 'file', fileOptions: { accept: 'image' }, requiredOnCreate: true, requiredOnUpdate: true },
    { id: 'br_12b', alias: 'alt', label: 'Alt text', type: 'text', requiredOnCreate: true, requiredOnUpdate: true },
    { id: 'br_12c', alias: 'caption', label: 'Caption', type: 'text' },
  ],
},
{
  id: 'br_13', alias: 'gallery', label: 'Gallery', type: 'repeater', policies: { public: true },
  fields: [
    { id: 'br_13a', alias: 'image', label: 'Image', type: 'file', fileOptions: { accept: 'image' }, requiredOnCreate: true, requiredOnUpdate: true },
    { id: 'br_13b', alias: 'alt', label: 'Alt text', type: 'text' },
  ],
},
```

Entrambi facoltativi: nessun create esistente cambia esito. L'executor esegue l'intera suite e aggiorna solo le
aspettative che enumerano i branch di `posts` (conteggi, proiezioni pubbliche, tipi generati), spiegandolo nella PR.

### Task 12 — Docs e CHANGELOG

- `docs/build/schema-modeling.md`: `L91` aggiunge `group` all'elenco; `L98` `localized` "never sub-fields of repeater
  or group"; `L104` `fields` richiesto per `repeater` e `group`, sotto-tipi vietati `repeater`, `group`, `relation`
  (`file` ammesso, con `accept`/`maxSize`); riga nuova nella tabella dei tipi accanto a `L118`:
  `group` → `TEXT (JSON Object)`, "Un oggetto singolo con chiavi con nome (immagine + alt, blocco SEO)", esempio
  `fields: [{ image: file }, { alt: text }]`; `L246` retype vietato anche per `group`. Un paragrafo breve: valore
  oggetto (mai array), assente = `null`, gruppo con tutti i sotto-campi vuoti = assente, obbligatorietà dei
  sotto-campi solo se il gruppo è presente, niente filtro/ordinamento per sotto-campo, CSV non disponibile, sotto-campi
  non indicizzati dalla ricerca full-text. La guida completa è lo Sprint 5.
- `docs/reference/internal-content.md`: `L84`, `L180` (flat-seed, `group`), `L420` (purge: `file`, `json`,
  `repeater`, `group`), `L733` (espressioni dei template rifiutate anche dentro un `group`).
- `CHANGELOG.md`: voce "Unreleased" → "Added": tipo `group`, `file` nei sotto-campi di `group` e `repeater`,
  `defineField.group`. Nessuna nota di rottura (additivo).
- Rigenerare `packages/mcp/resources` (build MCP) e `docs/api` (typedoc): Sezione 5.

### Task 13 — Ponte di compilazione dashboard (nessuna UX nuova)

- `field-types.ts:L19-30`: `group: Box` in `FIELD_TYPE_ICONS` (`Box` esiste in reicon, già in
  `DASHBOARD_ICON_NAMES`). `FIELD_TYPES` (`L15-17`) **invariato**: il seed builder non offre `group` (Sprint 2).
- `registry.ts`: `registerDisplay('group', JsonDisplay)` e `registerEdit('group', JsonEdit)` con un commento
  "temporary until the group renderer exists". Perché: senza registrazione `DefaultEdit` salverebbe una stringa su un
  `group` creato da API; `JsonEdit` emette un oggetto, che `groupSchema` valida.
- `locales/{it,en,de,fr,es}.json`: `seedBuilder.fieldTypes.group` (it "Gruppo", en "Group", de "Gruppe",
  fr "Groupe", es "Grupo") per i punti che mostrano il tipo di un branch esistente.
- Nessuna modifica a `repeater-generic-item.tsx` / `repeater-branch-item.tsx` (Sprint 2). Nota per l'executor: un
  `file` dentro una riga di repeater non è mostrato dall'editor ma `GenericItemRow.setField` conserva il resto del
  record, quindi il valore sopravvive a un salvataggio.

### Task 14 — Test

Tutti nel tier unit salvo dove indicato. Fixture: oggetti `Branch`/`Seed` scritti a mano sono ammessi solo come input
malformato (testing_conventions 3.5); per i casi validi usare `CANONICAL_SEEDS` (`posts.cover`, `posts.gallery`) dove
il test lavora su un seed completo, e branch minimi dove il soggetto è una funzione pura su un singolo branch (stile
dei file esistenti).

`packages/core/src/engine/validation/composite-branch.test.ts` (unit, nuovo)
- `isGroupValueEmpty` restituisce true per null, undefined, stringa vuota e oggetto senza chiavi dichiarate valorizzate.
- `isGroupValueEmpty` restituisce true per un oggetto i cui sotto-campi sono stringhe di soli spazi e un booleano false.
- `isGroupValueEmpty` restituisce false quando un solo sotto-campo dichiarato ha un valore.
- `isGroupValueEmpty` ignora le chiavi non dichiarate nel calcolo.
- `isGroupValueEmpty` restituisce false per un array, così lo schema può rifiutarlo come tipo sbagliato.
- `isCompositeBranch` è true per repeater e group e false per json e file.

`packages/core/src/engine/seeds/seed-validation.test.ts` (unit)
- un `group` con un sotto-campo `file` non produce issue fatali.
- un `repeater` con un sotto-campo `file` non produce issue fatali.
- un `group` con un sotto-campo `group`, `repeater` o `relation` produce un'issue fatale per ciascuno (matrice).
- un `group` senza `fields` o con `fields: []` produce un'issue fatale.
- un `repeater` con `fields: []` resta valido (nessuna regola nuova sui seed esistenti).
- id duplicati o alias non validi dentro un `group` sono fatali come nel repeater.
- un sotto-campo `localized: true` dentro un `group` è fatale.
- `minItems` su un `group` produce un warning non fatale.

`packages/core/src/engine/validation/schema-builders.test.ts` (unit, via `validateAndSanitizeSeedPayload` come i test
del repeater esistenti)
- un `group` valido viene restituito come oggetto con le sole chiavi dichiarate.
- un `group` inviato come array è rifiutato con dettaglio sul campo del gruppo.
- un `group` presente senza un sotto-campo obbligatorio produce un dettaglio sul percorso del sotto-campo.
- un `group` facoltativo con tutti i sotto-campi vuoti (e un booleano false) è accettato e non salvato.
- un `group` obbligatorio con tutti i sotto-campi vuoti è rifiutato come `required-field`.
- `null` su un `group` in create (`allowNull: false`) è trattato come assente, non come errore di tipo.
- `requiredOnUpdate` di un sotto-campo vale in update quando il gruppo è inviato.
- un sotto-campo `file` con estensione fuori da `accept` è rifiutato sul percorso del sotto-campo.
- un sotto-campo `file` con dimensione dichiarata oltre `maxSize` è rifiutato.
- un sotto-campo `file` dentro un `repeater` è validato con le stesse regole e il valore torna come URL.
- con `enforceRequiredFields: false` i sotto-campi obbligatori di un gruppo non sono controllati.

`packages/core/src/engine/query/serialize.test.ts` (unit)
- un `group` con chiavi si serializza come JSON di oggetto e torna identico in lettura.
- un `group` vuoto, `null` o non oggetto si serializza `null`.
- in lettura `NULL`, stringa vuota, JSON non valido e array JSON restituiscono `null` per un `group`.

`packages/core/src/engine/privacy/policies.test.ts` (unit)
- un `group` senza policy esplicite ha filter, sort e search false.

`packages/core/src/engine/seeds/seed-types-generator.test.ts` (unit)
- un `group` genera un tipo oggetto con opzionalità per sotto-campo, non un `Array<…>`.
- un `repeater` con sotto-campo `file` genera `Array<{ image: string; … }>`.

`packages/core/src/engine/introspection/schema-fingerprint.test.ts` (unit)
- lo stesso seed con un branch `group` e con un branch `repeater` di uguali sotto-campi produce fingerprint diversi.

`packages/core/src/transfer/flat-seed.test.ts` (unit)
- un seed con un `group` non è piatto e `checkFormatCompatibility` per csv lo elenca tra i branch non piatti.

`packages/core/src/schema/define.test.ts` (unit)
- `defineField.group` produce `type: 'group'` e porta `fields`.
- `defineField.group` senza `fields` non compila (`@ts-expect-error`, come il test del repeater `L66-68`).

`apps/api/src/shared/utils/media-utils.test.ts` (unit)
- `extractMediaKeysFromData` estrae la chiave dal sotto-campo `file` di un `group` (dato deserializzato e dato grezzo
  da DB, come i due test del repeater a `L154` e `L167`).
- `extractMediaKeysFromData` continua a ignorare un branch `text` che contiene un URL media (il filtro non si allarga).
- `MEDIA_BEARING_BRANCH_TYPES` contiene esattamente `file`, `json`, `repeater`, `group`.

`apps/api/src/public/query/query-builder.test.ts` (unit)
- un branch `group` mappa a `FilterType` `'repeater'`.

`apps/api/src/features/content/test/integration/content-group.integration.test.ts` (integration, real D1; seed
canonici via harness, `createBeechApp({ seeds: [] })` come il template §9.1; fixture `posts.cover` / `posts.gallery`)
- `POST /api/content/posts` con `cover` completo risponde 201 e la lettura restituisce `cover` come oggetto.
- `POST` con `cover` senza `alt` risponde 400 con `errors[].field` sul percorso di `cover.alt` e nessuna riga creata.
- `POST` senza `cover` crea l'entry e la lettura restituisce `cover: null`.
- `PATCH` con `cover: null` svuota il gruppo e la lettura restituisce `null`.
- `GET /api/v1/public/posts/:id` restituisce `cover` come oggetto con chiavi con nome.
- `POST` con `gallery` che contiene un `file` per elemento risponde 201 e la lettura restituisce l'array di oggetti.
- l'export `format=csv` di `posts` risponde con `content-csv-requires-flat-seed`; `format=ndjson` trasporta `cover`
  senza perdita.

`apps/api/src/features/seeds/test/integration/seed-repeater-media-purge.integration.test.ts` (integration, D1 e R2
reali; stessa struttura del test esistente con un `defineSeed` locale che ha un `group` con sotto-campo `file`)
- l'eliminazione definitiva di un seed con un `group` che contiene un sotto-campo `file` mette in coda e cancella da R2
  il file referenziato (nessun orfano dopo il job).
- un file referenziato dal `group` di un entry nel cestino viene cancellato da R2 allo svuotamento del cestino.

`apps/api/src/features/seeds/test/integration/seed-repeater.integration.test.ts` (integration)
- il retype di un branch `group` risponde 422 e la definizione resta invariata.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

Dalla root del repo, in ordine:

```bash
pnpm --filter @beechcms/core build
pnpm --filter @beechcms/testing build
cd packages/core && npx tsc --noEmit && cd ../..
cd apps/api && npx tsc --noEmit && cd ../..
cd apps/dashboard && npx tsc --noEmit && cd ../..
pnpm --filter @beechcms/mcp build          # rigenera packages/mcp/resources dai docs
pnpm beech test --diff
pnpm beech test                            # suite completa: i seed canonici toccano 48 file di test
pnpm lint
pnpm docs:generate                         # typedoc: docs/api/@beechcms/core (BranchType, Branch, nuovi export)
pnpm docs:check
```

Nessuna migrazione D1: `pnpm beech db:migrate` non è richiesto.

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] `BranchType` contiene `'group'`; `COMPOSITE_BRANCH_TYPES`, `SUBFIELD_DISALLOWED_TYPES`, `isCompositeBranch`,
      `isGroupValueEmpty` sono esportati da `@beechcms/core` con le firme del Task 2.
- [ ] Nessuna copia locale dell'insieme dei sotto-tipi vietati resta in `seed-validation.ts` o `schema-builders.ts`.
- [ ] Un seed con `group` senza `fields` è fatale; `group`, `repeater`, `relation` come sotto-campo sono fatali;
      `file` come sotto-campo di `group` e `repeater` è valido; i seed esistenti producono le stesse issue di prima.
- [ ] Un `group` si scrive e si legge come oggetto, mai come array; assente o tutto vuoto = `null` in lettura.
- [ ] L'obbligatorietà dei sotto-campi vale per dashboard, API, SDK, MCP (unico punto: `groupSchema`) solo quando il
      gruppo è presente; un gruppo obbligatorio vuoto è `required-field`.
- [ ] Un errore di sotto-campo riporta il percorso del sotto-campo, non dell'entry.
- [ ] `accept` e `maxSize` valgono sui sotto-campi `file` come al primo livello.
- [ ] `group` ha `filter`/`sort`/`search` `false` di default; nessun indice generato; DDL `TEXT`; nessuna migrazione.
- [ ] Il CSV di un seed con `group` è rifiutato con `csv_requires_flat_seed`; NDJSON lo trasporta senza perdita.
- [ ] `MEDIA_BEARING_BRANCH_TYPES` esiste in `media-utils.ts` ed è l'unica sorgente dei due filtri (`extractMediaKeysFromData`,
      `seed-media-purge.ts`); i file referenziati da un sotto-campo `file` di `group` e `repeater` sono cancellati da R2
      dalla purge per entry e dalla purge del seed.
- [ ] Il retype da/verso `group` risponde 422.
- [ ] `generateSeedTypes` emette un oggetto per `group`; nessun bump di `SCHEMA_FINGERPRINT_VERSION`; i fingerprint
      dei seed senza `group` sono invariati.
- [ ] La dashboard compila; il seed builder non offre `group`; un `group` esistente si modifica con `JsonEdit`.
- [ ] Docs di riferimento, risorse MCP, typedoc e `CHANGELOG.md` aggiornati.
- [ ] `tsc --noEmit` verde in core, api, dashboard; `pnpm beech test` e `pnpm lint` verdi; i nuovi test rispettano
      `_config/testing_conventions.md`.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

L'executor NON deve:
- costruire UX nuova: renderer del gruppo, `group`/`file` nel seed builder, `MediaEdit` nei sotto-campi, riepilogo in
  tabella, `field-ghost`, authoring degli entry template → ROADMAP §2 `GroupFieldDashboard`;
- rimuovere il rifiuto di `localized` sui sotto-campi o toccare `localizedSchema`, merge per lingua, `?lang`,
  automazioni sui localizzati → ROADMAP §3 `SubfieldLocalizationServer` e §4 `SubfieldLocalizationDashboard`;
- toccare `seed-templates.ts`, `article.cover`, modelli `image`/`seo`/`cta`, scrivere la guida → ROADMAP §5
  `GroupTemplatesAndGuide`;
- convertire repeater con `maxItems: 1` in `group`, cambiare la forma di qualsiasi seed esistente, appiattire il CSV;
- aggiungere un `FilterType` nuovo, filtro/ordinamento/classificazione per sotto-campo, indicizzazione full-text dei
  sotto-campi;
- proiettare `fields` in `GET /api/v1/public/:seed/schema` (oggi assente anche per il repeater);
- applicare le parole riservate o le regole di classificazione ai sotto-campi;
- alzare `SCHEMA_FINGERPRINT_VERSION` o scrivere migrazioni D1;
- toccare il rilevamento "usato da" / la feature `media-library`: non sono su `devs` (vivono nei rami `feature/media-*`
  non mergiati). Quando atterreranno, andranno riallineati a `MEDIA_BEARING_BRANCH_TYPES` (Task 9) da chi li mergia;
- aggiungere `richtext` a `MEDIA_BEARING_BRANCH_TYPES`: cambierebbe la purge dei seed esistenti.
