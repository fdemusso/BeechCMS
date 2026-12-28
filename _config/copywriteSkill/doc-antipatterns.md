# Cosa non scrivere

## 1. Fatti non verificati
L'errore più grave: documentazione plausibile e falsa.
- Niente payload, header, default, opzioni o output che non hai visto nel codice o eseguito.
- Non dedurre il comportamento dal nome di una funzione.
- Se non puoi verificare, ometti e segnalalo a chi ti ha chiesto la pagina, non nel testo pubblicato.

## 2. Parafrasi del codice
- No: "First we import the function, then we call it with the payload."
- Sì: "Read the body as text. Parsing it first changes the bytes and the signature no longer matches."

Intorno a uno snippet spiega il perché, i casi limite e le trappole.

## 3. Meta-introduzioni e chiusure
- No: "In this guide, we will explore...", "Now that you have learned...", "Conclusion".
- La prima frase dice cosa ottiene il lettore o qual è il problema.
- La pagina finisce sull'ultima informazione utile, seguita al massimo dai link.

## 4. Marketing e riempitivi
- No: "BeechCMS provides a powerful and flexible way to..."
- No: "It's important to note that...", "under the hood", "out of the box", "leverage".

## 5. Formattazione decorativa
- Elenco solo per elementi paralleli o passi in sequenza.
- Tabella solo se ci sono almeno due dimensioni.
- Grassetto quasi mai nella prosa.
- Niente linee `---` tra le sezioni: bastano i titoli.
- Un'immagine solo se spiega qualcosa che il testo non spiega.

## 6. Callout
- Massimo 2 per pagina, sintassi `> [!NOTE]`, `> [!TIP]`, `> [!WARNING]`.
- `WARNING` solo per perdita di dati, sicurezza o costi.
- Se l'informazione serve a tutti, è testo normale.

## 7. Snippet
- Completi e copiabili: import espliciti, nessun `...` in codice da eseguire.
- Linguaggio dichiarato; nome del file nella frase che precede.
- Commenti solo dove la logica non è ovvia.
- Comandi senza `$`. Output atteso solo se lo hai ottenuto davvero.
- Segreti presi dall'ambiente, mai valori realistici scritti nel codice.
- Se uno snippet contiene `{{ }}`, racchiudilo in `::: v-pre` (VitePress).

## 8. Duplicazioni
Una tabella di opzioni, un default o una procedura hanno una sola pagina. Le altre la linkano.

## 9. Testo legato a una versione
Una guida descrive il comportamento attuale. Tutto ciò che scade al rilascio successivo va nel `CHANGELOG.md`, che è datato.
- No: "In a project created before 0.13.3, ...", "In 0.13.2 the page is a placeholder", tabelle di upgrade per versione.
- Sì: i passi di upgrade nella sezione della versione, sotto "After you update".

## Checklist finale
- [ ] La pagina ha un solo tipo.
- [ ] La prima frase è utile.
- [ ] Ogni affermazione è verificata nel codice.
- [ ] I termini seguono il glossario.
- [ ] Nessuna frase dipende dal numero di versione.
- [ ] Gli snippet girano così come sono.
- [ ] Puoi togliere un paragrafo senza perdere nulla? Toglilo.
- [ ] I link funzionano (`pnpm docs:build`, se presente negli script).
