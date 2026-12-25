# Sprint Plan — RepeaterRowIdentity

Sprint 3 di 6 della serie `group` (`output/backlog/ROADMAP.md` §3). Pianificato il 2026-12-25 sul branch
`feature/group-field-dashboard` (HEAD `a6c16945`, già allineato a `devs`). I numeri di riga si riferiscono a quel commit.

### Pre-Computation Analysis

**Origine.** Flavio ha chiesto una soluzione reale per le traduzioni nei `repeater`, da fare subito se riguarda gli sprint
ancora aperti. Li riguarda: lo sprint 4 fissa come si scrive un repeater localizzato, il 5 ci costruisce l'editor e il 6 lo
documenta. Oggi nessun sotto-campo può essere localizzato (Fatal 17), quindi nessuna traduzione salvata va migrata.

**a) God Nodes**

| Simbolo | File | Perché conta |
|---|---|---|
| `deserializeFromDb()` | `packages/core/src/engine/query/serialize.ts:149` | Unico punto da cui passa la lettura di un repeater: entry, bozze, widget. |
| `validateAndSanitizeSeedPayload()` | `packages/core/src/engine/validation/index.ts:423` | Unico punto da cui passa ogni scrittura: create, update, bozza, import, Public API, bulk, automazioni, entry template. |
| `repeaterSchema()` / `compositeObjectSchema()` | `packages/core/src/engine/validation/schema-builders.ts:459`, `:425` | Oggi `z.object()` scarta in silenzio ogni chiave non dichiarata, quindi anche `_id`. |

**b) Confini toccati**

- `@beechcms/core`: tutta la logica.
- `apps/api`: nessun codice, solo test. Gli handler passano già `idGenerator`.
- `apps/dashboard`: solo `repeater.tsx`, che deve dare un identificativo alle righe nuove.
- D1: nessuna migrazione. L'identificativo vive nel JSON della colonna del repeater.

**c) Test esistenti che cambiano attesa** (l'executor può modificarli)

| Test | Cambio |
|---|---|
| `packages/core/src/engine/query/serialize.test.ts:84` | La riga letta ha `_id: 'row-0'`. |
| `packages/core/src/engine/ddl/ddl.test.ts:433` | La riga letta ha `_id: 'row-0'`. |
| `packages/core/src/engine/seeds/seed-types-generator.test.ts:39`, `:50` | Il tipo della riga contiene `_id?: string`. |
| `apps/api/src/shared/db/repositories/content.repository.d1.test.ts:929` | Righe lette con `_id`. |
| `apps/api/src/features/content/test/integration/content-repeater.integration.test.ts:118`, `:119`, `:135`, `:385`, `:516` | Righe con `_id`. |
| `apps/api/src/features/content/test/integration/content-group.integration.test.ts`, test sulla `gallery` | Righe con `_id`. |
| `apps/dashboard/src/components/fields/repeater.test.tsx` | Solo le attese sulla riga aggiunta. |

### VETO Audit

- **Regola 1 (YAGNI):** l'identità serve allo sprint 4. Vale per ogni repeater, non solo per quelli localizzati, perché
  `localized` si può attivare dopo: con una regola unica le righe hanno già il loro identificativo.
- **Regola 2 (Botanical Invariant):** rispettata. Nessuna query nuova, nessun nome di campo cablato.
- **Regola 3 (VSA):** rispettata. La logica sta in core, nessuna slice ne importa un'altra.
- **Regola 4 (Cloudflare):** rispettata. Nessuna migrazione, dipendenza o job.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Una riga di repeater oggi è riconoscibile solo dalla posizione. Per il server, spostare Marco sopra Anna e riscrivere i due
nomi sono la stessa cosa. Finché una riga ha una sola versione dei suoi valori, sostituire tutta la lista basta. Con le
traduzioni non basta più: abbinare per posizione le scambia, sostituire la lista perde quelle non inviate.

L'identità viene prima della localizzazione perché cambia il contratto dell'API. Aggiunta dopo, "le lingue omesse si perdono"
dovrebbe diventare "le lingue omesse restano" quando dei client già dipendono dalla prima regola, e ci sarebbero dati da migrare.

È uno sprint a sé perché è utile e verificabile da solo e non dipende dalle lingue. La semantica sta in `@beechcms/core`.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

- `repeaterSchema()` valida un array di oggetti; le chiavi non dichiarate vengono tolte senza errore.
- `serializeForDb` (`serialize.ts:128`) salva l'array così com'è; `deserializeFromDb` (`:150`) torna sempre un array.
- Un alias di sotto-campo segue `BRANCH_ALIAS_RE` (`seed-validation.ts:26`): inizia con una lettera minuscola. `_id` non può
  quindi coincidere con un sotto-campo. `id` invece potrebbe, perciò non si usa.
- `SUBFIELD_DISALLOWED_TYPES` (`composite-branch.ts:11`) vieta repeater e gruppi annidati: esiste un solo livello di righe.
- **Cache degli schemi:** `compileSeedSchema` (`cache.ts:153`) condivide lo schema tra generatori diversi per i seed senza
  relazioni. Lo schema non può quindi creare identificativi: lo fa `validateAndSanitizeSeedPayload`, dopo il parse.
- **Dashboard:** `repeater.tsx` tiene chiavi temporanee in una `WeakMap`. `GenericItemRow` copia l'intero record a ogni
  modifica, quindi un `_id` ricevuto dal server torna indietro senza altro codice. Non esiste un comando "duplica riga".
- **CSV:** un seed con repeater non è mai piatto. NDJSON esporta il documento intero.
- Contesto degli handler: `context.get('idGenerator')`. Nessun middleware nuovo e nessun cambio di ordine.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

**Core**
- `packages/core/src/engine/validation/repeater-rows.ts` (nuovo) e `repeater-rows.test.ts` (nuovo)
- `packages/core/src/engine/validation/schema-builders.ts`
- `packages/core/src/engine/validation/index.ts`
- `packages/core/src/engine/query/serialize.ts`
- `packages/core/src/engine/seeds/seed-types-generator.ts`
- `packages/core/src/index.ts`

**Dashboard**
- `apps/dashboard/src/components/fields/edit/repeater/repeater.tsx`

**Test:** quelli della tabella qui sopra e quelli del Task 5.

**Documentazione**
- `docs/build/schema-modeling.md`, `docs/reference/public-api.md`, `docs/reference/internal-content.md`,
  `docs/reference/client-sdk.md`, `CHANGELOG.md`; `docs/api/**` e `packages/mcp/resources/**` solo rigenerati

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

## Task 1 — Il contratto dell'identificativo

```ts
/** Key that carries a repeater row's identity. No sub-field can use it: an alias starts with a lowercase letter. */
export const REPEATER_ROW_ID_KEY = '_id'

/** Accepted shape of a row id. Unique within its list, not across entries. */
export const REPEATER_ROW_ID_RE = /^[A-Za-z0-9_-]{1,64}$/

/** `rows` with an `_id` on every object row. A row stored without one gets an id derived from its position. */
export function withPositionalRowIds(rows: readonly unknown[]): unknown[]

/** `rows` with a generated `_id` on every object row that has none. */
export function mintRowIds(rows: readonly unknown[], idGenerator: IIdGenerator): unknown[]
```

- L'identificativo è unico **dentro la lista**, non nel database. Copiare una lista in un'altra entry (entry template, import)
  è quindi innocuo e non richiede codice.
- `_id` è la prima chiave della riga. Le due funzioni non mutano l'input; gli elementi che non sono oggetti passano invariati.
- Esportare tutto da `packages/core/src/index.ts`.

## Task 2 — Scrittura

- `repeaterSchema()`: ogni riga accetta `_id` facoltativo. `undefined`, `null` e `''` significano "senza identificativo".
  Un valore di forma errata dà un errore a `gallery[1]._id`, messaggio `Expected valid-row-id`.
- Due righe con lo stesso `_id` danno un errore sulla seconda, messaggio `Expected unique-row-id`. Motivo: copiare una riga con
  il suo identificativo è un errore del client, e scegliere al suo posto quale sia l'originale assegnerebbe le traduzioni a caso.
- `groupSchema()` non cambia: un gruppo non ha righe, `_id` continua a essere scartato.
- `validateAndSanitizeSeedPayload()`: dopo un parse riuscito, se `resolved.idGenerator` è presente, applica `mintRowIds` a ogni
  repeater presente in `data`. Senza generatore la riga resta senza identificativo e lo riceve in lettura.
- Un `_id` inviato dal client e mai visto prima è accettato: è una riga nuova, creata dal client.

## Task 3 — Lettura e righe già salvate

- `deserializeFromDb()`, caso `repeater`: passare l'array a `withPositionalRowIds`.
- La riga in posizione `n` senza `_id` riceve `row-n`. Se quel valore è già usato nella lista, si aggiunge un suffisso
  numerico fino a trovarne uno libero: il risultato dipende solo dal contenuto salvato.
- **Perché non serve una migrazione:** finché la lista non viene riscritta, ogni lettura dà gli stessi identificativi. La prima
  scrittura che li rimanda li salva, e da lì seguono la riga quando viene spostata.
- `serializeForDb()` non cambia.

## Task 4 — Tipi generati e dashboard

- `seed-types-generator.ts:55`: il tipo di riga diventa `Array<{ _id?: string; … }>`. È facoltativo perché lo stesso tipo
  descrive l'input di `create` e `update` in `@beechcms/client` (`types.ts:191`). Il tipo di un `group` non cambia.
- `SCHEMA_FINGERPRINT_VERSION` resta 2: la definizione del seed non cambia.
- `repeater.tsx`, solo per `itemKind: 'fields'`: `add()` crea la riga con `_id: crypto.randomUUID()`; `keyOf` usa `_id` quando
  c'è e la `WeakMap` negli altri casi. Motivo: senza un identificativo locale, due salvataggi di seguito della stessa riga
  nuova la farebbero sembrare due righe diverse.
- `_id` non compare mai come campo nell'editor: `SubFieldList` mostra solo i sotto-campi dichiarati.

## Task 5 — Test

Seguire `_config/testing_conventions.md`.

**`packages/core/src/engine/validation/repeater-rows.test.ts`** (unit, seed locali)
- assegna `row-0` e `row-1` a righe senza identificativo
- conserva gli identificativi presenti e dà un valore libero a una riga che entrerebbe in collisione
- torna gli stessi identificativi per lo stesso contenuto salvato
- genera un identificativo solo per le righe che non lo hanno
- lascia invariati gli elementi che non sono oggetti e non muta l'input

**`packages/core/src/engine/validation/schema-builders.test.ts`** (unit)
- conserva l'`_id` inviato in una riga
- tratta `_id` null o vuoto come assente
- segnala un `_id` di forma errata a `items[0]._id`
- segnala un `_id` ripetuto sulla seconda riga
- scarta `_id` dentro un group

**`packages/core/src/engine/validation/index.test.ts`** (unit)
- genera gli identificativi con il generatore ricevuto, anche quando lo schema è già in cache
- lascia le righe senza identificativo se il generatore manca

**`apps/dashboard/src/components/fields/repeater.test.tsx`** (unit)
- una riga aggiunta ha un `_id`
- modificare e spostare una riga ne conserva l'`_id`

**`apps/api/src/features/content/test/integration/content-repeater.integration.test.ts`** (integration, D1 reale)
- POST senza identificativi salva un `_id` diverso per ogni riga
- PUT con le righe in ordine inverso conserva gli `_id` e cambia l'ordine
- PUT aggiunge una riga e lascia invariati gli `_id` delle altre
- una riga scritta in D1 senza `_id` si legge come `row-0` e lo salva alla scrittura successiva
- PUT con due `_id` uguali dà 400 e lascia la colonna invariata
- l'export NDJSON reimportato conserva gli `_id` delle righe

**`apps/api/src/public/test/integration/`** (nel file che copre la lettura pubblica di un repeater; se manca, crearne uno)
- la GET pubblica torna `_id` in ogni riga

## Task 6 — Documentazione

Testi in inglese, senza riferimenti allo sprint.

- **`schema-modeling.md`**: sezione "Row identity": che cos'è `_id`, chi lo crea, unicità dentro la lista, righe già salvate.
- **`public-api.md`** e **`internal-content.md`**: `_id` in lettura; rimandarlo in scrittura; ometterlo solo per le righe nuove.
- **`client-sdk.md`**: rigenerare i tipi per vedere `_id`.
- **`CHANGELOG.md`**, `Unreleased` → `Added`: una voce, che dica anche che le letture hanno una chiave in più.
- Rigenerare con `pnpm docs:generate` e il build di `@beechcms/mcp`.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

```bash
pnpm build
pnpm type-check
pnpm --filter @beechcms/core test
pnpm --filter @beechcms/api test
pnpm --filter @beechcms/dashboard test
pnpm beech test --diff
pnpm lint
pnpm docs:generate
pnpm docs:check
```

Punto di partenza al commit `a6c16945`: type-check e lint senza errori, test di core, api e dashboard verdi.

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] Ogni riga letta da API interna, Public API, bozze ed export ha un `_id` unico nella sua lista.
- [ ] Spostare, modificare o aggiungere righe non cambia l'`_id` delle altre.
- [ ] Le righe già salvate funzionano senza migrazione e mantengono l'identificativo letto la prima volta.
- [ ] Un client che non invia `_id` continua a funzionare come oggi: la lista viene sostituita e le righe ricevono un `_id` nuovo.
- [ ] `_id` errato o ripetuto: 400 con il percorso della riga, niente salvato.
- [ ] Lo schema in cache non cattura il generatore di identificativi.
- [ ] La forma di un `group` non cambia; `SCHEMA_FINGERPRINT_VERSION` resta 2; nessuna migrazione D1.
- [ ] Nessuna dipendenza nuova in core, nessun `any`.
- [ ] Modificati solo i test esistenti nominati nel piano.
- [ ] Build, type-check, lint, test e `docs:check` verdi.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

L'executor NON deve:

- rendere localizzabili i sotto-campi o unire le righe per `_id` → ROADMAP §4 `SubfieldLocalizationServer`;
- aggiungere un comando "duplica riga" alla dashboard;
- aggiungere endpoint per una singola riga;
- scrivere una migrazione o un job che riempia gli `_id` mancanti;
- permettere repeater o gruppi annidati;
- fare commit, push o aprire una PR senza una richiesta di Flavio.
