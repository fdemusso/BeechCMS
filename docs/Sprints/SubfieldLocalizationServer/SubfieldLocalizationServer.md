# Sprint Plan — SubfieldLocalizationServer

Sprint 4 di 6 della serie `group` (`ROADMAP.md` §4). Pianificato il 2026-12-25 e ricontrollato lo stesso giorno sul codice dopo
`RepeaterRowIdentity` (§3, completato). Branch `feature/group-field-dashboard`; i numeri di riga si riferiscono al commit `fcce0994`.

### Pre-Computation Analysis

**Grafo:** rigenerato il 2026-12-25 con `graphify update . --force`.

**a) God Nodes**

| Simbolo | File | Perché conta |
|---|---|---|
| `isLocalizedBranch()` (33 connessioni) | `packages/core/src/engine/localization/localization.ts:53` | Ogni consumatore lo usa per chiedere "questo campo è un dizionario?". Vale solo per il branch stesso: un gruppo con sotto-campi localizzati oggi risponde `false`. |
| `loadLocaleConfig()` | `apps/api/src/shared/localization/locale-config.ts:14` | Cancello di tutte le scritture: se torna `undefined`, validazione, merge e risoluzione non fanno nulla. |
| `mergeLocalizedFields()` / `resolveLocalizedFields()` | `localization.ts:199`, `:241` | Unici punti di merge in scrittura e di risoluzione in lettura. |
| `compileSeedSchema()` | `packages/core/src/engine/validation/cache.ts:153` | Oggi unico chiamante di `localizedSchema()`. |
| `compositeObjectSchema()` / `groupSchema()` | `packages/core/src/engine/validation/schema-builders.ts:427`, `:514` | Compilano i sotto-campi, senza conoscere la lingua. |

**b) Confini toccati**

- `@beechcms/core`: validazione seed (Fatal 17), schema dei valori, merge, risoluzione, entry template. Qui sta tutta la logica.
- `apps/api`: solo collegamento. Due cancelli (`loadLocaleConfig`, `registryUsesLocalization`), due rifiuti (bulk,
  `edit_field`), il controllo sul valore unito in due handler di update.
- `apps/dashboard`: nessuna modifica. È lo Sprint 5.
- D1: nessuna migrazione. Il valore vive già nel JSON della colonna `TEXT` del contenitore.

**c) Impatto (`graphify affected`, depth 2) e come il piano lo gestisce**

- `mergeLocalizedFields()` → `createEntry`, `updateHandler`, `publicAddHandler`, `publicEditHandler`; più
  `import-chunk.worker.ts:197` e `draft.handler.ts:189`, trovati leggendo il codice (il grafo non li collega). Le firme
  non cambiano: create, import e public add ricevono il comportamento nuovo senza essere modificati; il draft aggiunge solo il controllo sulle righe.
- `resolveLocalizedFields()` → gli stessi, più `localizePublicEntry()` → `toFlatPublicEntry()`: letture pubbliche,
  `?include` ed echo delle scritture sono coperti dal core.
- `localizedAliasesIn()` → guardia di versione in `update.ts:145`, `public-edit.ts:235`, `draft.handler.ts:181` ed echo in
  `public-add.ts:421`. Includendo i contenitori, tutti e quattro si estendono da soli.
- `isGroupValueEmpty()` → anche dashboard (`display/group.tsx:23`, `localized-form.ts:90`, usato da `template-values.ts`): il risultato
  cambia solo per sotto-campi localizzati, che la dashboard non crea ancora.
- `loadLocaleConfig()` → `list.ts:184` legge una volta in più le impostazioni per i seed coinvolti. Accettato.
- `registryUsesLocalization()` → anche `public/cache/revision-scopes.ts:40`: la chiave di cache segue le impostazioni delle lingue
  anche quando il solo campo localizzato è un sotto-campo. È l'effetto voluto e non richiede modifiche in quel file.
- Entry template: salvataggio (`entry-templates.ts:139`) e uso (`entry-template.ts:218`) validano con `operation: 'update'` ma
  `allowNull: false`. Non sono modifiche parziali di un valore salvato: il Task 3 li esclude con quella condizione.

**Test esistenti che asseriscono un comportamento cambiato** (l'executor può modificarli):

| Test | Cambio |
|---|---|
| `packages/core/src/engine/seeds/seed-validation.test.ts:441` "a localized sub-field inside a group is fatal" | Diventa: accettato. |
| `packages/core/src/engine/seeds/seed-validation.test.ts:838` "fatal: localized on a repeater sub-field of text type" | Diventa: accettato. |
| `apps/api/src/features/seeds/test/integration/seed-localization.integration.test.ts:46` | Il caso `loc_bad_sub` (`:63`) usa un sotto-campo `number` localizzato (resta 422); aggiornare il titolo. |
| `apps/api/src/features/seeds/test/integration/seed-repeater.integration.test.ts:204` | Il sotto-campo `name` passa a `type: 'number'`; il titolo dice "localized number sub-field". |
| `packages/core/src/engine/localization/localization.test.ts:191`, `:207`, `:269`, `:284` | I quattro `describe` si spostano, invariati, in `localized-fields.test.ts` (Task 1); in `localization.test.ts` si tolgono anche i loro import (`:15`, `:16`, `:18`, `:20`) e il tipo `Seed` se resta inutilizzato. |
| `apps/api/src/features/draft/test/integration/draft-localization.integration.test.ts:38` | Solo il seed del `beforeEach`: riceve `cover` e `gallery` (Task 8). Nessuna attesa cambia. |
| `apps/api/src/features/content/handlers/update.test.ts:44` | Solo l'helper `put()`: accetta `seed` e `current` facoltativi, con gli attuali come default. Nessuna attesa cambia. |

Ai file di test nominati nel Task 8 si possono aggiungere casi e fixture; le attese dei test già presenti non si toccano, salvo le
righe di questa tabella. La ricerca di `localized: true` dentro `fields` in tutti i test del repository trova solo i quattro casi qui sopra.

**Migrazioni:** il branch contiene già 0052, 0053 e 0054. Questo sprint non ne crea.

**d) Scelte significative**

| Scelta | Motivo |
|---|---|
| Le righe si uniscono per `_id`, mai per posizione. | Dopo uno spostamento la posizione assegnerebbe le traduzioni alla riga sbagliata. L'identità dello sprint 3 esiste per questo. |
| Una scrittura senza `_id` che farebbe perdere traduzioni dà 400. | In Payload un utente segnala che, senza gli id, l'aggiornamento sovrascrive l'altra lingua ([segnalazione](https://payloadcms.com/community-help/discord/copy-document-structure-for-localizations)). Un errore esplicito costa meno di una traduzione persa. |
| L'obbligatorietà di una modifica parziale si controlla sul valore unito. | Lo schema vede solo la parte inviata e non sa se il risultato è completo. |
| Una traduzione predefinita che mancava già nel valore salvato non blocca la modifica. | Altrimenti, dopo un cambio della lingua predefinita, modificare una riga fallirebbe per le altre: è la regressione #439/#441 spostata nei sotto-campi. |
| "Modifica parziale" significa `update` con `allowNull: true`. | Solo chi può cancellare modifica un valore salvato. I template validano con `allowNull: false` e restano come oggi. |
| Un contenitore obbligatorio omesso in un update resta un errore. | È il contratto di ogni campo non localizzato; il contenitore ha anche dati non localizzati. |

### VETO Audit

- **Regola 1 (YAGNI):** rispettata. Nessun nuovo tipo di dato, endpoint o opzione; l'identità di riga arriva dallo sprint 3. I due
  file nuovi in core hanno un motivo ciascuno: evitare un ciclo di import (Task 1) e controllare un valore che esiste solo
  dopo il merge (Task 4).
- **Regola 2 (Botanical Invariant):** rispettata. Nessuna query D1 nuova. Le letture e scritture passano dai repository e da
  `serializeForDb`/`deserializeFromDb`, che non cambiano. Nessun nome di campo cablato: si cammina su `seed.branches` e `branch.fields`.
- **Regola 3 (VSA):** rispettata. La logica comune a content, draft, public e automations sta in core; nessuna feature ne
  importa un'altra.
- **Regola 4 (Cloudflare):** rispettata. Nessuna migrazione, dipendenza o job.
- **Violazione evitata:** ripetere il controllo "obbligatorio" in ogni handler avrebbe duplicato la regola in due slice. Il
  piano la mette in core (`mergedCompositeIssues`).

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Un alt text multilingua è il motivo della serie `group`. Oggi è impossibile: Fatal 17 rifiuta `localized` su ogni
sotto-campo. La dashboard (Sprint 5) può offrire il selettore di lingua dentro un gruppo solo se il server sa già accettare,
unire e risolvere quei valori; i modelli e la guida (Sprint 6) usano entrambi.

Il server viene prima anche per sicurezza dei dati. Un gruppo oggi si sostituisce intero a ogni aggiornamento: con sotto-campi
localizzati, salvare l'italiano cancellerebbe l'inglese. La regola di merge va fissata e provata prima che un editor possa scrivere.

VSA e Botanical Engine: la semantica sta tutta in `@beechcms/core`; gli handler chiamano le funzioni che già chiamano.
La colonna fisica non cambia, quindi attivare o disattivare `localized` su un sotto-campo resta un'operazione di solo metadato.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Identità di riga (sprint 3, commit `373b73e6`)**

- `repeater-rows.ts` esporta `REPEATER_ROW_ID_KEY` (`'_id'`), `withPositionalRowIds` e `mintRowIds`.
- **Lettura:** `deserializeFromDb` (`serialize.ts:154`) dà un `_id` a ogni riga; quelle salvate senza ricevono `row-N`. Il valore
  salvato che gli handler passano al merge (`findById`, `getDraft`) ha quindi sempre un `_id` per riga.
- **Scrittura:** `validateAndSanitizeSeedPayload` genera gli `_id` mancanti **dopo** il parse (`index.ts:464`). Nei dati validati una
  riga inviata senza `_id` non si distingue più da una con un `_id` nuovo: `ambiguousRowIssues` deve leggere il corpo grezzo.
- `compositeObjectSchema()` ha un terzo parametro `identity`, che `repeaterSchema()` (`schema-builders.ts:487`) usa per `_id`. Non cambia.
- `_id` ripetuto o di forma errata è già un 400; `null` e `''` valgono come assente.

**Localizzazione di primo livello, il modello da estendere**

- `localizedSchema()` (`schema-builders.ts:566`) accetta un valore semplice (→ lingua predefinita) o un dizionario e produce
  un `LocalizedPatch`. Lo chiama solo `compileSeedSchema()` (`cache.ts:184`).
- `applyLocalizedPatch()` (`localization.ts:172`) unisce il patch al dizionario salvato: le lingue non nominate restano, `null`
  cancella una lingua, le lingue non più registrate restano.
- `resolveLocalizedValue()` (`localization.ts:222`): lingua richiesta → predefinita → prima salvata → `null`.
- `asLocaleDictionary()` (`localization.ts:264`): la forma `?lang=all`.
- `detectMissingRequired()` (`validation/index.ts:146`): l'obbligatorietà guarda la lingua predefinita; un update che non la
  nomina la lascia com'è (correzioni #439 e #441).

**Contenitori**

- `compositeObjectSchema()` (`schema-builders.ts:427`) usa `schemaForBranch` per ogni sotto-campo e riceve già
  `options.localeConfig`, che ignora. L'obbligatorietà dei sotto-campi è nel suo `superRefine` (`:449`).
- `groupSchema()` (`:514`) trasforma un gruppo vuoto in assente tramite `isGroupValueEmpty()` (`composite-branch.ts:36`).
- `buildBranchFingerprint()` (`cache.ts:97`) include già `lo` dei sotto-campi: la cache distingue gli schemi.
- `projectBranch()` (`schema-fingerprint.ts:70`) è ricorsiva e include già `localized` dei sotto-campi: l'impronta cambia da
  sola. `SCHEMA_FINGERPRINT_VERSION` resta 2.
- `serializeForDb`/`deserializeFromDb` (`serialize.ts:90`, `:150`) trattano il contenitore come JSON opaco: un dizionario
  annidato va e torna senza modifiche.

**Superfici verificate che non richiedono codice**

- **Generatore tipi:** descrive la forma piatta in una lingua, come al primo livello. Con `?lang=all` serve un cast (già documentato).
- **Media:** la purge (`media-utils.ts:68`) cerca gli URL in modo ricorsivo dentro il valore, quindi anche nei dizionari dei
  sotto-campi. L'indice dei file pubblici elenca i branch per tipo e non guarda `localized`.
- **CSV:** un seed con `group` o `repeater` non è mai "piatto" (`flat-seed.ts:14`). NDJSON esporta il documento intero.
- **Ricerca full-text:** `indexableSearchBranches()` (`ddl.ts:121`) indicizza solo `text` e `richtext` di primo livello. I
  sotto-campi non sono indicizzati: limite già scritto in `docs/build/schema-modeling.md`, da estendere alla localizzazione.
- **Privacy:** Fatal 17 garantisce storage `plain`. Un contenitore `masked` torna `null` da `maskValue()`.
- **Retype:** da e verso `group`/`repeater` è già 422 (`seeds.destructive.ts:310`).

**Contesto degli handler:** `context.get('siteSettingsRepository')`, `context.get('repository')`, `context.get('idGenerator')`.
Nessun middleware nuovo e nessun cambio di ordine.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

**Core — codice**
- `packages/core/src/engine/localization/localized-fields.ts` (nuovo)
- `packages/core/src/engine/localization/localization.ts`
- `packages/core/src/engine/validation/composite-branch.ts`
- `packages/core/src/engine/validation/schema-builders.ts`
- `packages/core/src/engine/validation/merged-composites.ts` (nuovo)
- `packages/core/src/engine/validation/index.ts` (re-export e `detectMissingRequired`)
- `packages/core/src/engine/seeds/seed-validation.ts`
- `packages/core/src/engine/types.ts` (solo commento)
- `packages/core/src/entry-templates/entry-template.ts`
- `packages/core/src/index.ts`

**API — codice**
- `apps/api/src/shared/localization/locale-config.ts`
- `apps/api/src/public/localization/public-language.ts`
- `apps/api/src/features/content/handlers/update.ts`
- `apps/api/src/features/content/handlers/bulk.handler.ts`
- `apps/api/src/features/draft/draft.handler.ts`
- `apps/api/src/features/automations/executors/edit-field.executor.ts`
- `apps/api/src/public/handlers/public-edit.ts`

**Test:** elencati nel Task 8.

**Documentazione**
- `docs/features/localization.md`, `docs/build/schema-modeling.md`, `docs/build/business-rules.md`
- `docs/reference/public-api.md`, `docs/reference/internal-content.md`, `docs/reference/client-sdk.md`, `docs/reference/automations-api.md`
- `packages/mcp/SKILL.md`, `packages/mcp/src/automations-tool.ts`
- `CHANGELOG.md`
- `docs/api/**` e `packages/mcp/resources/**`, solo rigenerati dai comandi

Nessun file di `apps/dashboard`, `packages/client`, `packages/cli` o `apps/api/migrations`.

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

## Task 1 — Separare "un valore" da "i campi di un seed"

**Scelta:** spostare da `localization.ts` le quattro funzioni che camminano su un seed in un file nuovo. Motivo: devono usare
`isGroupValueEmpty`, che a sua volta (Task 2) usa `isLocalizedBranch`; nello stesso file nascerebbe un ciclo di import.

`localization.ts` conserva le primitive su un solo valore. In `localized-fields.ts` si spostano, con la stessa firma:
`localizedAliasesIn` (`:187`), `mergeLocalizedFields` (`:199`), `resolveLocalizedFields` (`:241`), `asLocaleDictionaries` (`:275`).

Export nuovi di `localized-fields.ts`:

```ts
/** True when a group or repeater declares at least one localized sub-field. */
export function hasLocalizedSubFields(branch: Pick<Branch, 'type' | 'fields'>): boolean

/** True when the stored value of the branch depends on language: a localized branch, or a composite with localized sub-fields. */
export function carriesLocalizedContent(branch: Pick<Branch, 'type' | 'localized' | 'fields'>): boolean
```

- `hasLocalizedSubFields` è falsa su un tipo non composito, anche se porta un `fields` spurio.
- `packages/core/src/index.ts:21`: aggiungere l'export di `localized-fields.js` accanto a quello di `localization.js`.
- In core nessun altro file importa le quattro funzioni spostate, a parte `localization.test.ts`. API e dashboard importano da
  `@beechcms/core` e non cambiano.
- Direzione degli import: `localized-fields` → `composite-branch` → `localization` → `primitives`. Mai il contrario.

## Task 2 — Validazione del seed (Fatal 17) e gruppo vuoto

**`seed-validation.ts:386-421`.** Il ramo di primo livello non cambia. Il ciclo sui sotto-campi (`:411`) diventa:

- `localized` definito e non booleano → fatale;
- `localized: true` su un tipo fuori da `LOCALIZABLE_BRANCH_TYPES` → fatale;
- almeno un sotto-campo localizzato e storage del contenitore diverso da `plain` → fatale, un solo messaggio per contenitore;
- `localized: true` sul contenitore stesso resta fatale con il messaggio attuale.

Messaggi:

```
branch '<alias>': sub-field '<sub>': localized must be a boolean
branch '<alias>': sub-field '<sub>': localized is only supported on text, richtext and json sub-fields (got '<type>').
branch '<alias>': localized sub-fields cannot be combined with '<classification>' classification (values are stored encrypted|hashed).
```

Aggiornare il commento sopra il blocco: la frase che esclude i sotto-campi non è più vera. La classificazione `internal` è `plain`, quindi è ammessa.

**`composite-branch.ts:36`, `isGroupValueEmpty`.** Firma invariata. Un sotto-campo localizzato il cui valore è un dizionario
di lingue è vuoto quando ogni traduzione è vuota secondo `isEffectivelyEmpty(traduzione, sub.type)`. Così un modulo di creazione
lasciato in bianco (`{ image: '', alt: { it: null } }`) resta un gruppo assente. Aggiornare il JSDoc.

**`types.ts:155-163`.** Correggere il commento di `localized`: valido su `text | richtext | json` di primo livello o come
sotto-campo di un `group`/`repeater` con storage `plain`.

## Task 3 — Schema dei valori nei contenitori

**Scelta:** riusare `localizedSchema()` per il sotto-campo. Motivo: stessa normalizzazione, stessi limiti di testo, stesso
controllo XSS e stessa forma degli errori del primo livello.

In `compositeObjectSchema()` (`schema-builders.ts:427`), con `options.localeConfig` presente e sotto-campo localizzato, lo schema è
`localizedSchema(...)` invece di `schemaForBranch(...)`. Senza `localeConfig` resta il tipo base, come al primo livello.

**Obbligatorietà.** Il `superRefine` (`:449`) valuta, per un sotto-campo localizzato, la traduzione nella lingua predefinita.
Messaggio e percorso restano gli attuali (`Expected non-empty(required)`, `cover.alt`). La chiave di un sotto-campo localizzato è sempre
`.optional()` nella forma dell'oggetto, anche se obbligatoria, e resta in `requiredSubs`. Motivo: verificato con zod, una chiave assente
su uno schema `any().transform()` non facoltativo dà `expected 'nonoptional'` invece di `non-empty(required)`.

**Lingue non registrate:** scartate dall'input, come al primo livello, sia nei gruppi sia nelle righe. Sono già nel valore salvato
e il merge le conserva. La firma di `localizedSchema` non cambia.

**Modifica parziale, gruppo e repeater.** Una sola funzione, esportata da `schema-builders.ts` ma non dal package, decide:

```ts
/** True when a write to `branch` patches its stored value, so only the merged value tells whether it is complete. */
export function isPartialCompositeWrite(branch: Branch, options: ResolvedOptions): boolean
```

Vera quando `operation === 'update'`, `allowNull` è `true`, `localeConfig` è presente e `hasLocalizedSubFields(branch)`. Vale quindi per
update, edit pubblico e bozza; non per entry template, create e import. La chiave di cache contiene già tutte queste opzioni. In quel caso:

- per un gruppo solo `null`, `undefined` e `''` contano come assente; ogni altro oggetto passa alla validazione dei tipi;
- i sotto-campi sono compilati con `enforceRequiredFields: false`; l'obbligatorietà passa al Task 4, sul valore unito.

Create, import, entry template e contenitori senza sotto-campi localizzati mantengono il comportamento attuale.

**`detectMissingRequired()` (`validation/index.ts:146`).** Per un `group` obbligatorio con `isPartialCompositeWrite` vera e un valore che
è un oggetto, saltare il controllo di vuoto (`:190`): `{}` o una sola lingua cancellata si giudicano sul valore unito. `null` e `''`
restano "obbligatorio vuoto"; il contenitore omesso resta `missing`; una lista vuota per un repeater obbligatorio resta "vuoto".

Percorsi degli errori: `cover.alt.en` e `gallery[0].alt.en` per un dizionario, `cover.alt` per un valore semplice. `buildFieldPath` li produce già.

Aggiornare il JSDoc di `localizedSchema`: "Top level only" non è più vero.

## Task 4 — Merge, risoluzione e controllo sul valore unito

### `mergeLocalizedFields`

Firma invariata. Per ogni alias scritto:

**Branch localizzato di primo livello:** comportamento attuale.

**`group` con sotto-campi localizzati:**

| Scrittura | Effetto |
|---|---|
| `cover: null` | Svuota tutto il gruppo, traduzioni comprese. |
| Sotto-campo localizzato inviato | `applyLocalizedPatch` sul sotto-campo salvato: le altre lingue restano. |
| Sotto-campo localizzato omesso | Il valore salvato resta. |
| Sotto-campo localizzato `null` | Cancella tutte le sue traduzioni. |
| Sotto-campo non localizzato | Come oggi: vale quello inviato; se omesso, viene tolto. Se è obbligatorio, l'omissione dà 400 (`cover.image`). |

- Un sotto-campo localizzato senza più traduzioni viene **tolto dall'oggetto**, non salvato come `null`. Motivo: l'import valida
  con `allowNull: false`, e un `null` annidato renderebbe non reimportabile un export NDJSON.
- Dopo il merge, se `isGroupValueEmpty` è vera il risultato è `null`.
- Un valore salvato semplice, scritto prima dell'attivazione, vale come traduzione predefinita (`applyLocalizedPatch` lo fa già).
- Se il valore salvato del gruppo non è un oggetto semplice, si parte da un gruppo vuoto.

**`repeater` con sotto-campi localizzati:** la lista inviata decide quali righe esistono e in che ordine; `_id` decide a quale riga
salvata appartiene ognuna.

| Riga inviata | Effetto |
|---|---|
| `_id` presente nella lista salvata | Unita alla riga salvata con le stesse regole di un gruppo: le lingue non inviate restano. |
| `_id` sconosciuto (anche appena generato dal server) | Riga nuova: `compactLocalizedDictionary` su ogni dizionario, nessuna traduzione ereditata. |
| Riga salvata non inviata | Eliminata con le sue traduzioni. |

Le righe non si abbinano mai per posizione. Un sotto-campo senza più traduzioni viene tolto dalla riga; `_id` resta sempre, come prima
chiave. Una riga non diventa mai `null` e non viene eliminata perché vuota. `null` e `[]` svuotano la lista come oggi. In creazione
(`stored` null) ogni gruppo e ogni riga segue le regole di un valore nuovo.

**Scrittura ambigua, rifiutata.** Se la richiesta contiene righe senza `_id` **e** non rimanda una riga salvata che ha traduzioni
in una lingua diversa dalla predefinita, il server non può distinguere "eliminata e sostituita" da "stessa riga, identificativo
perso". Risponde 400 invece di perdere traduzioni in silenzio. Tutte le altre combinazioni sono accettate: aggiungere righe senza
`_id` rimandando le esistenti, ed eliminare righe quando ognuna di quelle inviate ha il suo `_id`.

```ts
/**
 * Issues of repeater writes that would silently drop translations: rows sent without `_id` while a stored row
 * holding a non-default translation is missing. Reads the raw `written` payload, before ids are minted.
 */
export function ambiguousRowIssues(
  seed: Pick<Seed, 'branches'>,
  stored: Record<string, unknown> | null,
  written: Record<string, unknown>,
  config: LocaleConfig | undefined,
): ValidationDetail[]
```

Un'issue per ogni riga senza `_id`:
`{ field: 'gallery[0]._id', expected: 'row-id', received: 'missing', message: "Send '_id' for every row of 'gallery': a stored row with translations is missing" }`.
Vive in `merged-composites.ts`. Per una riga davvero nuova il client genera un `_id` proprio.

- `_id` assente, `null` o `''` nel corpo grezzo significano "senza identificativo".
- Una riga salvata "ha traduzioni" quando un suo sotto-campo localizzato, letto con `asLocaleDictionary`, ha un valore non vuoto in una
  lingua diversa dalla predefinita, registrata o no.
- Senza `config`, senza lista salvata, o con un valore inviato che non è una lista, torna `[]`. Non lancia mai.

**Lingua di un testo semplice:** come al primo livello, un testo semplice va nella lingua predefinita. Chi modifica l'inglese invia
`{ "en": "…" }`. Da documentare.

`localizedAliasesIn` include ogni alias per cui vale `carriesLocalizedContent`. Anche il repeater ottiene così la guardia di
versione implicita: una scrittura concorrente dà 409 invece di perdere traduzioni.

### `resolveLocalizedFields` e `asLocaleDictionaries`

- `group`: copia dell'oggetto con ogni sotto-campo localizzato **presente** passato a `resolveLocalizedValue` o `asLocaleDictionary`.
- `repeater`: lo stesso per ogni riga che è un oggetto semplice; le altre passano invariate.
- `null`, gruppi assenti e contenitori senza sotto-campi localizzati passano invariati. L'input non viene mai mutato.

### Controllo sul valore unito

File nuovo `packages/core/src/engine/validation/merged-composites.ts`, riesportato da `validation/index.ts`:

```ts
/**
 * Required-field issues of the groups and repeater rows with localized sub-fields in `merged` (the output of `mergeLocalizedFields`
 * on an update). Such a write is partial, so only the merged value tells whether it is complete. A default translation already
 * missing in `stored` is not reported: the write did not cause it.
 */
export function mergedCompositeIssues(
  seed: Pick<Seed, 'branches'>,
  stored: Record<string, unknown> | null,
  merged: Record<string, unknown>,
  config: LocaleConfig | undefined,
): ValidationDetail[]
```

- Senza `config` torna `[]`. Guarda solo i `group` e i `repeater` con sotto-campi localizzati presenti in `merged` con valore definito.
- Gruppo `null`: un'issue se il branch ha `requiredOnUpdate`, altrimenti nessuna.
- Gruppo presente: un'issue per ogni sotto-campo con `requiredOnUpdate` vuoto. Per un sotto-campo localizzato conta la lingua
  predefinita di `asLocaleDictionary(...)`; per gli altri il valore. Vuoto secondo `isEffectivelyEmpty(valore, sub.type)`.
- **Mancanza già salvata:** per un sotto-campo localizzato, nessuna issue se lo stesso gruppo (o la riga con lo stesso `_id`) esisteva in
  `stored` ed era già privo della lingua predefinita. Gruppo o riga nuovi, e traduzione cancellata da questa scrittura, danno l'issue.
  I sotto-campi non localizzati si controllano sempre, perché il client li rimanda interi.
- Repeater: stesso controllo su ogni riga, con percorso `gallery[0].alt`. `minItems`/`maxItems` restano nello schema.
- I sotto-campi dei tipi in `SUBFIELD_DISALLOWED_TYPES` sono ignorati, come nello schema.

Forma delle issue:

```ts
{ field: 'cover', expected: 'required-field', received: 'empty', message: "Field 'cover' cannot be empty for update" }
{ field: 'cover.alt', expected: 'non-empty(required)', received: 'empty', message: "Field 'cover.alt' cannot be empty for update" }
```

Il caso che giustifica la funzione: gruppo facoltativo mai compilato, update con il solo alt inglese. Lo schema da solo lo
accetterebbe e resterebbe salvato un gruppo senza l'alt obbligatorio.

## Task 5 — Collegamento negli handler

- **`locale-config.ts:18`**: `isLocalizedBranch` → `carriesLocalizedContent`. Aggiornare il JSDoc.
- **`public-language.ts:99`**: stesso cambio in `registryUsesLocalization`. Aggiornare i due commenti che dicono "localized branch"
  (`:8`, `:97`). Senza questo, una lettura pubblica non negozierebbe la lingua e la cache edge servirebbe una lingua sola.
- **`update.ts:148`**: subito dopo `mergeLocalizedFields`, prima di copiare in `mergedData`, chiamare `mergedCompositeIssues(seed, current,
  patch, localeConfig)`; con issue tornare `contentValidationProblem(context, issues)`, come a `:128`. Niente viene scritto.
- **`public-edit.ts:228`**: stessa chiamata, con `entry` come valore salvato, sul risultato del merge, prima di aggiungere lo slug. Con issue tornare
  `publicProblem` con `type: 'validation_failed'`, `title: 'Bad Request'`, `status: 400`, `detail: 'Validation failed'`,
  `errors: issues`: la stessa risposta di `resolveData` (`:163-172`).
- **`ambiguousRowIssues`**: dopo la validazione riuscita e prima del merge, con il corpo grezzo e lo stesso valore salvato usato dal merge.
  Stessa forma di risposta degli altri errori di validazione dello stesso handler.
  - `update.ts`: corpo grezzo `bodyForData`, valore salvato `current`.
  - `public-edit.ts`: `resolveData` (`:65`, privata) oggi torna solo i dati validati, che hanno già gli `_id` generati. Il suo valore diventa
    `{ written, data }`: `written` è `rawData` (`{}` quando non ci sono dati), `data` il risultato attuale. Aggiornare i tre usi di
    `dataResult.value` (`:228`, `:235` e il nuovo controllo). Valore salvato `entry`.
  - `draft.handler.ts`: dentro il blocco `:181`, con `bodyForData` e la base `{ ...live, ...(pending ?? {}) }`, calcolata una volta sola e usata
    anche dal merge a `:189`. Risposta come a `:168`.
- **Draft:** nessun altro cambio. Una bozza non impone gli obbligatori, e il merge parte già dalla bozza pendente sopra il valore
  live (`draft.handler.ts:189`).
- **`create.ts`, `import-chunk.worker.ts`, `public-add.ts`:** nessuna modifica.

## Task 6 — Rifiuti espliciti

- **`edit-field.executor.ts:33`**: rifiutare anche quando `hasLocalizedSubFields(branch)`. Messaggio:
  `edit_field: field '<alias>' has localized sub-fields and cannot be set by an automation`. Quello attuale resta per il primo livello.
- **`bulk.handler.ts:101`**: rifiutare anche i contenitori con sotto-campi localizzati, con lo stesso `type`
  `field-not-bulk-editable` e status 400. `detail`: `Field '<alias>' has localized sub-fields and cannot be bulk-edited`.

`create_entry` non cambia: valida senza configurazione delle lingue anche i campi localizzati di primo livello, e la parità è voluta.

## Task 7 — Entry template

`entry-template.ts:175`: oggi `pruneLocaleDictionary` toglie le lingue non registrate solo dai branch localizzati. Estenderlo ai
contenitori, su ogni sotto-campo localizzato del gruppo o di ogni riga:

- un sotto-campo rimasto senza traduzioni viene tolto dall'oggetto;
- un gruppo rimasto vuoto secondo `isGroupValueEmpty` diventa `undefined`, quindi non compare tra i valori;
- le righe del repeater restano, anche se perdono un sotto-campo;
- senza `localeConfig` il valore passa invariato.

`checkEntryTemplateValuesForUse` e `prepareValues` (`entry-templates.ts:112`) non cambiano. Le espressioni `{{today}}` restano
rifiutate dentro gruppi e repeater, come oggi.

## Task 8 — Test

Seguire `_config/testing_conventions.md`. Core non può importare i seed canonici (dipendenza circolare): usare seed locali, come
`localized-schema.test.ts:11`. Le integration creano il seed dalla route reale, come `provision()` in
`content-localization.integration.test.ts:47`. Non modificare i seed canonici.

### Unit — core

**`packages/core/src/engine/localization/localized-fields.test.ts`** (nuovo; accoglie i quattro `describe` spostati)

`hasLocalizedSubFields` / `carriesLocalizedContent`
- è vera per un group e un repeater con un sotto-campo localizzato, falsa senza (`it.each`)
- è falsa per un branch di testo con un `fields` spurio
- `carriesLocalizedContent` è vera per un branch localizzato di primo livello

`localizedAliasesIn`
- elenca un group e un repeater con sotto-campi localizzati presenti nella scrittura

`mergeLocalizedFields` — group
- unisce una traduzione del sotto-campo e conserva le altre
- conserva un sotto-campo localizzato che la scrittura omette
- conserva una lingua non più registrata
- sostituisce un sotto-campo non localizzato e toglie quello omesso
- toglie dall'oggetto un sotto-campo la cui ultima traduzione è cancellata
- torna null per una scrittura null
- torna null quando nel gruppo unito non resta alcun valore
- tratta un valore semplice salvato come traduzione predefinita

`mergeLocalizedFields` — repeater
- unisce una riga alla riga salvata con lo stesso `_id` e conserva le altre lingue
- segue la riga quando l'ordine cambia: le traduzioni non si scambiano
- elimina una riga salvata che la scrittura non contiene
- non eredita traduzioni per un `_id` sconosciuto
- conserva in una riga una lingua non più registrata
- toglie dalla riga un sotto-campo senza traduzioni e ne conserva l'`_id`
- in creazione compatta i dizionari di group e righe e toglie i sotto-campi senza traduzioni

`resolveLocalizedFields`
- appiattisce i sotto-campi di un group nella lingua richiesta
- ripiega sulla lingua predefinita quando la traduzione manca
- appiattisce ogni riga di un repeater
- lascia null un gruppo assente
- non muta il valore di partenza

`asLocaleDictionaries`
- torna i dizionari completi dentro group e repeater, e avvolge un valore semplice nella lingua predefinita

**`packages/core/src/engine/validation/composite-branch.test.ts`**
- è vera quando il sotto-campo localizzato ha solo traduzioni vuote
- è falsa quando una sola traduzione ha un valore

**`packages/core/src/engine/validation/localized-schema.test.ts`** (nuovo `describe`: "localized sub-fields")
- avvolge un valore semplice del sotto-campo nella lingua predefinita
- segnala un tipo errato a `cover.alt.en`
- segnala un tipo errato a `gallery[0].alt.en`
- marca come pericoloso un richtext in una traduzione di un sotto-campo
- in creazione segnala `cover.alt` quando c'è solo una lingua non predefinita
- in creazione tratta come assente un gruppo facoltativo con sole traduzioni vuote
- in creazione segnala `cover.alt` con `non-empty(required)` quando la chiave manca del tutto
- in aggiornamento accetta un gruppo parziale senza segnalare i sotto-campi obbligatori
- in aggiornamento non segnala come vuoto un gruppo obbligatorio inviato come oggetto, e segnala `null`
- in aggiornamento segnala un gruppo obbligatorio omesso
- in aggiornamento con `allowNull: false` tratta come assente un gruppo di sole traduzioni vuote
- in aggiornamento accetta una riga parziale senza segnalare i sotto-campi obbligatori
- scarta una lingua non registrata in un group e in una riga di repeater
- tratta un oggetto json senza lingue registrate come valore predefinito
- valida i sotto-campi come il loro tipo base senza `localeConfig`

**`packages/core/src/engine/validation/merged-composites.test.ts`** (nuovo)
- segnala il sotto-campo localizzato obbligatorio privo della lingua predefinita
- segnala un sotto-campo non localizzato obbligatorio e vuoto
- non segnala nulla per un gruppo facoltativo null
- segnala un gruppo obbligatorio null
- accetta un valore semplice salvato prima dell'attivazione
- ignora un gruppo senza sotto-campi localizzati
- torna un elenco vuoto senza configurazione delle lingue
- segnala `gallery[1].alt` quando una riga nuova non ha la lingua predefinita obbligatoria
- segnala la lingua predefinita cancellata da questa scrittura
- non segnala una lingua predefinita che mancava già nel gruppo o nella riga salvati

`ambiguousRowIssues`
- segnala le righe senza `_id` quando manca una riga salvata con traduzioni
- accetta righe nuove senza `_id` quando tutte le righe salvate sono presenti
- accetta l'eliminazione di una riga quando ogni riga inviata ha il suo `_id`
- accetta righe senza `_id` quando le righe salvate hanno solo la lingua predefinita
- tratta `_id` null o vuoto come assente
- accetta una lista vuota

**`packages/core/src/engine/seeds/seed-validation.test.ts`**
- accetta sotto-campi text, richtext e json localizzati in un group (sostituisce `:441`)
- accetta sotto-campi text localizzati in un repeater (sostituisce `:838`)
- fatale: sotto-campo localizzato di tipo number, boolean, date, file o tags (matrice)
- fatale: contenitore confidential o restricted con un sotto-campo localizzato (matrice)
- accetta un contenitore internal con un sotto-campo localizzato
- fatale: `localized` non booleano su un sotto-campo

**`packages/core/src/engine/introspection/schema-fingerprint.test.ts`**
- l'impronta cambia quando un sotto-campo diventa localizzato

**`packages/core/src/entry-templates/entry-template.test.ts`**
- toglie una lingua non registrata da un sotto-campo di un group
- omette un gruppo rimasto senza valori dopo la pulizia
- conserva una riga di repeater che ha perso il sotto-campo localizzato

Usare un seed locale nuovo nel file: `CONTACTS` (`:21`) resta invariato.

### Unit — api

**`apps/api/src/shared/localization/locale-config.test.ts`**
- carica la configurazione per un seed il cui unico campo localizzato è un sotto-campo

**`apps/api/src/public/localization/public-language.test.ts`** (`loadPublicLanguage`)
- negozia la lingua quando l'unico campo localizzato del progetto è un sotto-campo

**`apps/api/src/features/content/handlers/update.test.ts`**
- protegge con l'`updated_at` letto una scrittura su un gruppo con sotto-campi localizzati
- risponde 400 e non scrive quando il gruppo unito resta senza la lingua predefinita obbligatoria
- risponde 400 e non scrive quando righe senza `_id` farebbero perdere traduzioni

**`apps/api/src/features/automations/executors/action-executors.test.ts`** (accanto a `:224`)
- rifiuta un group con sotto-campi localizzati e non scrive
- rifiuta un repeater con sotto-campi localizzati e non scrive

### Integration — D1 reale

**`apps/api/src/features/content/test/integration/content-subfield-localization.integration.test.ts`** (nuovo). Seed con `cover`
(`image` file obbligatorio, `alt` text localizzato obbligatorio, `caption` text localizzato) e `gallery` (`image`, `alt` localizzato e
obbligatorio). "Obbligatorio" vale sia in creazione sia in aggiornamento; i due contenitori sono facoltativi.
Ogni test di scrittura legge anche la colonna salvata.

- POST salva l'alt semplice sotto la lingua predefinita
- POST senza la lingua predefinita dell'alt obbligatorio dà 400 a `cover.alt` e non crea righe
- PUT aggiunge l'inglese e conserva l'italiano
- PUT che omette l'alt conserva le sue traduzioni e sostituisce l'immagine
- PUT con il solo alt inglese su una entry senza cover dà 400 e lascia la colonna NULL
- PUT che cancella la lingua predefinita obbligatoria dà 400 e lascia la riga invariata
- PUT con `cover: null` svuota la colonna
- dopo un cambio della lingua predefinita, PUT che modifica una sola riga riesce anche se le altre non hanno la nuova lingua
- PUT conserva una traduzione in una lingua tolta dalle impostazioni, nel gruppo
- PUT con le righe in ordine inverso e il solo italiano conserva l'inglese sulla riga giusta
- PUT di una gallery senza `_id` che perderebbe traduzioni dà 400 e lascia la colonna invariata
- PUT di una gallery letta e rispedita conserva la traduzione in una lingua tolta dalle impostazioni
- PATCH bulk su `cover` dà 400 `field-not-bulk-editable` e non scrive nulla
- l'export NDJSON contiene i dizionari dei sotto-campi

**`apps/api/src/public/test/integration/public-subfield-localization.integration.test.ts`** (nuovo; setup come
`public-localization-write.integration.test.ts:29`, con `allowPublicRead: true` ed entry `published` per le GET)

- GET con `?lang=en` torna `cover.alt` e `gallery[0].alt` come stringhe in inglese e `Content-Language: en`
- GET senza traduzione inglese ripiega sull'italiano
- GET con `?lang=all` torna i dizionari dentro group e repeater
- POST add risponde con il sotto-campo nella lingua negoziata
- PUT edit di una traduzione conserva le altre
- GET con `?lang=it`, righe riordinate e rispedite: l'inglese resta sulla riga giusta
- PUT edit che lascia incompleto il gruppo dà 400 `validation_failed` e non cambia la riga

**`apps/api/src/features/draft/test/integration/draft-localization.integration.test.ts`**
- salvare in bozza una traduzione di un sotto-campo parte dal gruppo pubblicato
- pubblicare la bozza conserva tutte le traduzioni del gruppo
- una bozza con righe senza `_id` che perderebbe traduzioni dà 400

Il `beforeEach` di quel file crea un seed con il solo `title` (`:38`): aggiungere un gruppo facoltativo `cover` (`image`, `alt` localizzato) e
un repeater facoltativo `gallery` (`image`, `alt` localizzato). I test esistenti non li valorizzano e restano validi.

**`apps/api/src/features/seeds/test/integration/seed-localization.integration.test.ts`**
- aggiornare il test a `:46`
- accetta un group con un sotto-campo localizzato e conserva il flag nella definizione
- attivare `localized` su un sotto-campo non cambia le colonne né il valore salvato

**`apps/api/src/features/seeds/test/integration/seed-repeater.integration.test.ts`**: aggiornare il test a `:204`.

## Task 9 — Documentazione

Testi in inglese, senza riferimenti allo sprint.

- **`docs/features/localization.md`**: sostituire la regola "Only top-level branches" (`:99`) con quella nuova, compreso il
  contenitore `plain`. Aggiungere una sezione "Localized sub-fields" con: tabelle di merge del gruppo e delle righe (Task 4),
  con l'esempio di due righe riordinate; quando una scrittura senza `_id` viene rifiutata; un testo semplice va nella lingua predefinita; obbligatorietà sulla lingua predefinita, e
  che una mancanza già salvata non blocca le altre modifiche; i sotto-campi non localizzati vanno sempre rimandati;
  un esempio con un gruppo immagine e alt; limiti (nessuna ricerca full-text, filtro o ordinamento per sotto-campo). Nella parte
  "Turning it off" dire che un sotto-campo mostra il dizionario grezzo e che salvare quel gruppo viene rifiutato finché il
  sotto-campo non riceve testo semplice o la localizzazione torna attiva.
- **`docs/build/schema-modeling.md`**: riga `localized` della tabella (`:98`); in "Row identity" (`:127`) una frase: con sotto-campi
  localizzati omettere `_id` può essere rifiutato; in "Group values" (`:123`) la frase "Updating a group replaces the
  whole stored object" riceve l'eccezione dei sotto-campi localizzati.
- **`docs/reference/public-api.md`**: forma dei sotto-campi con `?lang` e `?lang=all`; merge del gruppo e delle righe per `_id` in "Writing localized fields".
- **`docs/reference/internal-content.md:338`**: una frase con rimando alla sezione "Localized sub-fields" per l'unione e il 400 senza `_id`.
- **`docs/reference/client-sdk.md`**: due frasi nella sezione `.lang()` su gruppi e repeater, incluso il cast con `'all'`.
- **`docs/build/business-rules.md:123`, `docs/reference/automations-api.md:119`, `packages/mcp/SKILL.md:95`,
  `packages/mcp/src/automations-tool.ts:56` e `:86`**: `edit_field` rifiuta anche i gruppi e i repeater con sotto-campi localizzati.
- **`CHANGELOG.md`**, `Unreleased` → `Added`: una voce.
- Rigenerare con `pnpm docs:generate` e il build di `@beechcms/mcp`; mai modificare a mano `docs/api/**` o `packages/mcp/resources/**`.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

```bash
pnpm build
pnpm type-check
pnpm --filter @beechcms/core test
pnpm --filter @beechcms/api test
pnpm --filter @beechcms/dashboard test
node scripts/test-coverage-diff.mjs --base origin/devs
pnpm lint
pnpm docs:generate
pnpm --filter @beechcms/mcp build
pnpm docs:check
```

- **Base della copertura:** il `devs` locale è indietro e `pnpm beech test --diff` non inoltra `--base`: usare lo script diretto.
- **File non tracciati:** lo script vede solo i file noti a git. Per misurare quelli nuovi senza toccare l'indice reale, eseguirlo con una
  copia dell'indice (`GIT_INDEX_FILE`) e `git add -N` sui file nuovi, come nello sprint 3.
- **Tipi della dashboard:** `pnpm type-check` è il controllo reale; `tsc --noEmit` lì non controlla nessun file.
- **`pnpm-lock.yaml`:** ha già una riga `deprecated:` modificata prima dello sprint; non fa parte del lavoro.
- **Tier workerd:** lo script può segnare "NON MISURATI" i file di `apps/api` coperti solo dalle integration.
  Verificare che i due file di integration nuovi siano stati davvero eseguiti.
- **Database:** `pnpm beech db:migrate` non serve.

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] `localized: true` è valido sui sotto-campi `text`, `richtext`, `json` di `group` e `repeater`; è fatale sugli altri tipi e
      quando il contenitore è cifrato o in hash.
- [ ] Aggiornare una lingua di un sotto-campo di un gruppo non cancella mai le altre, comprese quelle non più registrate.
- [ ] Un sotto-campo localizzato omesso resta salvato; `null` sul gruppo lo svuota.
- [ ] Aggiornare una lingua di una riga conserva le altre, anche se la riga è stata spostata; le traduzioni non passano mai a un'altra riga.
- [ ] Una scrittura senza `_id` che farebbe perdere traduzioni dà 400 e non salva nulla.
- [ ] La lingua predefinita di un sotto-campo obbligatorio è imposta in create, update, Public API e import; un update che non la
      nomina non fallisce se è già salvata, né se mancava già.
- [ ] Un update non può rendere incompleto un gruppo o una riga, né crearne di incompleti: 400 con `cover.alt` o `gallery[0].alt`, valore salvato invariato.
- [ ] `?lang`, `Accept-Language` e il default danno sotto-campi piatti con ripiego; `?lang=all` dà i dizionari.
- [ ] La negoziazione della lingua e la cache pubblica si attivano anche se il solo campo localizzato è un sotto-campo.
- [ ] `edit_field` e la modifica in blocco rifiutano i contenitori con sotto-campi localizzati, senza scrivere.
- [ ] Gli entry template con gruppi localizzati si salvano e si usano come oggi: un gruppo vuoto non viene salvato.
- [ ] Un gruppo con traduzioni cancellate non contiene `null` annidati al posto dei sotto-campi localizzati.
- [ ] Nessuna migrazione D1; `SCHEMA_FINGERPRINT_VERSION` resta 2; i seed senza sotto-campi localizzati hanno la stessa impronta.
- [ ] Nessun ciclo tra `localization.ts`, `localized-fields.ts` e `composite-branch.ts`; nessuna dipendenza nuova in core; nessun `any`.
- [ ] Nessun file di `apps/dashboard` modificato.
- [ ] Sono stati modificati solo i test esistenti nominati nel piano; i nuovi rispettano `_config/testing_conventions.md`.
- [ ] Documentazione, `CHANGELOG.md`, typedoc e risorse MCP aggiornati; `pnpm docs:check` passa.
- [ ] `pnpm build`, `pnpm type-check`, test, copertura rispetto a `origin/devs` e lint verdi.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

L'executor NON deve:

- toccare `apps/dashboard`. Fino allo Sprint 5 la dashboard non sa modificare i sotto-campi localizzati, e salvare un seed dal
  seed builder ne toglie il flag (`withoutIneligibleLocalized`) → ROADMAP §5 `SubfieldLocalizationDashboard`. La serie non esce
  in una release prima dello Sprint 6, quindi nessun utente incontra questo stato;
- creare i modelli `image`/`seo`/`cta`, cambiare `article.cover` o scrivere la guida alla modellazione → ROADMAP §6
  `GroupTemplatesAndGuide`;
- cambiare come nasce l'`_id` di una riga (sprint 3) o abbinare le righe per posizione;
- far unire le lingue a `edit_field`, a `create_entry` o alla modifica in blocco;
- aggiungere filtro, ordinamento, classificazione o ricerca full-text per sotto-campo;
- creare uno strumento di pulizia delle lingue non più registrate;
- convertire i valori salvati quando `localized` viene attivato o disattivato;
- cambiare i tipi generati per `?lang=all`;
- modificare i seed canonici di `@beechcms/testing`;
- fare commit, push o aprire una PR senza una richiesta di Flavio.
