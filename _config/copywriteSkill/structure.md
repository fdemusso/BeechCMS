# Struttura: Diátaxis

Ogni pagina ha **un solo tipo**. Dichiaralo nel frontmatter:

```yaml
---
title: Verify webhook signatures
description: Check that a request really comes from your BeechCMS Worker.
type: how-to   # tutorial | how-to | reference | explanation
---
```

## Come scegliere

| Il lettore vuole | Tipo |
|---|---|
| imparare partendo da zero | `tutorial` |
| risolvere un compito preciso | `how-to` |
| controllare un dettaglio | `reference` |
| capire perché funziona così | `explanation` |

## Tutorial
- Un solo percorso, dall'inizio a un risultato che funziona. Niente alternative.
- Ogni passo produce qualcosa di visibile e dice cosa aspettarsi.
- Titolo: il risultato ("Build a blog with BeechCMS").
- Fuori: opzioni, architettura, elenchi di parametri.

## How-to
- Titolo: verbo + oggetto ("Verify webhook signatures").
- Ordine: prerequisiti, passi numerati, verifica del risultato, problemi comuni, link.
- Il lettore conosce già lo strumento. Un passo, un'azione.
- Fuori: teoria e tabelle complete di opzioni (link alla reference).

## Reference
- Titolo: il nome della cosa ("Webhook verification API").
- Stessa forma per ogni voce: firma, parametri, ritorno, errori, esempio breve.
- L'ordine segue la struttura del codice.
- Tipi, default e messaggi di errore esatti.
- Fuori: istruzioni passo passo, opinioni, motivazioni.

## Explanation
- Titolo: il concetto o la domanda ("Why D1 is the schema authority").
- Contesto, scelta fatta, alternative scartate, costi della scelta.
- Fuori: procedure ed elenchi di parametri.

## Dove vanno in `docs/`

| Cartella | Tipo atteso |
|---|---|
| `start/first-project.md` | tutorial |
| `start/frameworks/`, `build/`, `manage/` | how-to |
| `reference/` | reference |
| `features/`, `resources/` | explanation |
| `api/` | generata da TypeDoc: non modificare a mano |

La tabella indica l'obiettivo, non lo stato attuale: diverse pagine mescolano più tipi.

## Se trovi una pagina mista
1. Elenca quali sezioni sono di quale tipo.
2. Proponi la divisione e aspetta l'ok prima di spostare file o cambiare URL.
3. Dopo la divisione, ogni informazione vive in un solo posto. Le altre pagine la linkano.
4. Aggiorna la sidebar in `docs/.vitepress/config.mts` e i link in entrata.

## Lunghezza
Se una how-to supera circa 150 righe, probabilmente contiene due compiti. Una reference può essere lunga, se è uniforme.
