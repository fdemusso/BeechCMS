> **Chiusura (2026-12-24).** Flavio ha chiuso lo sprint senza un altro giro di review. La correzione del finding 1 è stata applicata dopo questo report e non è stata rivista da un reviewer: il verdetto qui sotto resta REWORK_CODE, nessun PASS è stato dato.

# Verdict
REWORK_CODE

(Revisione del 2026-12-24. I tre finding bloccanti precedenti sono risolti e a runtime non è emerso alcun difetto bloccante nel comportamento. Il verdetto dipende solo dal finding 1, una regola MUST sui test: la correzione sta in poche righe di test.)

# Findings

Stato dei finding bloccanti precedenti:
- **`json` nei sotto-campi: risolto.** `use-entry-editor-dialog.tsx` (`parseJsonSubFields`) converte il testo per `group` e per ogni riga di repeater. Nel browser un testo non valido dà 400 con l'errore sotto il sotto-campo `Meta`; `[1,2]` dà 200.
- **Upload con righe tolte o spostate: risolto.** `repeater.tsx` applica il risultato per chiave di riga. Verificato nel browser con storage reale (MinIO isolato) e trascinamento vero: spostamento con un upload in corso, spostamento con due upload in corso, rimozione di una riga precedente, rimozione della riga in caricamento. Ogni file finisce nella sua riga o viene scartato.
- **Due azioni in un `it()`: risolto.** `template-values.test.ts` è diviso; `field-alias.test.ts` usa `it.each`.

**Bloccanti**

1. **Reset dei mock assente in un test nuovo** (`_config/testing_conventions.md` 3.9, MUST). `apps/dashboard/src/components/fields/repeater.test.tsx:17` introduce `vi.mock("@/lib/upload")` senza `beforeEach(() => vi.clearAllMocks())`; né `vitest.config.ts` né `src/test/setup.ts` azzerano i mock. Atteso: il reset esplicito. La stessa regola chiede `vi.mock` sopra gli import che lo consumano: in quel file e in `group.test.tsx:15` sta sotto (vitest lo solleva comunque, e il repo usa entrambi gli stili). Nessun effetto sul comportamento.

**Non bloccanti**

2. **Lo spostamento durante l'upload non ha un test.** `execution_log.md` dice che il trascinamento non si guida in jsdom. Si può: un test usa e getta che intercetta `onDragEnd` di `DndContext` passa (poi cancellato). Il comportamento è corretto, verificato anche nel browser. La review precedente chiedeva questo test.
3. **Gli errori di riga restano all'indice.** `repeater.tsx` passa `errorsUnder(errors, `[${idx}]`)`: dopo uno spostamento o una rimozione, e prima del salvataggio successivo, il messaggio compare sotto un'altra riga. Letto nel codice, non riprodotto.
4. **Id DOM duplicati** per i sotto-campi di testo e `json` (`id={branch.alias}` in `TextEdit`/`JsonEdit`); la `Label` di `SubFieldList` non è collegata al controllo.
5. **In tabella il testo di un gruppo è tagliato a 20 caratteri** (`lib/dynamic-columns-lengths.ts` misura il gruppo come `[object Object]`). Visto nel browser. File fuori dai deliverable.
6. **Sotto-campo `json` vuoto:** l'editor mostra subito il segnale rosso di sintassi.
7. **`disabled` ignorato da `TextEdit` e `MediaEdit`** (preesistente).
8. **Forma di un test** (`repeater.test.tsx`, "writes the uploaded file to its own row…"): il click di rimozione sta nella zona dell'ACT invece che nell'ARRANGE.
9. **Modifiche estranee nel working tree:** `_config/{bug_fixer,caveman_coder,ponytail_arch,woodpecker_hunter}.md`, `stages/*/CONTEXT.md`, `stages/00_ideation/output/feature_brief.md`. Da tenere fuori dal commit dello sprint.

# Verification Evidence

**SECTION 5** (eseguita da questa review)

| Comando | Esito |
|---|---|
| `pnpm --filter @beechcms/core build` | exit 0 |
| `pnpm --filter @beechcms/testing build` | exit 0 |
| `npx tsc --noEmit` (dashboard) | exit 0 |
| `node scripts/check-design-tokens.mjs --format agent <fields, entry-editor, seed-builder>` | exit 0 |
| `pnpm --filter @beechcms/dashboard test` | 304 file, 2680 test verdi |
| `pnpm beech test --diff` | PASS; copertura sopra soglia sui 28 file; 2 file di `apps/api` NON MISURATI (tier workerd) |
| `pnpm lint` | 20/20, tutti dalla cache Turbo |
| `pnpm docs:check` | PASSED |

**Runtime:** istanza isolata (D1 usa e getta, `wrangler dev` :8797, Vite :5197, container MinIO effimero :9100), Chromium headless. Database e storage di sviluppo non toccati; server e container avviati dalla review fermati.

Osservato:
- creazione con gruppi e repeater lasciati vuoti: 201;
- upload reale in un `group` con testo scritto durante il caricamento: entrambi salvati;
- upload reali nelle righe di repeater (casi del finding sull'upload, sopra), richtext nelle righe conservato dopo gli spostamenti;
- errore `cta.url` sotto Url; errore `cover.meta` sotto Meta; bozza con `json` non valido via API: 400;
- entry template: nessun asterisco in modalità template, gruppo vuoto non salvato, precompilazione corretta;
- layout builder: i gruppi sono disegnati come blocchi dei loro sotto-campi (sola visualizzazione);
- seed builder: un gruppo senza sotto-campi o con alias vuoto mostra l'issue e disabilita Salva; gruppo nuovo e sotto-campo nuovo in un repeater esistente salvati (200); in Zona pericolosa "Cambia tipo" è disabilitato per il `group` con la ragione;
- tabella: miniatura/icona più primo testo, `-` se vuoto.

Non provati: trascinamento di un file sul campo (usato il selettore), URL incollato con riga rimossa durante la verifica, upload multiplo in un sotto-campo, progetto multilingua, R2 di produzione, salvataggio di un layout modificato, bozza salvata dall'interfaccia, `json` in una riga di repeater nel browser (coperto dal test unitario).

**Invarianti:** nessuna modifica non committata in `packages/` o `apps/api`; nessun import tra feature nei file toccati; nessun nome di campo cablato; nulla della SECTION 7 toccato.

**Conformità al piano:** firme, tipi, file e registrazioni corrispondono. La conversione `json` in `use-entry-editor-dialog.tsx` è un file fuori dall'elenco della SECTION 3, necessario per correggere il finding precedente: accettata.

**Acceptance criteria (SECTION 6):** non soddisfatto solo "i test nuovi rispettano `testing_conventions.md`" (finding 1); gli altri soddisfatti.

# Sprint Documentation

Sprint `GroupFieldDashboard` (2 di 5 della serie `group`). La dashboard usa il contratto del `group` dello Sprint 1 senza toccare `packages/*` né `apps/api`. Il seed builder crea campi `group` e sotto-campi `file`; l'Entry Editor mostra il gruppo come un blocco di sotto-campi con obbligatorietà ed errori al loro posto; la tabella lo riassume con miniatura e primo testo.
Decisioni: errori passati con la prop opzionale `errors`; `SubFieldList` condiviso tra gruppo e righe del repeater; tipi vietati letti solo dal core; chiavi di riga stabili nel repeater, così un upload tardivo segue la sua riga; il `json` dei sotto-campi si converte al salvataggio.
Limiti noti: gli errori di riga non seguono uno spostamento; `TextEdit` e `MediaEdit` ignorano `disabled`; testo del gruppo tagliato a 20 caratteri in tabella.
