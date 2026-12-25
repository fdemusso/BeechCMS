# Sprint Plan — SubfieldLocalizationDashboard

Sprint 5 di 6 della serie `group` (`backlog/ROADMAP.md` §5). Pianificato il 2026-12-25. Branch `feature/group-field-dashboard`; i numeri di
riga si riferiscono al commit `4c0fa26d`. Salvo diversa indicazione i percorsi partono da `apps/dashboard/src/`.

### Pre-Computation Analysis

**Grafo:** rigenerato il 2026-12-25 con `graphify update . --force` (38 501 nodi).

**a) God Nodes**

| Simbolo | File | Perché conta |
|---|---|---|
| `FieldEditProps` (~41 nodi a profondità 2) | `components/fields/types.ts:25` | Contratto di ogni editor di campo. Riceve una prop facoltativa. |
| `useLocaleConfig()` (~26) | `features/shared/hooks/use-locale-config.ts:26` | Cancello di tutte le letture localizzate: oggi ignora i sotto-campi. |
| `useEntryEditorDialog()` | `features/entry-editor/hooks/use-entry-editor-dialog.tsx` | Tiene i valori del form e costruisce i payload di live, draft e template. |
| `carriesLocalizedContent()` / `hasLocalizedSubFields()` | `packages/core/src/engine/localization/localized-fields.ts:30`, `:25` | Già esportate da `@beechcms/core`: sostituiscono i controlli di primo livello. |
| `SubFieldList` | `components/fields/edit/sub-field-list.tsx:29` | Unico punto che disegna i sotto-campi di gruppi e righe. |

**b) Confini toccati**

- `apps/dashboard`: tutto il codice dello sprint.
- `@beechcms/core` e `apps/api`: nessuna modifica. Il contratto è quello dello Sprint 4.
- D1: nessuna migrazione.
- Documentazione: `docs/features/localization.md` e `CHANGELOG.md`.

**c) Impatto (`graphify affected`, depth 2) e come il piano lo gestisce**

- `FieldEditProps` → tutti gli editor, il registro, bulk edit, `field-block`, `field-ghost`. La prop nuova è facoltativa e la leggono solo i
  due editor compositi: nessun altro file cambia.
- `useLocaleConfig()` → editor, lista, kanban, cestino, `relation-label`. Con un seed che ha solo sotto-campi localizzati parte una richiesta
  delle impostazioni che prima non partiva. È l'effetto voluto.
- `RendererLocalization` → hook, `layout-elements`, view model, shell. Il tipo riceve un campo obbligatorio; lo costruisce solo l'hook
  (`:744`), nessun test lo costruisce.
- `localizationBlocker()` / `withoutIneligibleLocalized()` → `repeater-branch-options.tsx`, `repeater-branch-item.tsx`,
  `localized-options-form.test.tsx`. Cambia il secondo parametro: il test va adeguato (tabella sotto).
- `isBlankEditorValue()` → `localized-form.ts`, `template-values.ts` e il loro test. Cambia modulo.
- `foldFieldErrors()` e `localeCompletion()` → solo l'hook e `localized-form.test.ts`. Firme invariate.
- `SubFieldList`: il grafo non trova un nodo univoco; dal codice i chiamanti sono `group.tsx:38` e `repeater-generic-item.tsx:78`.

**Test esistenti che l'executor può modificare** (elenco completo)

| Test | Cambio ammesso |
|---|---|
| `components/fields/localized-options-form.test.tsx:33` "the toggle is disabled on a repeater sub-field and on a confidential field" | Il sotto-campo di un contenitore `plain` ora è attivo. Diventa: disattivo su un campo riservato e sul sotto-campo di un contenitore riservato. |
| stesso file `:81` "drops localized when a type or classification change makes it illegal" | Il secondo argomento diventa il contenitore. Il terzo caso (`subField: true`, testo) diventa un sotto-campo di un contenitore riservato. |
| stesso file `:105` "returns the same branch when localization stays legal" | Solo la chiamata: si toglie `false`. |
| `features/entry-editor/test/unit/localized-form.test.ts`, `describe` alle righe `:30`, `:50`, `:103`, `:256` | Si spostano, con le stesse attese, in `lib/localized-value.test.ts`. Qui si tolgono import e costanti rimasti inutilizzati. |
| `features/shared/hooks/use-locale-config.test.tsx` | Solo casi e fixture nuovi. |
| `test/cross-slice/content-list-localization.test.tsx` | Solo casi e fixture nuovi. |
| `test/cross-slice/bulk-edit-dialog.test.tsx:107` | Solo `mockSeed`: riceve un gruppo con un sotto-campo localizzato. Casi nuovi ammessi. |
| `test/cross-slice/entry-editor-localization.test.tsx` | L'helper `routeApi()` (`:90`) accetta seed ed entry facoltativi, con gli attuali come default; `renderEditor()` accetta lo slug allo stesso modo. Casi nuovi ammessi. |
| `features/entry-editor/test/unit/use-entry-editor-dialog.test.tsx` | Solo casi nuovi e, se serve, parametri facoltativi negli helper. |
| `components/fields/group.test.tsx`, `repeater.test.tsx`, `edit-fields.test.tsx` | Solo casi nuovi. |
| `features/entry-editor/test/unit/template-values.test.ts`, `layout-elements.test.tsx`, `lib/dynamic-columns.test.tsx` | Solo casi nuovi. |

Nessun'altra attesa esistente cambia. Se un test fuori da questa tabella fallisce, è una regressione del codice, non un test da adeguare.

**d) Scelte significative**

| Scelta | Motivo |
|---|---|
| Il form tiene i dizionari dentro gruppi e righe; ogni sotto-campo mostra una sola lingua. | Appiattire tutto il gruppo obbligherebbe a ricostruirlo a ogni tasto, e romperebbe le chiavi di riga e gli upload in corso, che si basano sull'oggetto riga. |
| Il payload contiene solo le lingue **cambiate rispetto ai valori aperti**. | Il draft non invia una versione (`handleSaveDraftOnly`, `:626`): mandare il dizionario intero cancellerebbe la traduzione salvata nel frattempo da un collega. La guida promette già che si inviano solo le lingue cambiate. |
| Il confronto col valore aperto, non un elenco di lingue "toccate" come al primo livello. | Le righe si aggiungono, si spostano e si tolgono: un elenco per posizione andrebbe risincronizzato a ogni mossa. Il confronto per `_id` è una funzione pura, e un testo riportato com'era non viene inviato. |
| La lingua di scrittura è quella con cui l'editor è stato disegnato. | Un callback in ritardo dell'editor rich text non deve scrivere l'italiano dentro l'inglese. |
| Struttura condivisa tra le lingue: righe, ordine e file sono unici, si traduce solo il testo. | È il contratto del server. Lo stesso schema è descritto per Payload: si localizzano i campi dentro l'array, non l'array ([guida](https://dev.to/u11d/how-to-show-default-locale-hints-in-localized-array-fields-in-payload-cms-2026-guide-41g3)). |
| Un valore vuoto nella lingua attiva mostra l'avviso e "Copy from default". | Il campo vuoto senza spiegazione è una lamentela nota per gli array localizzati di Payload (stessa guida). |
| Nel conteggio delle lingue un sotto-campo conta solo se ha un valore in almeno una lingua. | Una didascalia facoltativa vuota in ogni riga lascerebbe tutte le lingue "parziali" per sempre. È la stessa regola di `isMissing`. |
| Tabelle e riepiloghi mostrano la lingua predefinita del progetto. | Le tabelle non hanno un selettore di lingua; al primo livello è già così (`use-locale-config.ts:46`). La voce di roadmap diceva "lingua attiva". |
| Rendere riservato un contenitore toglie `localized` ai suoi sotto-campi. | È ciò che succede già a un campo di primo livello. Altrimenti il salvataggio del seed fallirebbe con Fatal 17. |

### VETO Audit

- **Regola 1 (YAGNI):** rispettata. Nessuna dipendenza, nessun endpoint, nessuno stato globale. I moduli nuovi servono a due chiamanti ciascuno,
  oppure contengono una regola pura da provare da sola (il patch dei compositi).
- **Regola 2 (Botanical Invariant):** rispettata. Nessuna query D1. Nessun alias cablato: si cammina su `seed.branches` e `branch.fields`.
- **Regola 3 (VSA):** una violazione evitata. `components/fields` ha bisogno di funzioni che oggi stanno in `features/entry-editor`: importarle da lì
  sarebbe una dipendenza da condiviso a feature. Il piano le sposta in `lib/`. Nessuna feature ne importa un'altra.
- **Regola 4 (Cloudflare):** rispettata. Nessuna migrazione o job.

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Il server accetta, unisce e risolve già i sotto-campi localizzati (Sprint 4), ma chi usa la dashboard non può attivarli. Se un seed li dichiara da
codice, oggi l'editor mostra `[object Object]` al posto del testo e la tabella non risolve la lingua.

Lo Sprint 6 pubblica modelli e una guida che spiega come avere un testo alternativo per ogni lingua. Quella guida deve descrivere un
percorso che funziona dal seed builder all'API: questo sprint lo completa.

Botanical Engine e VSA: la semantica resta in core. La dashboard aggiunge solo la vista per lingua e l'invio delle differenze.

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Contratto del server (Sprint 4), da rispettare e non modificare**

- Gruppo: un sotto-campo localizzato omesso resta com'è; `{ en: null }` cancella solo l'inglese; un sotto-campo non localizzato omesso viene
  rimosso, quindi va sempre rimandato. `cover: null` svuota tutto.
- In un update `cover: {}` **non** svuota il gruppo: `groupSchema()` (`packages/core/src/engine/validation/schema-builders.ts:547`) lo tratta come scrittura
  parziale. Omettere le lingue non cambiate è quindi sicuro anche se nel gruppo non c'è altro.
- Repeater: le righe si abbinano per `_id`; una riga non inviata viene eliminata; una riga con `_id` nuovo parte senza traduzioni.
- Un dizionario con sole lingue non registrate viene rifiutato con 400 se rimandato indietro. Il server considera vuoti solo `null` e il testo
  vuoto: un documento rich text vuoto o `{}` sarebbero salvati come traduzioni.
- Percorsi di errore: `cover.alt`, `cover.alt.en`, `gallery[0].alt`, `gallery[0].alt.en`.
- Un contenitore con sotto-campi localizzati deve avere storage `plain` (Fatal 17).
- Il draft si unisce a `{ ...live, ...draft }` (`apps/api/src/features/draft/draft.handler.ts:190`): sono gli stessi valori che l'editor apre.

**Entry Editor**

- `features/entry-editor/lib/localized-form.ts`: `dictionaryOf` `:54`, `parseJsonText` `:60`, `isBlankEditorValue` `:84`, `localeValue` `:95`,
  `withLocaleValue` `:100`, `localeCompletion` `:194`, `localizedFieldStates` `:211`, `foldFieldErrors` `:232`. Tutte guardano solo il primo livello.
- Hook: `localizedByAlias` `:299`, cancello `localeConfig` `:305`, `reloadDraft` `:361`, sincronizzazione dei valori del server `:447-468`, apertura
  in creazione e template `:485-516`, `buildPayload` `:544`, `localization` `:744` (solo con due o più lingue).
- `prepareSubmissionPayload()` (`:148`) converte già il testo dei sotto-campi `json` non localizzati (`parseJsonSubFields`, `:133`).
- `renderer/layout-elements.tsx`: badge della lingua `:126-130`, rimontaggio dell'editor per lingua `:143`, avviso e "Copy from default" `:152-171`.
- `lib/template-values.ts:65`: `pickTemplateValues()` scarta già un gruppo i cui sotto-campi sono tutti vuoti, dizionari compresi, tramite
  `isGroupValueEmpty()` di core.

**Campi compositi**

- `GroupEdit` (`edit/group.tsx:19`) e `GenericItemRow` (`edit/repeater/repeater-generic-item.tsx`) uniscono ogni modifica sull'ultimo valore
  noto (`latest`), perché un upload può finire tardi. Questa proprietà va conservata.
- `FieldEditRepeater.add()` (`edit/repeater/repeater.tsx:110`) crea la riga con `_id` e `""` per ogni sotto-campo. `""` si legge come dizionario vuoto.
- `TextEdit` (`edit/text.tsx:14`) forza il valore a stringa: un dizionario diventa `[object Object]`.

**Seed builder**

- `edit/repeater/repeater-localization.ts:12`: ogni sotto-campo è bloccato (`"sub-field"`) e `withoutIneligibleLocalized()` gli toglie `localized`.
- `CompositeOptionsForm` (`repeater-branch-options.tsx:384`) passa ai sotto-campi solo `activeSeedsForRelation` e `subField`.
- `BranchEditorForm` (`repeater-branch-item.tsx:125`): `isExisting` è sempre falso per un sotto-campo, perché alias e tipo restano modificabili.
- `formDataToSeed()` conserva già `localized` nei sotto-campi. Il retype di un contenitore è già bloccato.

**Letture**

- `use-locale-config.ts:28`, `use-content-list.ts:77`, `bulk-edit-dialog.tsx:62` controllano solo `isLocalizedBranch`.
- Kanban e cestino chiamano `useLocalizeEntryData()` senza cancello proprio: seguono `useLocaleConfig()` senza modifiche.
- `lib/dynamic-columns-lengths.ts:20` misura un gruppo come `String(oggetto)`, 15 caratteri: il riepilogo è sempre tagliato a 20.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

**Nuovi**
- `lib/localized-value.ts`, `lib/localized-value.test.ts`
- `lib/group-summary.ts`
- `components/fields/localization-marks.tsx`
- `components/fields/edit/sub-field-value.ts`
- `components/fields/sub-field-localization.test.tsx`
- `features/entry-editor/lib/localized-composites.ts`
- `features/entry-editor/test/unit/localized-composites.test.ts`
- `features/seed-builder/test/unit/field-badges.test.ts`

**Modificati — editor**
- `components/fields/types.ts`, `components/fields/index.ts`
- `components/fields/edit/sub-field-list.tsx`, `edit/group.tsx`, `edit/text.tsx`
- `components/fields/edit/repeater/repeater.tsx`, `repeater-generic-item.tsx`
- `features/entry-editor/lib/localized-form.ts`, `lib/template-values.ts` (solo import)
- `features/entry-editor/hooks/use-entry-editor-dialog.tsx`
- `features/entry-editor/renderer/layout-renderer.tsx`, `renderer/layout-elements.tsx`

**Modificati — seed builder**
- `components/fields/edit/repeater/repeater-localization.ts`, `repeater-branch-options.tsx`, `repeater-branch-item.tsx`
- `features/seed-builder/lib/field-badges.ts`
- `locales/{en,it,es,de,fr}.json`

**Modificati — letture**
- `features/shared/hooks/use-locale-config.ts`, `features/content-management/hooks/use-content-list.ts`, `features/bulk-edit/bulk-edit-dialog.tsx`
- `lib/dynamic-columns-lengths.ts`, `components/fields/display/group.tsx`

**Test esistenti:** quelli della tabella nella Pre-Computation Analysis.

**Documentazione:** `docs/features/localization.md`, `CHANGELOG.md`.

Nessun file di `packages/`, `apps/api` o migrazioni.

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

Regole per ogni task: intestazione SPDX nei file nuovi, virgolette doppie, nessun `any` nuovo. Per la UI valgono `#rules` e `#lookup` di
`_config/design_system.html`: si riusano solo classi già presenti nei file indicati.

## Task 1 — Funzioni sul singolo valore localizzato

**Crea `lib/localized-value.ts`**, puro, senza React. Sposta qui da `localized-form.ts` le funzioni che riguardano un solo valore:

```ts
export interface LocalizedFieldState {
  readonly isMissing: boolean
  readonly copyFromLocale: string | null
}
export function dictionaryOf(branch: Branch, stored: unknown, config: LocaleConfig): Record<string, unknown>
export function parseJsonText(branch: Pick<Branch, "type">, value: unknown): unknown
export function isBlankEditorValue(branch: Pick<Branch, "type" | "fields">, value: unknown): boolean
export function localeValue(branch: Branch, stored: unknown, locale: string, config: LocaleConfig): unknown
export function withLocaleValue(branch: Branch, stored: unknown, locale: string, value: unknown, config: LocaleConfig): Record<string, unknown>
export function localizedFieldState(branch: Branch, stored: unknown, locale: string, config: LocaleConfig): LocalizedFieldState
```

- I corpi restano quelli attuali, con i loro commenti. `localizedFieldState` è il corpo del ciclo di `localizedFieldStates` (`:219-223`), che ora la chiama.
- Si spostano anche gli aiuti privati `isRecord` e `isBlankRichtextDoc`. `localized-form.ts` importa ciò che usa.
- Nessun re-export da `localized-form.ts`: si aggiornano gli import di `template-values.ts`, dell'hook e di `layout-renderer.tsx`.

## Task 2 — Contesto della lingua e segnali condivisi

**`components/fields/types.ts`**

```ts
/** The content language the sub-fields of a composite show and edit. */
export interface FieldLocalization {
  readonly config: LocaleConfig
  readonly activeLocale: string
}
```

`FieldEditProps` riceve `readonly localization?: FieldLocalization`, con un commento che dice che la leggono solo gli editor compositi (come `errors`).
Il barrel `components/fields/index.ts` esporta il tipo.

**Crea `components/fields/localization-marks.tsx`**, estraendo da `layout-elements.tsx` markup e classi senza cambiarli:

```ts
export function LocaleBadge(props: { readonly locale: string }): React.ReactElement
export function MissingTranslationNote(props: {
  readonly locale: string
  readonly copyFromLocale: string | null
  /** Absent: the note shows without the copy button. */
  readonly onCopy?: () => void
}): React.ReactElement
```

- Usa le chiavi esistenti `content.editor.localization.missing` e `content.editor.localization.copyFromDefault`.
- Il pulsante appare solo se ci sono sia `copyFromLocale` sia `onCopy`.
- `layout-elements.tsx` usa i due componenti al posto del markup attuale; il risultato a schermo non cambia. Il barrel li esporta.

## Task 3 — Modificare una lingua dentro gruppi e righe

**Crea `components/fields/edit/sub-field-value.ts`**

```ts
export function withSubFieldValue(
  fields: readonly Branch[],
  record: Readonly<Record<string, unknown>>,
  alias: string,
  next: unknown,
  localization: FieldLocalization | undefined,
): Record<string, unknown>
```

Restituisce una copia di `record` con `alias` aggiornato. Se il sotto-campo è localizzato (`isLocalizedBranch`) e c'è `localization`, scrive `next` nella
lingua attiva con `withLocaleValue`, conservando le altre lingue, comprese quelle non registrate. Altrimenti sostituisce il valore.

**`GroupEdit` e `GenericItemRow`**

- Ricevono `localization` e la passano a `SubFieldList`. `FieldEditRepeater` la riceve da `FieldEditProps` e la passa a ogni `GenericItemRow`, non alle
  righe di tipo `branch` del seed builder.
- `setSubField` e `setField` usano `withSubFieldValue` partendo da `latest.current`. La lingua è quella del render in cui il callback è nato: non va letta
  da un ref. Così un callback in ritardo scrive nella propria lingua, ma sull'ultimo valore del gruppo.

**`SubFieldList`** riceve `readonly localization?: FieldLocalization`. Per un sotto-campo localizzato, quando `localization` è presente:

- il valore passato a `FieldEdit` è `localeValue(...)` nella lingua attiva;
- `FieldEdit` ha come `key` la lingua attiva, per lo stesso motivo scritto in `layout-elements.tsx:141`. I sotto-campi non localizzati non ricevono
  una `key`: cambiare lingua non deve interrompere un upload;
- con due o più lingue mostra `LocaleBadge` dopo l'etichetta e, se `localizedFieldState(...).isMissing`, `MissingTranslationNote` sotto il controllo e
  prima dell'errore;
- la copia chiama `onChange(alias, valore predefinito)`, quindi è una modifica come le altre. In sola lettura (`readOnly` o `disabled`) `onCopy` è assente.

Con una sola lingua il dizionario si modifica comunque, nella lingua predefinita, senza badge né avvisi.

**`TextEdit`**: un valore oggetto si mostra come `JSON.stringify(value)`. Serve quando la localizzazione è stata disattivata e il dizionario è ancora
salvato: l'avviso del seed builder promette il testo grezzo. Nessuna conversione silenziosa: finché l'utente non scrive, il valore resta l'oggetto.

## Task 4 — Patch dei compositi

**Crea `features/entry-editor/lib/localized-composites.ts`**, puro.

```ts
/**
 * The save value of a group or repeater with localized sub-fields: non-localized sub-fields as they are, localized
 * ones reduced to the languages that differ from `opened`.
 */
export function buildCompositePatch(branch: Branch, value: unknown, opened: unknown, config: LocaleConfig): unknown
```

Regole:

1. Un gruppo si confronta con `opened`; una riga con la riga di `opened` che ha lo stesso `_id`, mai per posizione.
2. Un valore di gruppo che non è un oggetto (`null`, `""`) e una lista che non è un array passano invariati. Lo stesso vale per una riga che non è un oggetto.
3. Tutti i sotto-campi non localizzati, `_id` compreso, e le chiavi non dichiarate passano invariati.
4. Per un sotto-campo localizzato si guardano solo le lingue registrate. Per ognuna si confrontano il valore attuale e quello aperto:
   - entrambi vuoti secondo `isBlankEditorValue`: omessa;
   - pieno prima, vuoto ora: `null`;
   - altrimenti, dopo `parseJsonText`, omessa se i due valori sono uguali per struttura, inviata se diversi.
5. Se non resta nessuna lingua, il sotto-campo è omesso.
6. Riga nuova, o `opened` assente: nessuna lingua è uguale al valore aperto, quindi partono tutte quelle piene. Non si inviano mai `null` superflui.
7. L'ordine delle righe è quello di `value`. La funzione non modifica gli argomenti e non lancia mai.

Il confronto per struttura usa la serializzazione JSON: un falso "diverso" per ordine delle chiavi invia al massimo una lingua in più, non perde dati.
Un testo `json` non valido viene inviato come scritto, e il server risponde con il percorso del campo, come per i sotto-campi non localizzati.

**`localized-form.ts`**

- `localeCompletion()`: ai campi di primo livello, contati come oggi, aggiunge una voce per ogni sotto-campo localizzato di un gruppo e una per ogni
  coppia riga e sotto-campo di un repeater, solo se il valore è pieno in almeno una lingua, anche non registrata. Una voce è piena in una lingua se
  `localeValue` non è vuoto.
- `foldFieldErrors()`: `<gruppo>.<sotto>.<lingua>…` diventa `<gruppo>.<sotto>` e `<repeater>[n].<sotto>.<lingua>…` diventa `<repeater>[n].<sotto>`, con il
  prefisso `EN: `. Vale solo se il sotto-campo è localizzato e il segmento è un codice lingua (`isLocaleCode`). Ogni altro percorso resta com'è.
- Aggiornare il commento di modulo: i compositi conservano i dizionari nel form e il loro patch sta in `localized-composites.ts`.

**`pickTemplateValues()`** non cambia: in modalità template il valore aperto è vuoto (Task 5), quindi il patch contiene solo lingue piene. Cambia
solo l'import del Task 1.

## Task 5 — Hook e renderer

**`use-entry-editor-dialog.tsx`**

- Nuovo `seedCarriesLocalized`: `seedBranches.some(carriesLocalizedContent)`. Sostituisce `localizedByAlias.size > 0` in `localeConfig` (`:305`) e
  `isLocaleConfigPending` (`:306`). `localizedByAlias` resta per i campi di primo livello.
- Nuovo stato `openedValues: Record<string, unknown>`, i valori rispetto ai quali si calcolano le differenze. Si imposta **nello stesso punto e con lo stesso
  oggetto** di ogni `setFormData` che carica dati del server: sincronizzazione (`:456`, `:461`) e `reloadDraft` (`:367`). Nei due rami di creazione e template
  (`:501-515`) vale `{}`: valori precompilati, righe e traduzioni di un modello vanno inviati tutti.
- `buildPayload()` (`:544`): dopo `prepareSubmissionPayload`, ogni alias presente nel payload il cui branch ha `hasLocalizedSubFields` passa per
  `buildCompositePatch(branch, payload[alias], openedValues[alias], localeConfig)`. Senza `localeConfig` il payload resta com'è oggi. Lo stesso
  `buildPayload` serve live, draft e template: nessuna copia della regola.
- `localization` (`:744`): presente ogni volta che esiste `localeConfig`, anche con una lingua. `fields` è `{}` con una sola lingua, così il primo livello
  non mostra segnali. `headerSlot` resta legato a due o più lingue.

**`layout-renderer.tsx`**: `RendererLocalization` riceve `readonly config: LocaleConfig`. Aggiornare il commento: è presente quando il seed ha contenuto
localizzato, a qualsiasi livello.

**`layout-elements.tsx`**: a `FieldEdit` si passa `localization={{ config, activeLocale }}` solo per un branch composito, accanto a `errors` (`:149`).
Il composito stesso non riceve la `key` della lingua: si rimontano solo i suoi sotto-campi localizzati.

## Task 6 — Seed builder

**`repeater-localization.ts`**

```ts
export type LocalizationBlocker = "classification" | "container-classification"
/** `container` is the group or repeater `branch` is a sub-field of; absent for a top-level branch. */
export function localizationBlocker(branch: Branch, container?: Branch): LocalizationBlocker | null
export function withoutIneligibleLocalized(branch: Branch, container?: Branch): Branch
```

- Per un sotto-campo conta lo storage del contenitore (`resolveClassification(container).storage`); per un campo di primo livello il proprio.
- `withoutIneligibleLocalized` controlla anche i sotto-campi: se `branch` è un composito con storage diverso da `plain`, toglie `localized` da ciascuno.
  Un sotto-campo di tipo non ammesso lo perde come oggi. Se non cambia nulla restituisce lo stesso oggetto.

**Passaggio del contesto**

- `RepeaterMeta.branchItemContext` (`repeater.tsx:42`) riceve `container?: Branch` e `onOpenLanguages?: () => void`; `FieldEditRepeater` li passa a `BranchItemRow`.
- `BranchItemRowProps` e `BranchEditorFormProps` ricevono `container?: Branch`; `BranchItemRowProps` anche `onOpenLanguages?: () => void`.
- `CompositeOptionsFormProps` riceve `tableEmpty?: boolean` e `onOpenLanguages?: () => void`. Il form mette nel contesto `container: branch`, `tableEmpty` e
  `onOpenLanguages`. `BranchEditorForm` glieli passa (`repeater-branch-item.tsx:295`).
- `emitChange` (`repeater-branch-item.tsx:144`) chiama `withoutIneligibleLocalized(updated, container)`.

**`LocalizedOptionsForm`** (`repeater-branch-options.tsx:707`)

- La prop `subField` è sostituita da `container?: Branch`. Aggiornare i commenti che dicono "never localizable".
- `BranchEditorForm` passa `isExisting={!branch.id.startsWith("br_new_")}`: per l'avviso conta se il campo è salvato, non se alias e tipo sono bloccati. La
  variabile locale `isExisting` del form non cambia.
- Il blocco `container-classification` mostra `localizedBlockedContainer`. L'avviso di disattivazione di un sotto-campo usa
  `localizedDisableWarningSubField`; al primo livello resta quello attuale.

**`field-badges.ts`**: un composito con `hasLocalizedSubFields` riceve un badge con `id: "localized"`, icona `Language` ed etichetta
`seedBuilder.branchEditor.localizedSubFields`. Un campo localizzato resta com'è.

**Chiavi i18n** sotto `seedBuilder.branchEditor`, nei cinque file. Si elimina `localizedBlockedSubField`; si aggiungono:

| Lingua | `localizedBlockedContainer` |
|---|---|
| en | This group or repeater is confidential or restricted, so its sub-fields can't be localized. |
| it | Questo gruppo o ripetitore è riservato o ristretto, quindi i suoi sotto-campi non possono essere localizzati. |
| es | Este grupo o repetidor es confidencial o restringido, por lo que sus subcampos no se pueden localizar. |
| de | Diese Gruppe oder dieser Repeater ist vertraulich oder eingeschränkt, daher können die Unterfelder nicht lokalisiert werden. |
| fr | Ce groupe ou répéteur est confidentiel ou restreint : ses sous-champs ne peuvent donc pas être localisés. |

| Lingua | `localizedDisableWarningSubField` |
|---|---|
| en | Existing translations stay stored. An entry that has them can't be saved until you replace this sub-field's value or turn localization back on. |
| it | Le traduzioni esistenti restano salvate. Un contenuto che le contiene non si può salvare finché non sostituisci il valore di questo sotto-campo o riattivi la localizzazione. |
| es | Las traducciones existentes se conservan. Una entrada que las tenga no se puede guardar hasta que sustituyas el valor de este subcampo o vuelvas a activar la localización. |
| de | Bestehende Übersetzungen bleiben gespeichert. Ein Eintrag mit Übersetzungen kann erst gespeichert werden, wenn Sie den Wert dieses Unterfelds ersetzen oder die Lokalisierung wieder aktivieren. |
| fr | Les traductions existantes restent stockées. Une entrée qui en contient ne peut pas être enregistrée tant que vous n'avez pas remplacé la valeur de ce sous-champ ou réactivé la localisation. |

| Lingua | `localizedSubFields` |
|---|---|
| en | Localized sub-fields |
| it | Sotto-campi localizzati |
| es | Subcampos localizados |
| de | Lokalisierte Unterfelder |
| fr | Sous-champs localisés |

## Task 7 — Letture

- `use-locale-config.ts:28`: il cancello usa `carriesLocalizedContent`. Rinominare la variabile in `hasLocalizedContent` e aggiornare i due commenti (`:22`, `:40`).
- `use-content-list.ts:77`: stesso cambio. La risoluzione dei sotto-campi la fa già `resolveLocalizedFields` di core.
- `bulk-edit-dialog.tsx:62`: `carriesLocalizedContent`, perché il server rifiuta anche i contenitori. Aggiornare i commenti `:58` e `:61`.

**Crea `lib/group-summary.ts`**

```ts
/** The first declared text sub-field of a group that holds text, as the table summary shows it; `null` when there is none. */
export function groupSummaryText(fields: readonly Branch[], value: unknown): string | null
```

- È la regola di `display/group.tsx:29` (`type === "text"`, valore stringa, non vuoto per `isEffectivelyEmpty`). `GroupDisplay` la usa al posto della propria ricerca.
- `dynamic-columns-lengths.ts`: nuovo ramo `group` in `computeMaxLengthForBranch` (`:104`), che misura `groupSummaryText` di ogni riga con gli stessi limiti di 20 e 60.

## Task 8 — Documentazione

**`docs/features/localization.md`**
- "Marking a Field as Localized" (`:77`): **Localized** si attiva nel Seed Builder anche sui sotto-campi di un gruppo o repeater.
- "Editing in the Dashboard" (`:264-272`): il selettore vale anche dentro gruppi e righe; file, ordine e numero delle righe sono comuni a tutte le lingue; un
  sotto-campo conta nello stato di una lingua solo se è compilato in almeno una; "Copy from default" è disponibile anche lì.
- Stessa sezione, una frase: elenchi e tabelle mostrano la lingua predefinita.

**`CHANGELOG.md`**, Unreleased → Added, subito dopo la prima voce (sotto-campi localizzati lato server): una voce che descrive interruttore nel Seed Builder, modifica
per lingua nell'Entry Editor e invio delle sole lingue cambiate. In Fixed: il riepilogo di un gruppo in tabella non è più tagliato a 20 caratteri quando c'è spazio.

## Task 9 — Test

Fixture comune: `posts.cover` e `posts.gallery` da `CANONICAL_SEEDS`, con `localized: true` aggiunto ad `alt` in una copia locale (i seed canonici non hanno sotto-campi
localizzati e non vanno modificati). Configurazione: `{ locales: ["it", "en"], defaultLocale: "it" }`. Un tipo di sotto-campo mancante (`richtext`, `json`) si aggiunge
alla copia con un commento che lo spiega.

**`lib/localized-value.test.ts`** (unit) — i quattro `describe` spostati, più `localizedFieldState`:
- marks a value missing in the active locale and names the default locale as copy source
- offers no copy source when the active locale is the default
- marks nothing missing when no locale holds a value

**`features/entry-editor/test/unit/localized-composites.test.ts`** (unit) — `buildCompositePatch`:
- group: sends only the changed language of alt and keeps the image
- group: omits alt when no language changed, leaving only the non-localized sub-fields
- group: sends null for a language that was cleared
- group: omits a language edited back to its opened value
- group: omits a dictionary that holds only unregistered locales
- group: reads an opened plain value as the default locale, so adding English sends English only
- group: passes null and an empty string through unchanged
- group: sends json text as parsed JSON and omits it when it equals the opened value
- group: sends null, not an empty doc, for a cleared richtext translation
- repeater: pairs rows by _id after a move, so an unchanged row sends its _id and image without alt
- repeater: sends every filled language of a row whose _id was not opened, and no null
- repeater: leaves out a removed row and keeps the order of the current list
- leaves the current value and the opened value unmodified

**`features/entry-editor/test/unit/localized-form.test.ts`** (unit) — casi nuovi:
- `localeCompletion`: counts a group sub-field and one slot per repeater row when they hold a value in some language
- `localeCompletion`: does not count a sub-field that is blank in every language
- `foldFieldErrors`: maps cover.alt.en to cover.alt and gallery[0].alt.en to gallery[0].alt, prefixed by EN
- `foldFieldErrors`: keeps cover.image.en verbatim because image is not localized

**`features/entry-editor/test/unit/template-values.test.ts`** (unit) — casi nuovi:
- keeps a group whose only value is a translation of alt
- drops a group whose translations are all blank

**`components/fields/sub-field-localization.test.tsx`** (unit, `vi.mock("@/lib/upload")` come in `group.test.tsx`):
- `GroupEdit`: shows the active language of alt and the shared image value
- `GroupEdit`: typing in English emits both languages, with Italian unchanged
- `GroupEdit`: keeps an unregistered stored language when another one is typed
- `GroupEdit`: shows the EN badge on Alt text and none on Image
- `GroupEdit`: Copy from default emits the Italian text under English
- `GroupEdit`: shows the missing note without a copy button when read-only
- `GroupEdit`: with one language edits the default translation and shows no badge
- `GroupEdit`: an upload that ends after the language switch keeps the English text typed meanwhile
- `FieldEditRepeater`: typing in English in the second row emits it in that row only, with every _id unchanged
- `FieldEditRepeater`: a row just added emits the typed text under the active language
- `withSubFieldValue`: replaces a non-localized value and leaves the input record unmodified

**`components/fields/edit-fields.test.tsx`** (unit) — `TextEdit`: shows a leftover dictionary as JSON text instead of [object Object].

**`features/entry-editor/test/unit/layout-elements.test.tsx`** (unit) — shows the active-language alt inside the Cover group when localization is given.

**`features/entry-editor/test/unit/use-entry-editor-dialog.test.tsx`** (unit, harness rpc esistente):
- saving a draft after an English alt edit sends only the English alt of cover
- after reloading a conflicted draft, the next save sends only what changed from the reloaded values

**`test/cross-slice/entry-editor-localization.test.tsx`** (unit, harness rpc esistente). Il gruppo usa solo sotto-campi `text` (`alt` localizzato, `credit` no), perché l'editor
dei file richiede endpoint che l'harness non offre; scriverlo in un commento:
- a seed whose only localized content is a sub-field shows the locale switcher
- switching to EN shows the English alt and leaves Credit unchanged
- saving after typing the English alt sends { cover: { credit, alt: { en } } } without Italian
- creating with a pre-filled translated group sends both languages
- a 400 on cover.alt.en shows its message, prefixed by EN, on Alt text (si asserisce il messaggio sul campo)
- with one content language, typing alt saves it under the default locale and shows no switcher

**`components/fields/localized-options-form.test.tsx`** (unit) — i tre test della tabella, più:
- a text sub-field of a plain group gets an enabled toggle that sets localized: true
- a sub-field of a confidential group shows the container reason
- turning localization off on a stored sub-field of a table with entries warns that such entries can't be saved
- turning it off on a new sub-field shows no warning
- `withoutIneligibleLocalized`: making a group confidential drops localized from its sub-fields and keeps their other properties
- `withoutIneligibleLocalized`: returns the same group when its storage is plain

**`components/fields/repeater.test.tsx`** (unit) — `BranchItemRow` di un repeater: toggling Localized on a sub-field emits it inside branch.fields; changing that sub-field to number removes it.

**`features/seed-builder/test/unit/field-badges.test.ts`** (unit) — `fieldBadges`:
- gives a group with a localized sub-field the localized sub-fields badge
- gives a group without one no localized badge
- gives a localized text field the Localized badge

**Letture**
- `use-locale-config.test.tsx`: returns the config when the only localized content is a sub-field; `useLocalizeEntryData` resolves cover.alt to the default locale.
- `content-list-localization.test.tsx`: exposes cover.alt and every gallery row's alt in the default locale.
- `bulk-edit-dialog.test.tsx`: does not offer a group with a localized sub-field in the field picker.
- `lib/dynamic-columns.test.tsx`: measures a group by its first filled text sub-field, capped at 60; returns 20 for a group without text.

Parità delle chiavi i18n: già coperta da `locales.test.ts`.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

```bash
pnpm build
pnpm type-check
pnpm --filter @beechcms/dashboard test
pnpm lint
pnpm lint:tests
node scripts/check-design-tokens.mjs --format agent <file .tsx toccati>
node scripts/test-coverage-diff.mjs --base origin/devs
pnpm docs:check
```

- **Tipi della dashboard:** il controllo reale è `pnpm type-check`; `tsc --noEmit` lì non controlla nessun file.
- **Copertura:** usare lo script diretto, perché `pnpm beech test --diff` non inoltra `--base` e il `devs` locale è indietro. Lo script ignora i file non
  tracciati: misurarli con una copia dell'indice (`GIT_INDEX_FILE` temporaneo e `git add -N`), senza toccare l'indice reale.
- **`pnpm-lock.yaml`:** è già modificato prima dello sprint e non fa parte del lavoro.
- **Non usare** lo script di react-doctor, il database locale o i volumi Docker. `pnpm beech db:migrate` non serve.
- **Controllo a mano, facoltativo, per Flavio:** gruppo con `alt` localizzato, due lingue, salvataggio in inglese, riordino di due righe, riapertura.

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] Nel seed builder `localized` si attiva sui sotto-campi `text`, `richtext` e `json` di un gruppo o repeater `plain`, e il salvataggio lo conserva.
- [ ] Su un contenitore riservato o ristretto l'interruttore è disattivo con il motivo; rendere riservato un contenitore toglie `localized` dai sotto-campi.
- [ ] Il selettore di lingua appare anche se il solo contenuto localizzato è un sotto-campo, e cambia il testo dentro gruppi e righe.
- [ ] File, sotto-campi non localizzati, ordine e `_id` delle righe non cambiano al cambio di lingua.
- [ ] Badge, avviso di traduzione mancante e "Copy from default" funzionano nei sotto-campi come al primo livello; in sola lettura non si copia.
- [ ] Live, draft e template usano lo stesso `buildPayload`; live e draft inviano solo le lingue cambiate, creazione e template tutte quelle piene.
- [ ] Ogni riga inviata ha il suo `_id` e tutti i sotto-campi non localizzati.
- [ ] Svuotare una lingua invia `null` solo per quella; un documento rich text vuoto o `{}` non diventa una traduzione.
- [ ] Un errore su `cover.alt.en` o `gallery[0].alt.en` appare sotto il sotto-campo con il prefisso `EN:`.
- [ ] Lista, kanban, cestino e riepilogo del gruppo mostrano la lingua predefinita, mai un oggetto grezzo.
- [ ] La modifica in blocco non offre contenitori con sotto-campi localizzati.
- [ ] Con una sola lingua non compaiono selettore, badge o avvisi; il testo si salva nella lingua predefinita.
- [ ] Un seed senza contenuto localizzato non richiede le impostazioni e invia gli stessi payload di oggi.
- [ ] `components/fields` non importa da `features/`; nessun re-export da `localized-form.ts`; nessuna dipendenza nuova; nessun `any` nuovo.
- [ ] Le chiavi nuove esistono nelle cinque lingue e `localizedBlockedSubField` non esiste più.
- [ ] Nessun file di `packages/` o `apps/api` modificato; modificati solo i test esistenti nominati nel piano.
- [ ] `docs/features/localization.md` e `CHANGELOG.md` descrivono il comportamento della dashboard.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- Modelli `image`, `seo`, `cta`, `article.cover` come gruppo e guida alla modellazione: `ROADMAP.md` §6.
- Modifiche a core, API, migrazioni, generatore tipi, MCP o ai seed canonici.
- Conversione dei valori salvati quando `localized` viene disattivato. L'editor rich text con un dizionario rimasto dopo la disattivazione segue il comportamento del
  primo livello e non è stato verificato: segnalarlo se dà problemi, senza correggerlo qui.
- Righe e file diversi per lingua: il contratto prevede una struttura unica.
- Lingua attiva nelle tabelle, filtri o ordinamento sui sotto-campi.
- Una riga che un collega ha tolto dal draft mentre la si modifica viene ricreata con le sole lingue cambiate. Evitarlo richiede una versione nel salvataggio del draft,
  cioè una modifica del contratto server.
- Difetti già presenti e indipendenti: `id` HTML ripetuti dei sotto-campi, errori che non seguono una riga spostata, `disabled` ignorato da `TextEdit` e `MediaEdit`.
- Widget della home disattivati: non toccarli né riabilitarli.
- Commit, push, cambio di branch e `pnpm pipeline`.
