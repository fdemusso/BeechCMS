# Voce e pubblico

## Lettori

| Sezione | Chi legge | Sa già | Non dare per noto |
|---|---|---|---|
| `start/`, `build/`, `reference/` | sviluppatore web, spesso freelance | TypeScript, HTTP, REST, npm, git | Seed, Branch, D1, binding, secret di Wrangler |
| `manage/` | chi modifica i contenuti, anche un cliente | usare un browser | TypeScript, terminale, API |

Non spiegare cos'è JSON a uno sviluppatore. Non mostrare codice a un editor.

## Persona e forma verbale
- Inglese `en-US`, seconda persona ("you"), presente, forma attiva.
- Nei passi usa l'imperativo: "Set the secret."
- Il soggetto è chi agisce: "the Worker signs the body", non "the body is signed".
- "We" solo nelle explanation, per una scelta di progetto.

## Tono
- Asciutto e pratico, come un collega che conosce il sistema.
- Niente punti esclamativi, emoji o umorismo.
- Niente giudizi sul prodotto: "powerful", "seamless", "robust", "easy", "simply", "just".
- Dì i limiti in modo diretto: "A failed delivery is not retried."
- Le promesse hanno un numero o una condizione: non "fast", ma "times out after 8 seconds".

## Frasi e paragrafi
- Un'idea per frase. Oltre 25 parole, valuta di spezzarla.
- Paragrafi di 1-3 frasi.
- La frase utile viene per prima: condizione, poi azione. "If the webhook uses GET, ..."
- "must" per gli obblighi, "can" per le possibilità. Evita "should" se il comportamento è certo.

## Titoli
- Sentence case: "Set the signing secret".
- Informativi: chi legge solo i titoli deve capire il contenuto della pagina.
