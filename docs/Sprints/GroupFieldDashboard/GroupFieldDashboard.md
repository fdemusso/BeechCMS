# Sprint: GroupFieldDashboard

Serie: `stages/01_sprint_planning/output/backlog/ROADMAP.md` — Sprint 2 di 5 (**NEXT**).
Brief: `stages/00_ideation/output/feature_brief.md`.
Sprint precedente: `docs/Sprints/GroupFieldContract/` (PASS, commit `13f7cfa9` sul ramo `feature/group-field-contract`).
Pianificato: 2026-12-16 sul grafo rigenerato lo stesso giorno (`graphify update . --force`).

### Pre-Computation Analysis

**a) God Nodes (graphify CLI)**

| Nodo | Sorgente | Perché conta |
|------|----------|--------------|
| `FieldEditProps` | `apps/dashboard/src/components/fields/types.ts:L25` | Contratto di ogni renderer di edit; `affected` (depth 2) = 27 nodi (tutti gli `edit/*`, registry, barrel, 5 test). Riceve un campo opzionale nuovo. |
| `getEditComponent()` | `components/fields/registry.ts:L83` | Unico dispatcher tipo → editor: `FieldEdit()`, `repeater-generic-item.tsx`, test. Il `group` oggi risolve sul ponte `JsonEdit` (`registry.ts:L65`). |
| `BranchEditorForm()` | `components/fields/edit/repeater/repeater-branch-item.tsx:L132` | Form di un branch nel seed builder (`FieldsStep.tsx`) e di un sotto-campo (`BranchItemRow`). Porta le due liste locali dei tipi. |
| `foldFieldErrors()` | `features/entry-editor/lib/localized-form.ts:L230` | Mappa gli errori API sui campi: un percorso `cover.alt` resta verbatim e oggi non è mostrato da nessuno. |
| `formDataToSeed()` | `features/seed-builder/lib/seed-form-mapping.ts:L36` | Unico punto che pulisce gli id client (`br_new_*`) prima di `POST/PUT /api/seeds`; chiamato da `useSeedSubmit()`. |

`graphify explain "getEditComponent"` → `<-- FieldEdit() [calls]`, `<-- repeater-generic-item.tsx [imports]`,
`<-- index.ts [re_exports]`, `<-- repeater.test.tsx`, `<-- field-registry.test.ts`.
`graphify explain "BranchEditorForm"` → `<-- FieldsStep.tsx [imports]`, `<-- index.ts [re_exports]`.
`graphify explain "formDataToSeed"` → `<-- useSeedSubmit() [calls]`, `<-- seed-form-mapping.test.ts`.

**b) Confini architetturali toccati**

- `@beechcms/core`: **nessuna modifica**. Si consumano gli export dello Sprint 1 (`SUBFIELD_DISALLOWED_TYPES`,
  `isCompositeBranch`, `isGroupValueEmpty`, `validation/index.ts:L16-22`) e `BRANCH_ALIAS_RE`, `resolveFileOptions`,
  `generateDefaultLayout`.
- `apps/api`: **nessuna modifica**. `groupSchema`, `assignMissingBranchIds` (`seeds.helpers.ts:L343-358`, che conia gli
  id dei sotto-campi senza id) e la validazione degli entry template (`entry-templates.ts:L140`,
  `enforceRequiredFields: false`) coprono già tutto quello che la dashboard invia.
- `apps/dashboard/src/components/fields` (condiviso, non uno slice): renderer `group` (edit + display), lista dei
  sotto-campi condivisa con le righe del repeater, instradamento degli errori dei sotto-campi, seed builder dei
  sotto-campi (`edit/repeater/*`), `MediaEdit` (id DOM).
- `apps/dashboard/src/features/seed-builder`: tipi della scelta rapida, issue del branch, pulizia degli id dei
  sotto-campi, retype bloccato.
- `apps/dashboard/src/features/entry-editor`: errori al percorso del sotto-campo (`renderer/layout-elements.tsx`),
  template mode (`lib/template-values.ts`, `lib/localized-form.ts`), ghost del layout builder.
- Locales (5 file), `docs/reference/seed-builder.md`, `docs/build/schema-modeling.md`, `CHANGELOG.md`.

**c) `graphify affected` — prova di controllo delle rotture**

```
affected FieldEditProps (depth 2)   → 17 renderer edit/*, FieldEdit.tsx, default.tsx, field-registry.ts
                                      (.registerEdit/.getEdit), registry.ts, index.ts, test-fields.tsx, 5 test.
                                      Campo nuovo OPZIONALE → nessun chiamante si rompe.
affected MediaEdit (depth 2)        → edit-media.test.tsx, registry.ts, FieldEdit.tsx, repeater-generic-item.tsx
                                      (via registry), index.ts. Cambio interno (id DOM), firma invariata.
affected isBlankEditorValue (d. 2)  → buildLocalizedPatch(), pickTemplateValues(), use-entry-editor-dialog.tsx,
                                      entry-editor-dialog.tsx, localized-form.test.ts, template-values.test.ts.
                                      Il tipo del parametro si allarga (`fields` opzionale): chiamanti invariati.
affected templateModeBranches (d.2) → use-entry-editor-dialog.tsx, content-list.tsx, entry-editor.test.tsx,
                                      template-values.test.ts, entry-json-form.test.ts, use-entry-editor-dialog.test.tsx.
path GenericItemRow → useEntryEditorDialog : solo via icons.ts (nessuna dipendenza reale tra i due).
```

Rotture attese e gestite: due test in `components/fields/repeater.test.tsx` affermano che `file` non è un sotto-tipo
(`L180`, `L330`): cambiano per decisione del brief (Task 10). Grep esatti (simboli noti, `tooling_graphify.md`):
`REPEATER_DISALLOWED_SUBTYPES` solo in `repeater-generic-item.tsx:L20`; `LEAF_BRANCH_TYPES`/`BRANCH_TYPES` solo in
`repeater-branch-item.tsx:L33-55`; `branch.type === "repeater"` in dashboard solo in `repeater-branch-item.tsx:L290`,
`repeater-branch-options.tsx:L476`, `repeater.tsx:L57`, `SeedDangerZone.tsx:L41`. Le automazioni (`'group'` in
`automation.schema.ts`) usano "group" per i gruppi di condizioni: estranee.

**Difetto latente trovato in mappatura.** Un sotto-campo nuovo creato dal seed builder ha id `br_new_<ts>`
(`repeater.tsx:L87`, test `repeater.test.tsx:L397`); `formDataToSeed` (`seed-form-mapping.ts:L40-45`) toglie solo gli
id di primo livello e Fatal 10 rifiuta `br_new_123` (`BRANCH_ID_RE = /^br_[A-Za-z0-9]+$/`,
`seed-validation.ts:L17`). Oggi aggiungere un sotto-campo a un repeater dalla dashboard fallisce al salvataggio; con
il `group` sarebbe il percorso principale. Il Task 7 lo corregge.

### VETO Audit

- **YAGNI.** Nessun componente oltre i due renderer del `group` e una lista dei sotto-campi condivisa con le righe del
  repeater (oggi `GenericItemRow` la implementa inline: estrarla evita una seconda copia, non aggiunge astrazione).
  Nessun hook, nessuno store, nessuna chiamata API nuova. Il form delle opzioni del repeater viene riusato per il
  `group` (rinominato, non duplicato). Nessuna UX di localizzazione dei sotto-campi (Sprint 4).
- **Botanical Invariant.** Nessuna query D1, nessun cambio in api o core. Le regole del vocabolario vengono dal core
  (`SUBFIELD_DISALLOWED_TYPES`, `isCompositeBranch`, `isGroupValueEmpty`): la dashboard smette di averne una copia
  divergente (`repeater-generic-item.tsx:L20` vieta ancora `file`). L'obbligatorietà resta imposta dal server
  (`groupSchema`); la dashboard la mostra soltanto. Gli id dei sotto-campi restano coniati dal server.
- **VSA.** `components/fields` è condiviso e importa solo da `@beechcms/core`, `@/components`, `@/lib`. `features/
  entry-editor` e `features/seed-builder` importano solo da `@/components/fields` e dai propri `lib`. Nessun import
  nuovo tra feature (`graphify path` sopra). `RequiredMark` si sposta da `features/entry-editor` a `components/fields`
  proprio per non creare un import feature → components al contrario.
- **Cloudflare purity.** Solo codice client; nessun job, nessun cambio di storage.
- **Esito:** nessuna violazione. Piano approvato.

HANDOFF -> caveman_coder

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Lo Sprint 1 ha reso il `group` un contratto del server, ma per chi usa la dashboard non esiste: il seed builder non lo
offre, un `group` creato da API si modifica con un editor JSON (`registry.ts:L51-52,L64-65`, ponte temporaneo), un
sotto-campo `file` dentro una riga di repeater è nascosto (`repeater-generic-item.tsx:L20`) e un errore come
`cover.alt` non compare da nessuna parte. Le storie del brief "definire dal seed builder un gruppo `image`" e
"compilare l'alt accanto all'immagine nello stesso blocco" dipendono da questo sprint.

Viene prima della localizzazione dei sotto-campi (Sprint 3 e 4) perché quei due sprint cambiano i renderer dei
sotto-campi che questo sprint crea: farli in ordine evita conflitti sugli stessi file (ROADMAP §3).

- **Botanical Engine:** la dashboard consuma il contratto del core così com'è; nessuna regola si sposta nel client.
- **VSA:** il renderer vive nel registro condiviso dei campi, come ogni altro tipo; gli slice cambiano solo i propri
  file.
- **Nessuna migrazione:** nessuna DDL, nessun cambio di forma dei valori. I repeater esistenti mostrano in più i
  sotto-campi `file` che lo Sprint 1 ha reso legali.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Registro dei campi** (`components/fields/registry.ts`)
- `L51-52` `registerDisplay('group', JsonDisplay)`, `L64-65` `registerEdit('group', JsonEdit)` con il commento
  "Temporary until the group renderer exists".
- `FieldEditProps` (`types.ts:L25-31`): `branch`, `value`, `onChange`, `disabled`, `readOnly`. Nessun canale per gli
  errori.
- `FieldEdit` (`FieldEdit.tsx`) gestisce `privacy === 'hash'` e delega al registro; `FieldDisplay` gestisce
  `visibility` e delega.

**Editor del repeater (contenuto)**
- `FieldEditRepeater` (`edit/repeater/repeater.tsx:L54`): righe `GenericItemRow` per `itemKind: 'fields'`; `add()`
  (`L91-94`) semina `''` (o `false` per boolean) per sotto-campo.
- `GenericItemRow` (`repeater-generic-item.tsx`): `L20` copia locale `{repeater, relation, file}`; `L56` filtra; `L81-90`
  renderizza per sotto-campo `Label text-xs` + `getEditComponent(sub.type)`; nessun asterisco, nessun errore, nessun
  `disabled`.

**Seed builder dei sotto-campi**
- `repeater-branch-item.tsx:L33-44` `BRANCH_TYPES` (10 tipi, senza `group`); `L47-55` `LEAF_BRANCH_TYPES` (senza
  `file`); `L148` `typeOptions`; `L217` cambio tipo via `set("type")`; `L290-292` `RepeaterOptionsForm` solo per
  `repeater`.
- `repeater-branch-options.tsx:L384-434` `RepeaterOptionsForm`: min/max + `FieldEditRepeater` con `itemKind: 'branch'`
  e `branchItemContext.subField: true`. `L476` `isRepeater`; `L500-506` disabilita search/sort/filter solo per
  `repeater`. `FileOptionsForm` (`L201-236`) funziona già su un sotto-campo (`multiple`, `accept`; il core accetta
  `multiple` su un sotto-campo `file`: `fileSchema` → asset list, `schema-builders.ts:L381`).
- `LocalizedOptionsForm` (`L739`): testo `localizedBlockedSubField` = "Repeater sub-fields can't be localized.".

**Seed builder (slice)**
- `lib/field-types.ts:L15-17` `FIELD_TYPES` senza `group`; `L30` `group: Box` già presente.
- `lib/field-alias.ts:L29-38` `BranchIssue` = `alias | reserved | duplicate | target`; `hooks/use-seed-form.ts:L58`
  blocca il salvataggio se un branch ha un'issue; `FieldRow.tsx:L71-73` la mostra.
- `lib/seed-form-mapping.ts:L37-45`: toglie `id` solo ai branch `br_new_*` di primo livello.
- `components/SeedDangerZone.tsx:L26-27` `RETYPE_TARGETS` (senza compositi), `L38-45` `blockedReasons`: retype
  bloccato solo per `repeater` (il server risponde 422 anche per `group` dallo Sprint 1).

**Entry Editor**
- `renderer/layout-elements.tsx:L16-31` `Asterisk` locale; `L129-148` etichetta di primo livello con tooltip
  dell'hint e asterisco su `requiredOnCreate`; `L157-166` `FieldEdit`; `L188-190` errore solo su
  `fieldErrors[branch.alias]`.
- `lib/localized-form.ts:L230-242` `foldFieldErrors`: chiave verbatim per i percorsi non localizzati, quindi
  `cover.alt` e `gallery[0].image` (`buildFieldPath`, core `validation/index.ts:L220-226`) arrivano come chiavi
  intere e non sono mostrati.
- `lib/localized-form.ts:L83-90` `isBlankEditorValue`: un oggetto (gruppo) non è mai "vuoto".
- `lib/template-values.ts:L44-52` `templateModeBranches` toglie l'obbligatorietà solo al primo livello;
  `L59-76` `pickTemplateValues` salverebbe un gruppo con tutti i sotto-campi vuoti.
- `builder/field-ghost.tsx:L198-227` `ghostFor`: `group` cade su `TextGhost`.

**Media**
- `edit/media.tsx:L327,L359`: id DOM `${branch.alias}-file` / `${branch.alias}-url`: due righe di repeater con lo
  stesso sotto-campo `image` producono id duplicati. Nessun test né etichetta li usa (grep).
- `display/media.tsx` `MediaDisplay`: miniatura `size-10` se `accept === 'image'`, altrimenti icona con `title=url`.

**Test esistenti di riferimento**
- `components/fields/repeater.test.tsx` (stile: render + `screen`, branch scritti a mano), `edit-media.test.tsx`,
  `policies-options-form.test.tsx`, `field-registry.test.ts`.
- `features/entry-editor/test/unit/localized-form.test.ts`, `template-values.test.ts` (usa `CANONICAL_SEEDS`; i suoi
  branch aggiunti `br_12…br_16` ora collidono con `posts.cover`/`posts.gallery` dello Sprint 1).
- `features/seed-builder/test/unit/seed-form-mapping.test.ts` (`L104` strip `br_new_*`), `field-alias.test.ts`.
- Fixture canonica: `CANONICAL_SEEDS` `posts` → `cover` (`br_12`, `group`: `image` file obbligatorio, `alt` obbligatorio,
  `caption`) e `gallery` (`br_13`, `repeater`: `image` file obbligatorio, `alt`).

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Creati — `apps/dashboard/src`
- `components/fields/edit/group.tsx` (`GroupEdit`)
- `components/fields/display/group.tsx` (`GroupDisplay`)
- `components/fields/edit/sub-field-list.tsx` (`SubFieldList`)
- `components/fields/sub-field-errors.ts` (`errorsUnder`)
- `components/fields/required-mark.tsx` (`RequiredMark`, spostato da `layout-elements.tsx`)
- `components/fields/group.test.tsx`, `components/fields/sub-field-errors.test.ts`
- `features/entry-editor/test/unit/layout-elements.test.tsx`

Modificati — `apps/dashboard/src`
- `components/fields/types.ts`, `registry.ts`, `index.ts`
- `components/fields/edit/repeater/repeater.tsx`, `repeater-generic-item.tsx`, `repeater-branch-item.tsx`,
  `repeater-branch-options.tsx`
- `components/fields/edit/media.tsx`
- `features/entry-editor/renderer/layout-elements.tsx`, `features/entry-editor/builder/field-ghost.tsx`
- `features/entry-editor/lib/localized-form.ts`, `features/entry-editor/lib/template-values.ts`
- `features/seed-builder/lib/field-types.ts`, `lib/field-alias.ts`, `lib/seed-form-mapping.ts`,
  `components/SeedDangerZone.tsx`
- `locales/{it,en,de,fr,es}.json`
- Test: `components/fields/repeater.test.tsx`, `components/fields/policies-options-form.test.tsx`,
  `components/fields/field-registry.test.ts` (solo se afferma il ponte JSON),
  `features/entry-editor/test/unit/localized-form.test.ts`, `template-values.test.ts`,
  `features/seed-builder/test/unit/seed-form-mapping.test.ts`, `field-alias.test.ts`

Modificati — docs
- `docs/reference/seed-builder.md`, `docs/build/schema-modeling.md`, `CHANGELOG.md`

Escluso: `packages/*`, `apps/api`, localizzazione dei sotto-campi, `seed-templates.ts` e modelli `image`/`seo`/`cta`.

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

Regole UI per ogni task (`_config/design_system.html` `#rules`/`#lookup`): solo token; superficie di pannello
`rounded-lg border border-border bg-card`; testo di lavoro `text-sm`, etichette e metadati `text-xs`, enfasi
`font-medium` (mai `font-semibold`); errori `text-status-danger-foreground`; segnaposto `text-muted-foreground`; ogni
stringa con `t()` in tutti e 5 i locales; icone solo da `@/components/icons`. Nessun `Button` `default` nuovo.
Dopo ogni file sotto `apps/dashboard/src`: `node scripts/check-design-tokens.mjs --format agent <file>`.

### Task 1 — Canale degli errori dei sotto-campi

Decisione: un campo opzionale su `FieldEditProps` invece di un context. Perché: solo i due renderer compositi lo
leggono, e una prop rende esplicito chi li alimenta (l'Entry Editor), mentre un context li accoppierebbe al dialog.

File: `components/fields/types.ts`, dentro `FieldEditProps`:

```ts
  /**
   * Validation messages of this field's sub-fields, keyed by the API path relative to the field:
   * `alt` for a group sub-field, `[0].image` for a repeater row. Only composite renderers read it.
   */
  readonly errors?: Readonly<Record<string, string>>
```

File nuovo: `components/fields/sub-field-errors.ts` (header SPDX BUSL come gli altri file del pacchetto).

```ts
/**
 * The entries of `errors` that sit under `prefix`, re-keyed relative to it:
 * `cover.alt` under `cover` → `alt`; `gallery[0].image` under `gallery` → `[0].image`;
 * `[0].image` under `[0]` → `image`. Every other key is dropped.
 */
export function errorsUnder(
  errors: Readonly<Record<string, string>> | undefined,
  prefix: string,
): Record<string, string>
```

Regole: una chiave appartiene a `prefix` solo se continua con `.` o `[` subito dopo il prefisso (così `cover_2.alt`
non è di `cover`); `prefix.` viene tolto per intero, `prefix` davanti a `[` viene tolto lasciando la parentesi; la
chiave uguale a `prefix` stessa non è inclusa (è l'errore del campo, già mostrato dall'Entry Editor); `undefined` →
`{}`; funzione pura. Esportarla dal barrel `components/fields/index.ts`.

### Task 2 — `RequiredMark` condiviso

- Spostare `Asterisk` (`layout-elements.tsx:L16-31`) in `components/fields/required-mark.tsx` come
  `export function RequiredMark({ className }: { className?: string })`, markup identico (`aria-hidden`), ed esportarlo
  dal barrel. `layout-elements.tsx:L142` usa `RequiredMark` con le stesse classi. Perché: i sotto-campi devono
  mostrare lo stesso segno dei campi di primo livello e `components/` non può importare da `features/`.

### Task 3 — `SubFieldList` (vocabolario e resa dei sotto-campi, un solo punto)

File nuovo: `components/fields/edit/sub-field-list.tsx`.

```ts
export interface SubFieldListProps {
  /** Declared sub-fields; those of a type in SUBFIELD_DISALLOWED_TYPES are skipped. */
  readonly fields: readonly Branch[]
  /** The composite's current record, keyed by sub-field alias. */
  readonly value: Readonly<Record<string, unknown>>
  /** Fired with one sub-field's new value; the caller merges it into the record. */
  readonly onChange: (alias: string, value: unknown) => void
  /** Messages keyed by sub-field alias (already relative, see errorsUnder). */
  readonly errors?: Readonly<Record<string, string>>
  readonly disabled?: boolean
  readonly readOnly?: boolean
}
export function SubFieldList(props: SubFieldListProps): JSX.Element
```

Regole:
- filtro con `SUBFIELD_DISALLOWED_TYPES` da `@beechcms/core` (sostituisce la copia locale): `file` è reso.
- per sotto-campo, in ordine dichiarato e `key={sub.id}`: una `FieldLabelRow` (`field-label-row.tsx`) la cui etichetta
  è `Label text-xs` con `sub.label || sub.alias`, l'hint come tooltip con lo stesso schema di `layout-elements.tsx:L130-139`
  e `RequiredMark` (`inline size-3 text-status-danger-foreground`) quando `sub.requiredOnCreate === true`; dentro,
  `FieldEdit` (non `getEditComponent`: così un sotto-campo con privacy `hash` mostra il badge come al primo livello)
  con `branch={sub}`, `value={value[sub.alias]}`, `disabled`, `readOnly`; sotto, `errors[sub.alias]` in
  `text-xs text-status-danger-foreground`. `FieldLabelRow` dà anche a un `file` multiplo la sua riga di etichetta.
- spaziatura `space-y-3`; nessun bordo proprio (lo mette il contenitore).

### Task 4 — Renderer di edit del `group`

File nuovo: `components/fields/edit/group.tsx`, `export function GroupEdit(props: FieldEditProps)`.

- Valore: oggetto semplice → quello; qualsiasi altra cosa (`null`, `undefined`, array, stringa) → `{}`. Non emette
  nulla al mount.
- `onChange` di `SubFieldList` → `props.onChange({ ...current, [alias]: value })`: le chiavi non dichiarate già
  presenti restano (il server le scarta, come il repeater). Non converte in `null` un gruppo tutto vuoto: lo fa il
  server (`isGroupValueEmpty` nel preprocess di `groupSchema`), così il form non cambia forma mentre si scrive.
- Resa: un pannello `space-y-3 rounded-lg border border-border bg-card p-3` che contiene `SubFieldList` con
  `fields={branch.fields ?? []}`, `errors={props.errors}`, `disabled`, `readOnly`. L'etichetta del gruppo è quella
  della riga dell'Entry Editor: il pannello non la ripete.
- `branch.fields` vuoto (seed malformato, Fatal 10b lo impedisce): pannello con
  `t("fields.group.empty")` in `text-xs text-muted-foreground`.

### Task 5 — Renderer di display del `group` (tabella)

File nuovo: `components/fields/display/group.tsx`, `export function GroupDisplay({ branch, value, options }: FieldDisplayProps)`.

- `isGroupValueEmpty(value, branch.fields ?? [])` o valore non oggetto → `-` in `text-muted-foreground` (stessa resa
  di `MediaDisplay`).
- Altrimenti, in una riga `flex min-w-0 items-center gap-2`:
  1. il primo sotto-campo `file` (ordine dichiarato) con valore non vuoto → `MediaDisplay` con `branch={sub}` (miniatura
     se `accept: 'image'`, icona con il nome nel `title` altrimenti);
  2. il primo sotto-campo `text` con stringa non vuota → `span text-sm truncate` (rispetta `options.maxLength` come
     `TextDisplay`).
  3. se nessuno dei due esiste: `t("fields.group.filledCount", { count })` in `text-sm text-muted-foreground`, dove
     `count` = sotto-campi dichiarati non vuoti secondo `isEffectivelyEmpty(value[sub.alias], sub.type)` (export di
     `@beechcms/core`, `validation/index.ts:L11`), con `false` di un boolean contato come vuoto come in
     `isGroupValueEmpty`.
- Mai JSON grezzo. Perché il primo testo e non l'alt per nome: gli alias sono definiti dall'utente (`#rules` 18).

### Task 6 — Registro e righe del repeater

- `registry.ts`: importare `GroupEdit`/`GroupDisplay`; `registerDisplay('group', GroupDisplay)` e
  `registerEdit('group', GroupEdit)` al posto del ponte JSON (`L51-52`, `L64-65`), commento del ponte rimosso.
- `repeater-generic-item.tsx`: eliminare `REPEATER_DISALLOWED_SUBTYPES` (`L14-20`) e il filtro `L56`; il corpo
  `L81-90` diventa `SubFieldList` (`fields={subBranches}`, `value`, `onChange={setField}`). Nuove props
  `errors?: Readonly<Record<string, string>>`, `disabled?: boolean`, `readOnly?: boolean`, inoltrate.
- `repeater.tsx` (`FieldEditRepeater`): legge `errors`, `disabled`, `readOnly` dalle props; a ogni `GenericItemRow`
  passa `errors={errorsUnder(errors, `[${idx}]`)}`, `disabled`, `readOnly`. `add()` invariato (un `file` parte da `''`).
- `edit/media.tsx`: gli id `L327`/`L359` derivano da `React.useId()` (`${id}-file`, `${id}-url`) invece che
  dall'alias: lo stesso sotto-campo in più righe produceva id DOM duplicati.

### Task 7 — Seed builder: `group` e `file` nei sotto-campi

`repeater-branch-item.tsx`
- `BRANCH_TYPES` (`L33-44`): `"group"` dopo `"repeater"`. `LEAF_BRANCH_TYPES` (`L47-55`) eliminato; al suo posto
  `const SUB_FIELD_TYPES = BRANCH_TYPES.filter((type) => !SUBFIELD_DISALLOWED_TYPES.has(type))` (stesso ordine,
  `file` incluso, `group`/`repeater`/`relation` esclusi). `L148` usa `SUB_FIELD_TYPES`.
- Cambio di tipo di un branch nuovo (`L217`): oltre a `type`, togliere `minItems`/`maxItems` se il nuovo tipo non è
  `repeater` e `fields` se il nuovo tipo non è composito (`isCompositeBranch`); passare tra `repeater` e `group`
  conserva i sotto-campi. Perché: altrimenti il seed salva limiti che il core segnala come warning ("repeater-only").
- `L290-292`: `isCompositeBranch(branch) && <CompositeOptionsForm … />`.

`repeater-branch-options.tsx`
- Rinominare `RepeaterOptionsForm`/`RepeaterOptionsFormProps` in `CompositeOptionsForm`/`CompositeOptionsFormProps`
  (unico consumatore `repeater-branch-item.tsx`); doc: "sub-fields of a repeater or group; item bounds for a repeater".
  Titolo: `seedBuilder.branchEditor.repeaterFields` per `repeater`, `seedBuilder.branchEditor.groupFields` per
  `group`; la griglia min/max (`L397-416`) solo per `repeater`. Editor dei sotto-campi invariato.
- `PoliciesOptionsForm` `L476`: `const isComposite = isCompositeBranch(branch)`, usato in `isPolicyDisabled`
  (`L502-503`): un `group` ha search/filter/sort disabilitati come il repeater (default del core, Sprint 1 Task 6).
- Locale `seedBuilder.branchEditor.localizedBlockedSubField`: "Sub-fields of a repeater or group can't be localized."
  (it "I sotto-campi di un ripetitore o di un gruppo non possono essere localizzati.", e de/fr/es equivalenti).

`features/seed-builder`
- `lib/field-types.ts:L16`: `"group"` dopo `"repeater"` in `FIELD_TYPES`.
- `lib/field-alias.ts`: `BranchIssue` += `"subFields"`; `branchIssue` lo restituisce (dopo i controlli esistenti) per un
  branch composito quando: è un `group` senza sotto-campi, oppure un sotto-campo ha alias che non passa
  `BRANCH_ALIAS_RE`, oppure due sotto-campi dello stesso contenitore hanno lo stesso alias. Stessa regola di Fatal
  10/10b (`seed-validation.ts:L203-236`), anticipata nel client perché `use-seed-form.ts:L58` blocchi il salvataggio
  invece di ricevere un 422. Un repeater senza sotto-campi resta senza issue (il core lo accetta).
- `lib/seed-form-mapping.ts` `formDataToSeed`: togliere `id` anche ai sotto-campi `br_new_*` in `fields` di ogni
  branch (un livello: non c'è annidamento). Docblock `L37-38` aggiornato: il server conia gli id mancanti anche dei
  sotto-campi (`assignMissingBranchIds`, `apps/api/src/features/seeds/seeds.helpers.ts:L353-356`). Corregge il difetto
  della Pre-Computation.
- `components/SeedDangerZone.tsx:L41`: retype bloccato anche per `group` con `seedBuilder.dangerZone.blocked.group`;
  docblock di `RETYPE_TARGETS` (`L26`): "a repeater or group needs sub-fields".

### Task 8 — Entry Editor: errori, template mode, ghost

`renderer/layout-elements.tsx` (`ColumnRenderer`)
- Per un branch composito (`isCompositeBranch`), passare a `FieldEdit` `errors={errorsUnder(fieldErrors, branch.alias)}`.
  L'errore del campo stesso (`fieldErrors[branch.alias]`, es. `required-field` o `Expected object`) resta dove è
  (`L188-190`). `foldFieldErrors` invariato.

`lib/localized-form.ts` `isBlankEditorValue`
- Parametro `branch: Pick<Branch, "type" | "fields">`; un `group` è vuoto quando `isGroupValueEmpty(value, branch.fields ?? [])`.
  Docblock aggiornato. Effetto: `pickTemplateValues` (`template-values.ts:L71`) non salva un gruppo lasciato vuoto.

`lib/template-values.ts` `templateModeBranches`
- Oltre al primo livello (`L49`), un branch composito riceve `fields` con `requiredOnCreate: false` e
  `requiredOnUpdate: false` su ogni sotto-campo: un template è parziale (brief §4) e il server non impone i
  sotto-campi sui template (`entry-templates.ts:L140`). I `date` dei sotto-campi NON ricevono
  `acceptsDateExpression`: il server rifiuta le espressioni dentro un `group` (`docs/reference/internal-content.md`).

`builder/field-ghost.tsx`
- `case 'group'` → `GroupGhost`: lo stesso pannello di `GroupEdit` (`rounded-lg border border-border bg-card p-3
  space-y-3`) con, per ogni sotto-campo dichiarato e non vietato, `Label text-xs` + `ghostFor(sub)` (un `file`
  sotto-campo mostra `FileGhost`, un testo `TextGhost`). Senza sotto-campi: un `GhostInput`.
- `RepeaterGhost` (`L155-188`) invariato.

### Task 9 — Locales e docs

Chiavi nuove nei 5 file `locales/*.json` (it / en / de / fr / es):

| Chiave | it | en | de | fr | es |
|---|---|---|---|---|---|
| `fields.group.empty` | Nessun sotto-campo | No sub-fields | Keine Unterfelder | Aucun sous-champ | Sin subcampos |
| `fields.group.filledCount` / `_other` | {{count}} campo compilato / {{count}} campi compilati | {{count}} field filled / {{count}} fields filled | {{count}} Feld ausgefüllt / {{count}} Felder ausgefüllt | {{count}} champ rempli / {{count}} champs remplis | {{count}} campo completado / {{count}} campos completados |
| `seedBuilder.branchEditor.groupFields` | Campi del gruppo | Group fields | Gruppenfelder | Champs du groupe | Campos del grupo |
| `seedBuilder.branchEditor.issues.subFields` | Sotto-campi da completare | Incomplete sub-fields | Unterfelder unvollständig | Sous-champs incomplets | Subcampos incompletos |
| `seedBuilder.dangerZone.blocked.group` | i campi gruppo non si possono cambiare di tipo. | group fields cannot be retyped. | Gruppenfelder können nicht umgetypt werden. | les champs groupe ne peuvent pas changer de type. | los campos grupo no se pueden cambiar de tipo. |

Più il testo aggiornato di `seedBuilder.branchEditor.localizedBlockedSubField` (Task 7).

Docs:
- `docs/reference/seed-builder.md:L261`: il retype da/verso `repeater` **o `group`** è vietato (`422`,
  `retype-not-supported`); nella sezione `PUT /api/seeds/:slug` una riga: i sotto-campi senza `id` ricevono un id dal
  server come i branch.
- `docs/build/schema-modeling.md`: nel paragrafo del `group` scritto nello Sprint 1, una frase: dal seed builder si
  crea con il tipo "Gruppo" e i sotto-campi nel pannello del campo; l'Entry Editor lo mostra come un blocco con i
  sotto-campi e gli errori al loro posto.
- `CHANGELOG.md` "Unreleased" → "Added": il seed builder crea campi `group` e sotto-campi `file`; l'editor mostra un
  gruppo come un blocco di campi e i file dentro gruppi e righe di repeater; la tabella riassume un gruppo con
  miniatura e primo testo. "Fixed": un sotto-campo aggiunto dal seed builder non fa più fallire il salvataggio del seed.

### Task 10 — Test

Tutti nel tier unit (Vitest + Testing Library della dashboard, ambiente del pacchetto; nessun mock di moduli puri,
`testing_conventions.md` 3.10). Fixture: `CANONICAL_SEEDS` da `@beechcms/testing` (`posts.cover` br_12,
`posts.gallery` br_13); branch scritti a mano solo per input malformato o per tipi che il canonico non ha (3.5).

`components/fields/group.test.tsx` (nuovo)
- `GroupEdit` mostra un controllo etichettato per ogni sotto-campo dichiarato di `posts.cover` (Image, Alt text, Caption).
- `GroupEdit` mostra il segno di obbligatorio su Image e Alt text e non su Caption.
- scrivere in Alt text chiama `onChange` con l'oggetto intero e conserva il valore di Image.
- un valore array viene mostrato come gruppo vuoto e la prima modifica emette un oggetto.
- `errors: { alt: … }` mostra il messaggio sotto Alt text e nessun messaggio sotto Image.
- con `disabled` ogni controllo dei sotto-campi è disabilitato.
- `GroupDisplay` mostra `-` per `null` e per un gruppo con tutti i sotto-campi vuoti.
- `GroupDisplay` di un `cover` compilato mostra la miniatura dell'immagine e il testo di Alt text, mai JSON.
- `GroupDisplay` senza file valorizzato mostra il primo testo non vuoto.
- `getEditComponent('group')` è `GroupEdit` e `getDisplayComponent('group')` è `GroupDisplay`.

`components/fields/sub-field-errors.test.ts` (nuovo)
- `errorsUnder` ri-chiave `cover.alt` in `alt` sotto `cover`.
- `errorsUnder` conserva l'indice: `gallery[0].image` diventa `[0].image` sotto `gallery`, e `image` sotto `[0]`.
- `errorsUnder` ignora una chiave con prefisso simile (`cover_2.alt`) e la chiave uguale al prefisso.
- `errorsUnder(undefined, …)` restituisce un oggetto vuoto.

`components/fields/repeater.test.tsx` (aggiornati e nuovi)
- (`L180`, riscritto) `GenericItemRow` rende un sotto-campo `file` con l'editor dei media e salta `relation`, `repeater`, `group`.
- (`L330`, riscritto) un sotto-campo offre `file` tra i tipi e non `relation`, `repeater`, `group`.
- `BranchEditorForm` di un branch nuovo offre `group` tra i tipi di primo livello.
- `BranchItemRow` di un `group` mostra l'editor dei sotto-campi senza gli input min/max.
- passare un branch nuovo da `repeater` a `group` conserva `fields` e toglie `minItems`/`maxItems`.
- passare un branch nuovo da `group` a `text` toglie `fields`.
- `FieldEditRepeater` mostra l'errore `[1].image` solo nella seconda riga.
- `GenericItemRow` mostra il segno di obbligatorio su un sotto-campo `requiredOnCreate`.

`components/fields/policies-options-form.test.tsx`
- un `group` ha search, filter e sort disabilitati e public attivabile.

`features/entry-editor/test/unit/layout-elements.test.tsx` (nuovo; `TabSections` con `generateDefaultLayout(posts)` e
la mappa dei branch di `posts`)
- un errore `cover.alt` compare dentro il blocco del gruppo sotto Alt text e non come errore del campo Cover.
- un errore `cover` (gruppo obbligatorio mancante) compare sotto l'etichetta Cover.

`features/entry-editor/test/unit/localized-form.test.ts`
- `isBlankEditorValue` è true per un `group` con tutti i sotto-campi vuoti e false con un solo sotto-campo valorizzato.

`features/entry-editor/test/unit/template-values.test.ts`
- `templateModeBranches` toglie l'obbligatorietà ai sotto-campi di `cover`.
- `templateModeBranches` non marca come espressione un sotto-campo `date` dentro un gruppo (branch a mano: il
  canonico non ha date nei sotto-campi).
- `pickTemplateValues` omette `cover` lasciato vuoto e conserva `cover` con un sotto-campo valorizzato.
- Rinumerare i branch aggiunti dalla suite (`br_12…br_16` → `br_20…br_24`): oggi collidono con `posts.cover`/`gallery`.

`features/seed-builder/test/unit/seed-form-mapping.test.ts`
- `formDataToSeed` toglie gli id `br_new_*` dei sotto-campi e conserva quelli già salvati.

`features/seed-builder/test/unit/field-alias.test.ts`
- `branchIssue` restituisce `subFields` per un `group` senza sotto-campi.
- `branchIssue` restituisce `subFields` per un sotto-campo con alias vuoto o duplicato nello stesso contenitore.
- `branchIssue` restituisce null per un `repeater` senza sotto-campi.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

Dalla root del repo, in ordine:

```bash
pnpm --filter @beechcms/core build          # la dashboard legge gli export dello Sprint 1 dal build
pnpm --filter @beechcms/testing build
cd apps/dashboard && npx tsc --noEmit && cd ../..
node scripts/check-design-tokens.mjs --format agent apps/dashboard/src/components/fields apps/dashboard/src/features/entry-editor apps/dashboard/src/features/seed-builder
pnpm --filter @beechcms/dashboard test
pnpm beech test --diff
pnpm lint
pnpm docs:check
```

Nessuna migrazione D1, nessun cambio di API: `pnpm beech db:migrate` non è richiesto. Nessun controllo nel browser
richiesto dall'utente per le modifiche UI: la verifica visiva è sua.

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] Il seed builder offre `group` nella scelta rapida e nel tipo di un branch nuovo; un `group` ha l'editor dei
      sotto-campi senza min/max e search/filter/sort disabilitati.
- [ ] `file` è un tipo offerto ai sotto-campi di `group` e `repeater`; `group`, `repeater`, `relation` no.
- [ ] Un `group` senza sotto-campi, o con un alias di sotto-campo vuoto o duplicato, mostra l'issue `subFields` e
      blocca il salvataggio.
- [ ] Un seed con sotto-campi nuovi si salva: `formDataToSeed` non invia id `br_new_*` nei sotto-campi.
- [ ] Il retype di un `group` è disabilitato nella Danger Zone con la ragione.
- [ ] L'Entry Editor mostra un `group` come un blocco con i sotto-campi etichettati, il segno di obbligatorio e gli
      errori al percorso `alias.sotto_alias`; nessun `JsonEdit`/`JsonDisplay` registrato per `group`.
- [ ] Un sotto-campo `file` si carica con `MediaEdit` dentro un `group` e dentro una riga di repeater; gli errori di
      riga (`[i].alias`) compaiono nella riga giusta.
- [ ] La tabella mostra un `group` come miniatura/nome file + primo testo, `-` se vuoto; mai JSON grezzo.
- [ ] Il layout builder disegna un `group` come un blocco dei suoi sotto-campi.
- [ ] Un entry template può contenere un `group`: sotto-campi non obbligatori in template mode, gruppo vuoto non salvato.
- [ ] Nessuna copia locale dei sotto-tipi vietati resta nella dashboard (`REPEATER_DISALLOWED_SUBTYPES`,
      `LEAF_BRANCH_TYPES` rimossi; fonte: `SUBFIELD_DISALLOWED_TYPES`).
- [ ] Le chiavi nuove esistono nei 5 locales; `check-design-tokens` senza errori sui file toccati.
- [ ] `docs/reference/seed-builder.md`, `docs/build/schema-modeling.md`, `CHANGELOG.md` aggiornati; `pnpm docs:check` passa.
- [ ] `tsc --noEmit` della dashboard verde; `pnpm --filter @beechcms/dashboard test`, `pnpm beech test --diff` e
      `pnpm lint` verdi; i test nuovi rispettano `_config/testing_conventions.md`.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

L'executor NON deve:
- toccare `packages/*` o `apps/api` (contratto dello Sprint 1, già PASS);
- attivare `localized` sui sotto-campi, cambiare `localizationBlocker`/`withoutIneligibleLocalized`, il selettore di
  lingua dentro i compositi o la patch di scrittura per lingua → ROADMAP §3 `SubfieldLocalizationServer` e §4
  `SubfieldLocalizationDashboard`;
- toccare `seed-templates.ts`, `article.cover`, i modelli `image`/`seo`/`cta` o scrivere la guida → ROADMAP §5
  `GroupTemplatesAndGuide`;
- convertire repeater con `maxItems: 1` in `group` o cambiare la resa del repeater oltre a `file`, errori, obbligatorio
  e `disabled` nelle righe (`RepeaterDisplay` resta "N elementi");
- mostrare un `group` nelle card di galleria e kanban (`CARD_FORBIDDEN_TYPES` lo esclude dallo Sprint 1), nel filtro o
  nell'ordinamento per sotto-campo;
- escludere i compositi dal selettore del nome visualizzato (`DisplayNamePicker`): limite già condiviso col repeater,
  non richiesto dal brief;
- rendere il `group` a tutta larghezza nel layout (`FULL_WIDTH_BRANCH_TYPES` invariato);
- toccare il rilevamento "usato da" della libreria media (non è su `devs`, vedi Sprint 1);
- eseguire lo script di React Doctor o controlli nel browser.
