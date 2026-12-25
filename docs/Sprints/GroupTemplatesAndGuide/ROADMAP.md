# ROADMAP — Campo `group`, `file` nei sotto-campi, sotto-campi localizzati, modelli e guida

Brief sorgente: `stages/00_ideation/output/feature_brief.md` (un oggetto singolo con chiavi con nome, distinto dal
`repeater`; `file` ammesso nei sotto-campi di `group` e `repeater`; `text`/`richtext`/`json` localizzabili anche come
sotto-campi; modelli `image` / `seo` / `cta`, `article.cover` come gruppo, guida alla modellazione).
Pianificato: 2026-12-14. Stato del grafo al momento della pianificazione: `graphify-out/` rigenerato 2026-12-14
(`graphify update . --force`, 35 412 nodi).

La feature attraversa confini che vanno validati separatamente e mergiati in ordine:

1. **contratto del dato** (`@beechcms/core`: tipo, validazione seed e valori, serializzazione, policy, impronta,
   generatore tipi, CSV; API: retype, filtri, rilevamento media) — ogni consumatore legge `BranchType`;
2. **UX del gruppo** (dashboard: seed builder, editor, tabella) — consuma il contratto 1;
3. **identità delle righe del repeater** (core, più una riga nuova con identificativo in dashboard) — cambia il contratto 1;
4. **localizzazione dei sotto-campi lato server** (validazione, scrittura con merge, lettura piatta, `?lang=all`,
   automazioni) — cambia la semantica di scrittura di 1 e usa l'identità di 3;
5. **localizzazione dei sotto-campi in dashboard** — consuma il contratto 4;
6. **contenuti di prodotto** (modelli di seed con gruppi, guida) — usano 1–5 come esistono.

**Revisione del 2026-12-25.** Per le traduzioni nei repeater Flavio ha chiesto una soluzione reale, non un ripiego,
subito se riguarda gli sprint aperti. Li riguarda: aggiungere l'identità di riga dopo cambierebbe il contratto di scrittura del 4,
l'editor del 5 e la guida del 6, con traduzioni già salvate da migrare. È quindi uno sprint a sé, prima della localizzazione.

Solo lo sprint marcato **NEXT** ha un piano dettagliato. Gli altri restano voci di roadmap finché non tocca a loro:
i loro Task Details verranno scritti sul codice che esisterà allora.

Invariante di rollout: gli sprint atterrano su `devs` in ordine; nessuna release finché lo Sprint 6 non è PASS. Tra
Sprint 1 e Sprint 2 il seed builder non offre `group` né `file` come sotto-campo (si dichiarano da codice, CLI, MCP o
API) e la dashboard modifica un `group` esistente con l'editor JSON (ponte di compilazione dello Sprint 1).

---

## 1. `GroupFieldContract` — **DONE** (PASS 2026-12-16, commit `13f7cfa9`; archivio: `docs/Sprints/GroupFieldContract/`)

- **Goal:** il tipo `group` esiste end-to-end lato server (oggetto con chiavi con nome, mai array; assente = `null`) e
  `file` è un sotto-campo legale di `group` e `repeater`, con obbligatorietà dei sotto-campi imposta per ogni client.
- **Deliverables summary:** `BranchType` + `'group'`; modulo core `engine/validation/composite-branch.ts`
  (`COMPOSITE_BRANCH_TYPES`, `SUBFIELD_DISALLOWED_TYPES`, `isCompositeBranch`, `isGroupValueEmpty`); Fatal 10
  generalizzato + Fatal 10b (gruppo senza sotto-campi); `groupSchema` e item schema condiviso col repeater;
  `serializeForDb`/`deserializeFromDb`; DDL `TEXT`; default policy come il repeater; generatore tipi; CSV non piatto;
  mappatura filtro (solo vuoto/non vuoto); costante condivisa `MEDIA_BEARING_BRANCH_TYPES` in `media-utils.ts` (purge per
  entry e purge del seed; il rilevamento "usato da" non è su `devs`, vive nei rami `feature/media-*`); retype bloccato;
  `defineField.group`; seed canonici `posts.cover` (gruppo) e `posts.gallery` (repeater con `file`); docs di
  riferimento + CHANGELOG; ponte di compilazione dashboard (icona, `JsonEdit`/`JsonDisplay` per `group`).
- **Depends on:** nessuno. Precondizione: working tree pulito (oggi `stages/00_ideation/output/feature_brief.md`
  modificato e non committato).

## 2. `GroupFieldDashboard` — **DONE** (chiuso da Flavio il 2026-12-24 senza un PASS della review, commit `89989a12`; archivio: `docs/Sprints/GroupFieldDashboard/`)

- **Goal:** chi progetta un seed crea un `group` (e un `file` dentro `group`/`repeater`) dal seed builder; il redattore
  lo compila in un blocco etichettato; la tabella mostra un riepilogo leggibile.
- **Nota di pianificazione:** il piano corregge anche un difetto trovato in mappatura: `formDataToSeed` non toglie gli
  id `br_new_*` dei sotto-campi, quindi oggi un sotto-campo aggiunto dal seed builder fa fallire il salvataggio (Fatal 10).
- **Deliverables summary:** seed builder: `group` in `FIELD_TYPES` / `BRANCH_TYPES`, editor dei sotto-campi riusato
  da `RepeaterOptionsForm` senza min/max, `file` nei tipi foglia ammessi, flag policy disabilitate come il repeater,
  `SeedDangerZone` blocca il retype; editor: renderer `group` dedicato (sostituisce il ponte `JsonEdit`), `MediaEdit`
  dentro `group` e dentro le righe del repeater (oggi `repeater-generic-item.tsx` filtra `file`), insiemi di tipi
  presi da `@beechcms/core` invece delle copie locali; tabella: miniatura/nome file + primo testo del gruppo;
  `field-ghost` per `group`; errori di validazione al percorso `alias.sotto_alias`; authoring degli entry template.
- **Depends on:** Sprint 1 committato.

## 3. `RepeaterRowIdentity` — **DONE** (PASS 2026-12-25; archivio: `docs/Sprints/RepeaterRowIdentity/`)

- **Goal:** ogni riga di un `repeater` ha un identificativo stabile (`_id`) che la segue quando viene spostata o modificata.
- **Deliverables summary:** `_id` accettato, validato e generato in scrittura; identificativo derivato dalla posizione per le
  righe già salvate, senza migrazione; `_id` in ogni lettura, export e tipo generato; la dashboard lo assegna alle righe nuove.
- **Depends on:** Sprint 1 e 2. Branch allineato a `devs` il 2026-12-25 (commit `a6c16945`).

## 4. `SubfieldLocalizationServer` — **DONE** (2026-12-25; la review chiedeva solo correzioni di forma nei test, fatte senza una nuova review; archivio: `docs/Sprints/SubfieldLocalizationServer/`)

- **Goal:** un sotto-campo `text`/`richtext`/`json` di `group` o `repeater` può essere `localized`; scritture,
  obbligatorietà, lettura con `?lang` / `Accept-Language` e ripiego si comportano come al primo livello.
- **Deliverables summary:** Fatal 17 rivisto (sotto-campo localizzabile solo sui tipi testuali; contenitore con
  sotto-campi localizzati obbligatoriamente `plain`, rifiuto esplicito); schema dei valori localizzati nei sotto-campi;
  semantica di scrittura (gruppo: merge per sotto-campo e per lingua col valore salvato; repeater: merge
  riga per riga tramite `_id`, rifiuto di una scrittura senza `_id` che perderebbe traduzioni); obbligatorietà sulla lingua predefinita,
  controllata sul valore unito, senza ripetere la regressione #439/#441 (una mancanza già salvata non blocca); risoluzione piatta in lettura (dashboard, API pubblica, SDK) e `?lang=all`; generatore tipi e impronta;
  CSV; `edit_field` rifiuta un contenitore con sotto-campi localizzati; ricerca full-text documentata come limite
  (oggi i sotto-campi non sono indicizzati: `search` di default `false` sui compositi).
- **Depends on:** Sprint 1 e 3 (completati). Ordinato dopo lo Sprint 2 per evitare conflitti nei renderer dei sotto-campi.

## 5. `SubfieldLocalizationDashboard` — **DONE** (2026-12-25; la review chiedeva solo di correggere due fixture di test, fatto senza una nuova review; archivio: `docs/Sprints/SubfieldLocalizationDashboard/`)

- **Goal:** il seed builder attiva `localized` sui sotto-campi; il selettore di lingua dell'Entry Editor vale anche
  dentro `group` e `repeater`, con le stesse indicazioni "non ancora tradotto".
- **Deliverables summary:** interruttore `localized` per i sotto-campi di un contenitore `plain` (oggi `repeater-localization.ts` lo toglie);
  editor dei sotto-campi localizzati con la lingua dell'header; patch con le sole lingue cambiate rispetto ai valori aperti (ogni riga con il
  suo `_id`, sotto-campi non localizzati sempre rimandati, `null` per svuotare un gruppo); errori, completamento e template estesi ai
  sotto-campi; tabella e riepiloghi nella lingua **predefinita**, come al primo livello, con la larghezza del riepilogo del gruppo corretta;
  cancelli che oggi guardano solo il primo livello (`use-locale-config.ts:28`, `use-content-list.ts:77`, `bulk-edit-dialog.tsx:62`, hook
  dell'Entry Editor `:305`); guida alla localizzazione e CHANGELOG.
- **Confini:** solo dashboard e documentazione. Core, API e D1 non cambiano.
- **Depends on:** Sprint 2 e Sprint 4 (completati).

## 6. `GroupTemplatesAndGuide` — **DONE** (2026-12-25; la review chiedeva solo di rinominare tre `describe`, fatto senza una nuova review; archivio: `docs/Sprints/GroupTemplatesAndGuide/`)

- **Goal:** chi parte da zero trova i gruppi pronti `image`, `seo`, `cta` e un `article` con copertina-gruppo, e una guida
  che spiega quando usare `file`, `group` o `repeater` e come ottenere un alt multilingua.
- **Deliverables summary:** gruppi pronti inseribili dal seed builder in qualunque tipo di contenuto, nuovo o esistente (sono blocchi,
  non tipi di contenuto); `seed-templates.ts` capace di descrivere un gruppo; `article.cover` → `group` (alt obbligatorio quando la copertina
  c'è); `person.photo`, `event.contact_*`, indirizzo di `person` invariati; guida `docs/build/choosing-field-structure.md` con i limiti
  ereditati; `defineField.group` in `schema-manifest.md`; verifica e2e dei tre gruppi dal seed builder alla Public API.
- **Aggiunto in pianificazione (2026-12-25):** galleria, slot Media della card, Kanban e layout predefinito leggevano solo un `file` di primo
  livello: con `article.cover` come gruppo la copertina sarebbe sparita. Regola condivisa in `@beechcms/core` (`seed-layout.ts`); un gruppo
  `seo` va nella scheda SEO. Si corregge anche `e2e/tests/bulk-transfer.e2e.ts`, rimasto indietro dallo Sprint 1.
- **Confini:** core, dashboard, e2e e documentazione. Nessuna migrazione e nessuna modifica al codice dell'API.
- **Depends on:** Sprint 5 (completato).

---

## Da fare all'unione dei rami media (regola 9 e storia 10 del brief)

"Usato da" e cancellazione protetta non sono su `devs`: vivono in `feature/media-usage-detection` e nei rami successivi, fino a
`feature/media-picker-dashboard`. Lì `MEDIA_BEARING_BRANCH_TYPES` (`apps/api/src/shared/utils/media-utils.ts`) non contiene `group`. Chi li
unisce a questa serie deve tenere `group` nella costante e aggiungere un test: un file citato solo da un sotto-campo di un gruppo risulta usato e
non si può cancellare. Fino ad allora il requisito resta aperto.

## Limiti accettati della serie

- `@beechcms/forms-react` non disegna `group` né `repeater` (si escludono con `excludeFields`).
- L'avatar di una relazione può venire solo da un `file` di primo livello.

---

## Rimandato fuori dalla serie (brief §5)

- Metadati sull'asset della libreria (alt, EXIF, hotspot), alt generati da AI, editing immagini.
- Importazione da URL esterno; cambi al modo di servire le immagini.
- RBAC sulle immagini; automazioni sui media (sposta/rinomina da template).
- Conversione `repeater` `maxItems: 1` → `group`; CSV appiattito; annidamento di `group`/`repeater`/`relation`.
- Filtro, ordinamento e classificazione per sotto-campo; pulizia delle chiavi di lingua orfane.
