# Sprint Plan — GroupTemplatesAndGuide

Sprint 6 di 6, ultimo della serie `group` (`backlog/ROADMAP.md` §6). Pianificato il 2026-12-25. Branch `feature/group-field-dashboard`; i
numeri di riga si riferiscono al commit `344cfdac`. Abbreviazioni: `DASH/` = `apps/dashboard/src/`, `CORE/` = `packages/core/src/`.

### Pre-Computation Analysis

**a) God Nodes e simboli centrali**

| Simbolo | File | Perché conta |
|---|---|---|
| `isCompositeBranch()` (grado 13) | `CORE/engine/validation/composite-branch.ts:21` | Definisce cos'è un gruppo per validazione, policy, localizzazione e seed builder. Non cambia. |
| `seed-layout.ts` | `CORE/dashboard-layout/seed-layout.ts` | Regole del layout predefinito e degli slot delle card. Oggi ignorano le immagini dentro i gruppi. |
| `buildTemplate()` | `DASH/features/seed-builder/lib/seed-templates.ts:137` | Unico costruttore dei modelli. Oggi solo campi piatti. |
| `FieldsStep()` | `DASH/features/seed-builder/components/FieldsStep.tsx:51` | Unico punto che inserisce campi e modelli. |
| `CardConfigDialog()` | `DASH/features/shared/components/card-config-dialog.tsx:31` | Scelta degli slot, condivisa da galleria e Kanban. |

**b) Confini toccati**

- `@beechcms/core`: tre funzioni pure nuove e tre regole riviste in `seed-layout.ts`. Nessun tipo, schema o firma esistente cambia.
- `apps/api`: nessuna modifica al codice; un solo caso di integrazione in più.
- `apps/dashboard`: seed builder, galleria, Kanban, dialogo della card, cinque file di lingua.
- `e2e/`: una specifica nuova e una costante da correggere. Documentazione e CHANGELOG.
- D1: nessuna migrazione. I seed esistenti non vengono riscritti.

**c) Impatto (`graphify affected`, depth 2) e come il piano lo gestisce**

- `buildTemplate` → `FieldsStep.tsx`, `SeedFormDialog.tsx`, `seed-templates.test.ts`. La firma riceve un terzo parametro: si aggiornano il
  chiamante e il test.
- `seed-layout.ts` → `content-view.ts`, `content-view.repository.ts`, `relation-avatar.ts`, `seed-validation.ts`, `manifest-validation.ts` e
  i loro test. `isImageMediaBranch` resta com'è, quindi avatar (`relation-avatar.ts:20`) e Fatal 1b (`seed-validation.ts:100`) non cambiano.
- `resolveCardFields` → `use-content-gallery.ts`, `content-gallery.tsx`, `gallery-view-renderer.tsx` e i test. Firma invariata.
- `CardConfigDialog` → renderer di galleria e Kanban. Props invariate.
- Il grafo non risolve in modo univoco `isImageMediaBranch`, `generateDefaultLayout`, `validateCardConfigAgainstSeed`, `isSeoBranch`: i
  chiamanti sono stati cercati con `git grep`. `generateDefaultLayout` è usata da `builder-pane.tsx:65`, `use-layout-builder.ts:437` e
  `use-entry-editor-dialog.tsx:331`.
- `layout-elements.test.tsx:12` genera il layout dal `posts` canonico. Con `image` e `cover` i candidati diventano due e nessuno apre la
  scheda; il gruppo resta nella prima scheda e le attese del test non cambiano.

**Test esistenti che l'executor può modificare** (elenco completo)

| Test | Cambio ammesso |
|---|---|
| `DASH/features/seed-builder/test/unit/seed-templates.test.ts` | Chiamate a `buildTemplate` col terzo argomento. `asSeed` (`:18`) sostituisce anche gli id dei sotto-campi. "uses client-only ids…" (`:41`) copre anche i sotto-campi. "has a translated name and field labels in both languages" (`:48`) passa a cinque lingue e cambia nome. Casi nuovi. |
| `CORE/dashboard-layout/seed-layout.test.ts` | Solo casi nuovi. |
| `CORE/dashboard-layout/relation-avatar.test.ts` | Solo casi nuovi. |
| `DASH/features/content-gallery/test/unit/resolve-card-fields.test.ts`, `gallery-card-display.test.ts`, `gallery-view-renderer.test.tsx` | Solo casi nuovi. |
| `DASH/features/content-kanban/utils/kanban-card-display.test.ts` | Solo casi nuovi. |
| `DASH/features/shared/test/unit/card-config-dialog.test.tsx` | Solo casi nuovi. |
| `DASH/features/seed-builder/test/unit/seed-form-mapping.test.ts` | Solo casi nuovi. |
| `apps/api/src/features/content/test/integration/content-views.integration.test.ts` | Solo casi nuovi. |
| `e2e/tests/bulk-transfer.e2e.ts:34` | Solo la costante `POSTS_CSV_DISABLED_TEXT` e il commento di testa che conta i branch di `posts`. |

Nessun'altra attesa esistente cambia. Se fallisce un test fuori da questa tabella, è una regressione del codice.

**d) Verifica del brief contro la serie**

| Requisito del brief | Stato |
|---|---|
| Regole 1–8, 10–12; storie su gruppo, alt obbligatorio, alt per lingua, `?lang`, `file` nel repeater, seed esistenti | Consegnati dagli Sprint 1–5. |
| Modelli `image`, `seo`, `cta`, `article.cover` come gruppo, guida, tre gruppi dal seed builder all'API | **Questo sprint.** |
| Copertina-gruppo visibile dove lo era il campo `file` (implicito in `article.cover`) | Mancava: galleria, slot Media, Kanban e layout predefinito leggono solo un `file` di primo livello. **Questo sprint** (Task 1 e 3). |
| "Documentazione di riferimento": `defineField.group` | Mancava in `docs/build/schema-manifest.md`. **Questo sprint.** |
| Regola 9 e storia 10: "usato da" e cancellazione protetta | **Lacuna dichiarata.** La funzione non esiste su `origin/devs`: vive nei rami non uniti `feature/media-usage-detection` e successivi, dove `MEDIA_BEARING_BRANCH_TYPES` non contiene `group`. Purge e accesso ai media coprono già i gruppi. Chi unisce quei rami deve tenere `group` nella costante, con un test: nota nella ROADMAP. |
| `file` non valido: errore sul sotto-campo | Consegnato (Sprint 1 e 2). |
| Ricerca full-text sui sotto-campi | Verificata: non indicizzati. Limite documentato, ripreso dalla guida. |

Difetto della serie trovato in mappatura: `posts` canonico ha `cover` e `gallery` dallo Sprint 1, ma `POSTS_CSV_DISABLED_TEXT` non li elenca,
quindi due test e2e aspettano un testo che la dashboard non mostra più. Si corregge qui.

**e) Scelte significative**

| Scelta | Motivo |
|---|---|
| `image`, `seo` e `cta` sono **gruppi pronti** inseribili in qualunque tipo di contenuto, non tipi di contenuto. | Sono blocchi dentro un articolo o una pagina. Un tipo "SEO" con le sue voci non serve a nessuno. Il plugin SEO di Payload fa lo stesso: aggiunge a una collezione un gruppo con titolo, descrizione e immagine ([docs](https://payloadcms.com/docs/plugins/seo)). |
| Il menu dei gruppi pronti resta sempre disponibile, anche modificando un tipo esistente. | Aggiungere un campo è additivo. Chi ha già un sito è chi ha più bisogno dell'alt. |
| `article.cover` usa la stessa definizione del gruppo `image`. | Una sola fonte: i due non possono divergere. |
| Nel gruppo `image` file e alt sono obbligatori, ma il gruppo è facoltativo. | L'alt serve solo se c'è l'immagine (brief, regola 4). |
| `localized` resta spento nei gruppi pronti; la guida spiega come attivarlo. | Con una sola lingua non serve e blocca la modifica in blocco. Attivarlo dopo è solo metadato e non perde nulla; spegnerlo lascia dizionari da ripulire. |
| Alias predefinito `main_image`, non `image`. | Evita `image.image` nel contratto pubblico. |
| Una copertina-gruppo vale nello slot Media, mai in titolo, sottotitolo o metadati. | Solo lo slot Media mostra un'immagine; altrove un gruppo darebbe testo composto. |
| Il layout predefinito mette in testa un gruppo solo se il **primo** sotto-campo è l'immagine. | Riconosce il blocco immagine e non sposta in alto un gruppo "autore" con foto in fondo. |
| Un gruppo `seo` va nella scheda SEO. | La scheda esiste già e oggi accoglie solo alias `meta*`: resterebbe vuota accanto a un gruppo SEO messo nei dati. |
| L'avatar di una relazione resta un `file` di primo livello. | L'API legge quella colonna come URL; estenderla cambierebbe query e contratto senza una richiesta del brief. |

### VETO Audit

- **Dialetto Botanico:** rispettato. Nessuna query D1 nuova: le regole nuove sono funzioni pure in `@beechcms/core`.
- **Vertical Slice:** rispettato. La regola "quale immagine rappresenta questo campo" sta nel core, così galleria, Kanban e `features/shared`
  la leggono da lì senza importarsi a vicenda. I gruppi pronti restano dentro `features/seed-builder`.
- **Dipendenze:** nessuna nuova. **Violazioni:** nessuna.

================================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
================================================================================

Gli Sprint 1–5 hanno dato a BeechCMS gruppi, file nei sotto-campi e alt per lingua. Oggi però chi parte da zero trova un modello "Articolo" con
una copertina senza alt, e deve scoprire da solo come costruire la struttura giusta. Il brief chiede che l'uso corretto sia il percorso più
facile.

È l'ultimo sprint perché modelli e guida fissano nomi e forme che diventano contratto pubblico dei siti nuovi: dovevano aspettare un
comportamento definitivo. La serie non va rilasciata prima: con `article.cover` ancora `file`, ogni nuovo articolo nasce con la forma sbagliata.

Lo sprint chiude anche un vuoto che il cambio di `article.cover` renderebbe visibile: senza il Task 1 e il Task 3 la copertina sparirebbe dalla
galleria, dal Kanban e dalla testa dell'editor.

================================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
================================================================================

- **Modelli.** `TemplateField` (`seed-templates.ts:18`) descrive solo campi piatti; `article.cover` è un `file` (`:94`). La riga "Start from"
  appare solo creando un tipo senza campi (`FieldsStep.tsx:126`).
- **Aggiunta rapida.** Nome, tipo, "Add" (`FieldsStep.tsx:149-198`). Scegliendo `group` si parte da zero sotto-campi.
- **Salvataggio.** `formDataToSeed` (`seed-form-mapping.ts:36`) toglie gli id `br_new_*` di campi e sotto-campi; il server assegna quelli veri.
- **Layout predefinito.** `isCoverImageBranch` (`seed-layout.ts:102`) riconosce solo un `file`; `isSeoBranch` (`:130`) solo alias `meta*`.
- **Card.** `CARD_FORBIDDEN_TYPES` (`:140`) esclude i gruppi da ogni slot, Media compreso. In galleria `inferredCover`
  (`resolve-card-fields.ts:43`) cerca un `file`, e `resolveImageUrl` (`gallery-card-display.ts:61`) legge da un oggetto solo `url`, `src`,
  `path`. Nel Kanban l'immagine senza card configurata viene da un valore stringa (`kanban-card-display.ts:55`).
- **Documentazione.** `schema-modeling.md:123` descrive il gruppo, `localization.md:168` l'alt per lingua. Nessuna pagina aiuta a scegliere tra
  `file`, `group` e `repeater`.

================================================================================
SECTION 3 — DELIVERABLES
================================================================================

**Codice**

| File | Azione |
|---|---|
| `CORE/dashboard-layout/seed-layout.ts` | Modifica: immagine di un gruppo in layout e slot Media; scheda SEO |
| `DASH/features/seed-builder/lib/field-presets.ts` | Nuovo: definizioni e costruttore dei gruppi pronti |
| `DASH/features/seed-builder/lib/new-field-id.ts` | Nuovo: generatore unico degli id client |
| `DASH/features/seed-builder/lib/seed-templates.ts` | Modifica: un campo può essere un gruppo pronto; `article.cover` |
| `DASH/features/seed-builder/components/FieldPresetMenu.tsx` | Nuovo: menu dei gruppi pronti |
| `DASH/features/seed-builder/components/FieldsStep.tsx` | Modifica: menu e inserimento |
| `DASH/features/content-gallery/resolve-card-fields.ts`, `gallery-card-display.ts`, `gallery-view-renderer.tsx` | Modifica: copertina da gruppo |
| `DASH/features/content-kanban/utils/kanban-card-display.ts` | Modifica: copertina da gruppo |
| `DASH/features/shared/components/card-config-dialog.tsx` | Modifica: gruppi con immagine nello slot Media |
| `DASH/locales/{en,it,de,es,fr}.json` | Modifica: `seedBuilder.presets` |

**Test**

| File | Tier |
|---|---|
| `CORE/dashboard-layout/seed-layout.test.ts`, `relation-avatar.test.ts` | unit |
| `DASH/features/seed-builder/test/unit/field-presets.test.ts` (nuovo), `fields-step.test.tsx` (nuovo), `seed-templates.test.ts`, `seed-form-mapping.test.ts` | unit |
| `DASH/features/content-gallery/test/unit/` (tre file), `DASH/features/content-kanban/utils/kanban-card-display.test.ts`, `DASH/features/shared/test/unit/card-config-dialog.test.tsx` | unit |
| `apps/api/src/features/content/test/integration/content-views.integration.test.ts` | integration |
| `e2e/tests/group-templates.e2e.ts` (nuovo), `e2e/tests/bulk-transfer.e2e.ts` | e2e |

**Documentazione**

| File | Azione |
|---|---|
| `docs/build/choosing-field-structure.md` | Nuovo: la guida |
| `docs/.vitepress/config.mts`, `docs/build/index.md` | Voce di menu e scheda |
| `docs/build/schema-manifest.md`, `docs/build/schema-modeling.md`, `docs/features/localization.md`, `docs/features/editorial-views.md`, `docs/features/forms.md`, `docs/manage/content-editor.md` | Modifiche del Task 6 |
| `CHANGELOG.md` | Voci in `## Unreleased` |

================================================================================
SECTION 4 — TASK DETAILS
================================================================================

## Task 1 — Core: l'immagine di un gruppo

File: `CORE/dashboard-layout/seed-layout.ts`. Già riesportato da `CORE/index.ts:102`.

```ts
/** The single-image file that represents `branch`: itself, or the first single-image `file` sub-field of a group. */
export function coverImageField(branch: Branch): Branch | null

/** The image value of `branch` inside an entry: the value itself, or the one held by the group's cover image sub-field. */
export function coverImageValue(branch: Branch, value: unknown): unknown

/** Branches the card Media slot can show as an image: a single image file, or a group that holds one. */
export function isCardMediaBranch(branch: Branch): boolean
```

Regole:

- `coverImageField`: per un `file` vale il criterio attuale di `isCoverImageBranch` (singolo, `accept: 'image'`). Per un `group` restituisce il
  primo sotto-campo che lo soddisfa. Per ogni altro tipo, repeater compreso, `null`.
- `coverImageValue`: per un campo che non è un gruppo restituisce il valore ricevuto senza toccarlo. Per un gruppo restituisce il valore del
  sotto-campo immagine, oppure `null` se il valore non è un oggetto o il gruppo non ha immagini. Non lancia mai.
- `isCardMediaBranch`: vero dove è vero `isImageMediaBranch`, e per un gruppo con `coverImageField` non nullo che non è nascosto
  (`policies.visibility`) né ha un alias di sistema.
- `isImageMediaBranch` e `isCardEligibleBranch` non cambiano.
- `validateCardConfigAgainstSeed` (`:166`): lo slot `media` usa un predicato suo. Con `mediaImageOnly` ammette solo `isCardMediaBranch`; senza,
  ammette `isCardEligibleBranch` o `isCardMediaBranch`. Gli altri slot restano su `isCardEligibleBranch`. Il controllo dei doppioni resta uguale.
- `isCoverImageBranch` (`:102`): vero anche per un gruppo il cui **primo** sotto-campo è il suo `coverImageField`. La regola "un solo candidato"
  di `generateDefaultLayout` (`:335`) resta, e il commento della funzione va aggiornato.
- `isSeoBranch` (`:130`): vero anche per un `group` con alias `seo` o che inizia per `seo_`. Un campo `seo` di altro tipo resta nei dati, per non
  spostare campi di seed esistenti.

## Task 2 — Seed builder: gruppi pronti e modelli

**`lib/new-field-id.ts`**: esporta `newFieldId(): string`, spostando qui contatore e funzione di `FieldsStep.tsx:44-45`. Tutti gli id client di
questo sprint passano da qui, così due inserimenti nello stesso millisecondo non si scontrano. `buildTemplate` smette di usare `stamp`.

**`lib/field-presets.ts`**

```ts
export type FieldPresetId = "image" | "seo" | "cta"
export const FIELD_PRESET_IDS: readonly FieldPresetId[] = ["image", "seo", "cta"]
export const FIELD_PRESET_ALIASES: Record<FieldPresetId, string> = { image: "main_image", seo: "seo", cta: "cta" }

/** Translates a key relative to `seedBuilder.presets`, e.g. `image.altLabel`. */
export type PresetLabel = (key: string) => string

/** Builds one `group` branch with fresh client-only ids; the caller owns its alias and label. */
export function buildFieldPreset(id: FieldPresetId, identity: { alias: string; label: string }, label: PresetLabel): Branch
```

| Gruppo | Sotto-campi, in ordine |
|---|---|
| `image` | `image` (`file`, `accept: "image"`, obbligatorio), `alt` (`text`, obbligatorio, con `hint`), `caption` (`text`), `credits` (`text`) |
| `seo` | `title` (`text`), `description` (`text`), `image` (`file`, `accept: "image"`) |
| `cta` | `label` (`text`, obbligatorio), `url` (`text`, obbligatorio) |

"Obbligatorio" imposta `requiredOnCreate` e `requiredOnUpdate`, come `buildTemplate` (`:149`). Il gruppo non è mai obbligatorio, non ha `policies`
e nessun sotto-campo ha `localized`. Ogni chiamata restituisce oggetti nuovi.

**`lib/seed-templates.ts`**

- `TemplateField` riceve `preset?: FieldPresetId`, ammesso solo con `type: "group"`; il campo viene costruito da `buildFieldPreset`.
- Firma: `buildTemplate(id: SeedTemplateId, label: (templateId: SeedTemplateId, alias: string) => string, presetLabel: PresetLabel): BuiltTemplate`.
- `article.cover` diventa `{ alias: "cover", type: "group", preset: "image" }`, facoltativo, nella stessa posizione.
- `person`, `event` e `contact` non cambiano.

**`components/FieldPresetMenu.tsx`**

```ts
export interface FieldPresetMenuProps {
  onSelect: (id: FieldPresetId) => void
}
```

- `DropdownMenu` da `@/components/ui/dropdown-menu`. Trigger: `<Button type="button" variant="outline">` con testo `seedBuilder.presets.title` e
  `ChevronDown` (`size-4`). Il pulsante primario della vista resta quello del piede del dialogo.
- `DropdownMenuContent` con `align="end"` e `className="w-72"`, come `new-entry-button.tsx:122`. Tre voci: icona, nome (`text-sm font-medium`) e
  descrizione (`text-xs text-muted-foreground`). Icone già in uso in `field-types.ts`: `Image`, `Globe`, `Link`, da `@/components/icons`.
- Il nome accessibile della voce contiene nome e descrizione.

**`components/FieldsStep.tsx`**

- Il menu sta nella riga di aggiunta rapida, dopo "Add" (`:194`), in creazione e in modifica.
- Alla scelta: se nel campo nome c'è testo, quello diventa l'etichetta e l'alias viene da `deriveAlias(testo, taken)`. Altrimenti etichetta
  `<id>.label` tradotta e alias `deriveAlias(FIELD_PRESET_ALIASES[id], taken)`. I doppioni prendono `_2`, `_3`.
- Il gruppo va in coda, diventa il campo selezionato e il nome si svuota: stesso comportamento di `addField` (`:75`).
- I pulsanti "Start from" passano anche `presetLabel`, che antepone `seedBuilder.presets.` alla chiave.

**Lingue.** Nuovo oggetto `seedBuilder.presets` accanto a `seedBuilder.templates` in tutti e cinque i file, tradotto davvero:

- `title`: "Ready-made groups" / "Gruppi pronti";
- per ogni gruppo `name`, `description`, `label` e `<alias>Label` (al massimo 5 livelli, `locales.test.ts`); per `image` anche `altHint`, che dice di descrivere l'immagine a
  chi non la vede.
- Inglese: `image` "Image with alt text", etichetta "Main image"; `seo` "SEO", etichetta "SEO"; `cta` "Button", etichetta "Button".
- `templates.article.cover` resta com'è.

## Task 3 — Dashboard: la copertina-gruppo in galleria e Kanban

- `resolve-card-fields.ts`: `inferredCover` (`:43`) accetta, con le stesse parole nell'alias, un `file` qualunque (come oggi) o un gruppo con
  `coverImageField`. `defaultCardConfig` (`:94`) usa `isCardMediaBranch` per lo slot Media.
- `gallery-card-display.ts:144`: l'URL si ricava da `coverImageValue(coverBranch, valore)` passato a `resolveImageUrl`. `resolveImageUrl` non cambia.
- `gallery-view-renderer.tsx:36`: `mediaBranchFilter={isCardMediaBranch}`.
- `card-config-dialog.tsx:35`: i candidati Media partono da `seed.branches`, non da `eligible`. Con `mediaBranchFilter` vale solo il filtro; senza,
  valgono `isCardEligibleBranch` o `isCardMediaBranch`. Gli altri slot restano su `eligible`.
- `kanban-card-display.ts`:
  - slot Media su un gruppo (`:74`): il risultato contiene il sotto-campo immagine come `branch` e il suo valore, così `FieldDisplay` disegna la
    miniatura e non il riepilogo del gruppo. Se il gruppo è vuoto lo slot è `undefined`, senza riquadro vuoto;
  - senza card (`:55`): se nessun valore stringa sembra un URL, si usa il primo gruppo del seed con `isCardMediaBranch` e un'immagine compilata.
- Il testo `alt` delle miniature resta il titolo dell'entry (`gallery-card.tsx:51`): la card è un pulsante che apre quell'entry.

## Task 4 — Test unit e integration

Convenzioni: `_config/testing_conventions.md`. Virgolette doppie in `apps/dashboard` (il file che modifichi mantiene le sue), singole in `packages` e
`apps/api`. Header SPDX nei file nuovi. Dove la forma esiste, la fixture deriva dal `posts` di `CANONICAL_SEEDS`: `cover` (`br_12`), `gallery`
(`br_13`), `image` (`br_06`).

**`CORE/dashboard-layout/seed-layout.test.ts`** — unit; fixture `posts` canonico o sue varianti con `defineSeed`

`coverImageField`:
- returns the branch itself for a single image file
- returns the image sub-field of a group, wherever it is declared
- returns null for a group without an image, an asset list and a repeater with an image sub-field

`coverImageValue`:
- returns a file value unchanged
- returns the image held by a group value
- returns null when the group value is null or not an object

`validateCardConfigAgainstSeed`:
- keeps a group with an image as media with mediaImageOnly
- keeps a group with an image as media without mediaImageOnly
- drops a group without an image from media, returning null
- drops a hidden group with an image from media, returning null
- drops a group with an image from header, subtitle and metadata, leaving them empty

`generateDefaultLayout`:
- places the only group that starts with an image alone in the first Data section
- keeps a group whose image is not its first sub-field in seed order
- lifts no cover when an image file and an image group both exist
- places a group aliased seo in the SEO tab
- keeps a text field aliased seo in the Data tab

**`CORE/dashboard-layout/relation-avatar.test.ts`** — unit
- returns null when the avatar source is a group with an image

**`DASH/features/seed-builder/test/unit/field-presets.test.ts`** — unit, `// @vitest-environment node`

`describe.each(FIELD_PRESET_IDS)`:
- builds a group that passes the core seed validation with no issue (seed con un campo `text` come nome; id sostituiti come in `asSeed`)
- gives the group and every sub-field a different client-only id, also across two builds
- has a translated name, description, label and sub-field labels in all five languages

Casi singoli:
- requires the image and its alt text, and leaves caption and credits optional
- requires no sub-field of the SEO group
- requires the label and the URL of the button
- leaves every sub-field non-localized and every group optional

**`DASH/features/seed-builder/test/unit/seed-templates.test.ts`** — unit
- modifiche della tabella in apertura; la verifica delle lingue diventa "has a translated name and field labels in all five languages"
- builds the article cover as an optional group equal to the image preset, apart from ids
- keeps the photo of a person a plain image file

**`DASH/features/seed-builder/test/unit/seed-form-mapping.test.ts`** — unit
- strips the client-only ids of a ready-made group and of its sub-fields

**`DASH/features/seed-builder/test/unit/fields-step.test.tsx`** — unit; mock di `@/features/settings` (`useSettingsDialog`); `userEvent` sui menu
come in `dropdown-selection-close.test.tsx`; un contenitore di prova tiene `branches` nello stato
- adds the image group with its default label and the main_image alias, and selects it
- uses the typed name as label and alias of the group, and clears the name
- adds a second image group as main_image_2
- offers the ready-made groups when editing a content type that has fields
- applies the article template with cover as a group of four sub-fields

**`DASH/features/content-gallery/test/unit/resolve-card-fields.test.ts`** — unit
- infers a cover group with an image as the cover branch
- does not infer a group aliased cover that has no image, returning null
- offers the cover group as the Media slot of the default card

**`gallery-card-display.test.ts`** — unit
- reads the image URL inside a cover group
- returns a null image URL when the cover group is null

**`gallery-view-renderer.test.tsx`** — unit; `posts` senza il campo `image`
- shows the image of the cover group on the card

**`DASH/features/content-kanban/utils/kanban-card-display.test.ts`** — unit
- resolves the media slot of a group to its image sub-field and value
- leaves the media slot undefined when the group is null
- falls back to the image of a cover group when no card is configured
- prefers a top-level image URL over a group when no card is configured

**`DASH/features/shared/test/unit/card-config-dialog.test.tsx`** — unit; `posts` canonico
- offers a group with an image in the Media picker
- does not offer a group with an image in the header picker or in the metadata toggles

**`apps/api/src/features/content/test/integration/content-views.integration.test.ts`** — integration; harness e chiamate già nel file
- saves a gallery card whose media is the cover group, and stores its branch id (verifica la risposta e la riga di `seed_views`)
- drops the cover group from the header of a gallery card, and stores the header as null

## Task 5 — e2e

**`e2e/tests/bulk-transfer.e2e.ts`**: `POSTS_CSV_DISABLED_TEXT` (`:34`) elenca anche `cover, gallery` dopo `priority`, nell'ordine di
`nonFlatBranches`.

**`e2e/tests/group-templates.e2e.ts`** — e2e; stato di `global.setup.ts`; `afterEach` con `storageState` come in `content-id-contract.e2e.ts:26`

Un solo caso, diviso in `test.step`, con timeout esteso:
- image, SEO and button groups built in the seed builder reach the Public API as named objects

Percorso:
1. `/admin/schema?seed=new` (`SEED_INTENT_PARAM`, `SeedBuilderPage.tsx:28`). Nome unico, lettura pubblica attiva (`#sf-allow_public_read`), bozze
   spente. Si aggiunge il campo "Title", poi i tre gruppi dal menu, e si crea il tipo.
2. Nuova entry dalla lista del tipo. Si compilano titolo e tre gruppi, ma non l'alt: il salvataggio è rifiutato con l'errore sotto "Alt text".
   Si compila l'alt e si salva.
3. `GET /api/v1/public/<slug>` con `X-API-Key: beech_pk_dev` (come `rate-limit.e2e.ts:74`): `main_image`, `seo` e `cta` sono oggetti, non array, con i
   valori scritti.

Vincoli:
- Le immagini sono URL `https` esterni serviti da `page.route`: l'editor verifica che l'immagine si carichi (`media.tsx`, `canRenderImageUrl`).
  Nessun file va in MinIO.
- Le etichette dei sotto-campi non sono collegate agli input (`sub-field-list.tsx`): si individua la riga dal testo e poi l'input al suo interno.
- L'attesa è sempre su uno stato visibile o su una risposta, mai su un tempo fisso.

## Task 6 — Guida e documentazione

**`docs/build/choosing-field-structure.md`** ("Choosing a Field Structure"), in inglese, tono e frontmatter delle altre pagine di `docs/build/`:

1. **Tabella di scelta.** Un file senza significato proprio, come una foto profilo → `file`. Una cosa con più parti → `group`. Un elenco → `repeater`.
   Un elenco che punta ad altre entry → `relation`. Per ciascuno: esempio, forma nell'API, limite principale.
2. **I tre gruppi pronti.** Dove si trovano nel seed builder, cosa contengono, quando usarli, JSON di risposta. La copertina di "Article" è lo stesso
   gruppo.
3. **Immagine con alt.** Alt richiesto solo quando c'è l'immagine; lettura di `cover.image` e `cover.alt` in un componente frontend; immagini
   decorative: `file` semplice, oppure alt non obbligatorio e `alt=""` nel sito.
4. **Alt multilingua**, passo per passo: lingue del progetto nelle impostazioni, **Localized** su Alt, selettore di lingua nell'editor, `?lang=en`.
   Un alt già scritto diventa quello della lingua predefinita. Link a `/features/localization#localized-sub-fields`.
5. **Galleria** con `repeater` di `image` e `alt`: le righe hanno un `_id`; per immagini diverse per lingua, un campo `file` per ogni lingua nella riga.
6. **Limiti:** niente filtro, ordinamento o ricerca per sotto-campo; classificazione sull'intero gruppo; CSV non disponibile, NDJSON sì; niente
   annidamento; un gruppo non può essere l'avatar di una relazione; `@beechcms/forms-react` non disegna i gruppi (`excludeFields`).
7. **Seed esistenti:** nulla cambia. Un `repeater` con `maxItems: 1` resta un array e non viene convertito. Per passare a un gruppo se ne aggiunge uno
   nuovo e si copiano i valori.
8. **In codice:** `defineField.group` con link a `schema-manifest`.

Ogni affermazione va confrontata col codice prima di scriverla.

**Altre pagine**

- `docs/.vitepress/config.mts`: voce in "Content Modeling", subito dopo "Schema Modeling". `docs/build/index.md`: scheda uguale alle altre.
- `docs/build/schema-manifest.md`: riga `defineField.group()` nella tabella (`fields` obbligatorio); la frase "`relation` and `repeater` narrow" include
  `group`; in "Field groups are macros" una frase distingue `defineGroup()`, che copia campi piatti, dal tipo `group`, che salva un oggetto.
- `docs/build/schema-modeling.md`: link alla guida da "Group values".
- `docs/features/localization.md`: link alla ricetta da "Localized Sub-fields".
- `docs/features/editorial-views.md`: la voce "Intelligent Thumbnail Resolution" dice il vero: un campo immagine o un gruppo con immagine il cui alias
  contiene cover, image, foto o photo, oppure lo slot Media. Il ripiego sul rich text non esiste e si toglie.
- `docs/features/forms.md`: nota sui gruppi non supportati e su `excludeFields`.
- `docs/manage/content-editor.md`: in "Fill Fields" una voce per gruppi, liste e campi tradotti; la voce "Images & Alt Text" della lista finale
  parla anche dell'alt.
- `CHANGELOG.md`, **Added**: gruppi pronti, copertina di Article come gruppo, guida; copertina-gruppo in galleria, Kanban e layout predefinito.

================================================================================
SECTION 5 — VALIDATION
================================================================================

Dalla radice, in quest'ordine:

1. `pnpm --filter @beechcms/core build`, poi `pnpm type-check` (è il controllo reale della dashboard; `tsc --noEmit` lì non controlla file).
2. `pnpm lint`.
3. `node scripts/check-design-tokens.mjs --format agent <file>` su ogni `.tsx` toccato.
4. Test: `pnpm --filter @beechcms/core test`, `pnpm --filter @beechcms/dashboard test`, `pnpm --filter @beechcms/api test`.
5. `pnpm docs:check`.
6. Copertura del diff: `node scripts/test-coverage-diff.mjs --base origin/devs`. Ignora i file non tracciati: per includerli si usa un
   `GIT_INDEX_FILE` temporaneo, senza toccare l'indice vero. Non usare `pnpm beech test --diff`: non inoltra `--base`.
7. e2e, dopo la build della dashboard (`pnpm exec turbo run build --filter=@beechcms/dashboard`):
   - `pnpm --filter @beechcms/e2e type-check`
   - `pnpm --filter @beechcms/e2e exec playwright test group-templates`
   - `pnpm --filter @beechcms/e2e exec playwright test bulk-transfer -g "CSV export is disabled|format choice mirrors"`

   La suite usa porte e database propri, ma il setup avvia il container MinIO se è spento. Non lanciare gli altri casi di `bulk-transfer`: scrivono nel
   bucket condiviso. Non cancellare volumi. Se Docker non è disponibile, riporta l'e2e come **non eseguito** nel log: non dichiararlo superato.

Attenzione: `pnpm-lock.yaml` è già modificato (riga `deprecated` di `tw-animate-css`) e i comandi pnpm la riscrivono. Non fa parte dello sprint.

================================================================================
SECTION 6 — ACCEPTANCE CRITERIA
================================================================================

- [ ] In creazione e in modifica il menu dei gruppi pronti inserisce `image`, `seo` e `cta` con i loro sotto-campi, e il tipo si salva.
- [ ] "Article" ha `cover` come gruppo facoltativo con immagine e alt obbligatori; `person`, `event` e `contact` sono invariati.
- [ ] I gruppi pronti e `article.cover` nascono da una sola definizione.
- [ ] La copertina-gruppo appare in galleria, nel Kanban (con e senza card configurata) e in testa al layout predefinito.
- [ ] Il server salva un gruppo con immagine nello slot Media e lo rifiuta negli altri slot.
- [ ] Un gruppo `seo` sta nella scheda SEO del layout predefinito.
- [ ] `isImageMediaBranch`, avatar delle relazioni e Fatal 1b non cambiano.
- [ ] Le chiavi nuove esistono, tradotte, in tutte e cinque le lingue.
- [ ] Il caso e2e porta i tre gruppi dal seed builder alla Public API come oggetti, e un alt mancante è rifiutato (oppure il log dice che non è stato eseguito).
- [ ] `POSTS_CSV_DISABLED_TEXT` corrisponde al testo mostrato per `posts`.
- [ ] La guida è raggiungibile da menu e indice, copre gli otto punti del Task 6 e `pnpm docs:check` passa.
- [ ] `defineField.group()` è documentato in `schema-manifest.md`.
- [ ] Nessun test esistente cambiato fuori dalla tabella iniziale; nessuna migrazione; nessun codice cambiato in `apps/api`.
- [ ] Type-check, lint, lint di design e test passano.

================================================================================
SECTION 7 — OUT OF SCOPE
================================================================================

**Lacuna dichiarata**

- "Usato da" e cancellazione protetta per i file nei gruppi: dipendono dai rami `feature/media-*` non uniti (ROADMAP, "Da fare all'unione dei rami media").

**Limiti accettati e scritti nella guida**

- `@beechcms/forms-react` non disegna `group` né `repeater`: il brief non cita i form.
- L'avatar di una relazione non può venire da un gruppo.
- `cta.url` è testo semplice: non esiste un tipo URL e nessun campo di primo livello ne controlla il formato.

**Non in questo sprint**

- Gruppi pronti definiti dall'utente o salvabili. Indicatore "immagine decorativa".
- Conversione di campi `file` o `repeater` esistenti in `group`; modifica dei seed demo o dei tutorial che usano `cover_image`.
- Alt del gruppo usato come testo alternativo delle miniature in dashboard.
- Rilievi non bloccanti rimasti dalla review di `GroupFieldDashboard`.
- Tutto ciò che il brief esclude in §5 (ROADMAP, "Rimandato fuori dalla serie").
