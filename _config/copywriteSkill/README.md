# Writing kit per la documentazione di BeechCMS

Leggi questi file prima di scrivere o modificare una pagina in `docs/`.

## Ordine di lettura
1. `structure.md`: che tipo di pagina stai scrivendo.
2. `voice-and-audience.md`: per chi e con che voce.
3. `glossary.md`: quali parole usare.
4. `doc-antipatterns.md`: cosa non scrivere.
5. La pagina in `golden-samples/` dello stesso tipo.

## Procedura
1. Scrivi in una riga: lettore, obiettivo, tipo di pagina. Se ti servono due obiettivi, servono due pagine.
2. Verifica nel codice ogni nome, default, errore e comportamento che citerai.
3. Fai la scaletta con i soli titoli, poi scrivi.
4. Rileggi con la checklist in fondo a `doc-antipatterns.md`.
5. Passa `humanizer` solo sulla prosa, per ultimo.

## Se due regole si contraddicono
Questi file prevalgono su `humanizer`. In particolare:
- `humanizer` permette di aggiungere un dettaglio "che sai essere vero". Qui no: entra solo ciò che hai verificato nel codice.
- Tabelle, elenchi, titoli e grassetti funzionali di una reference restano, anche se sembrano schematici.

La documentazione è in inglese (`en-US`). Queste istruzioni sono in italiano.
