# Glossario

Un concetto, un nome. Non alternare sinonimi per evitare ripetizioni.

## Modello dei contenuti

| Usa | Significato | Non usare |
|---|---|---|
| Seed | definizione di un tipo di contenuto | content type, model, collection, table |
| Branch | campo tipizzato di un Seed | field, column, property |
| entry | singolo contenuto salvato | fruit, record, item, document, row |
| alias | chiave del Branch in JSON e nome della colonna SQL | key, field name |
| label | nome mostrato nella Dashboard | title, display name |
| slug | identificatore per URL e tabelle | handle, permalink |
| schema manifest | il file `beech.schema.ts` | config file, schema file |

- Alla prima occorrenza in una pagina introduttiva: "a Seed (a content type)". Poi solo "Seed".
- "Fruit" compare solo dove si presenta la metafora Seed, Branch, Fruit.
- "table", "column", "row" sono corretti quando parli davvero di SQL in D1.
- "field" è corretto per i campi di un oggetto che non è un Branch (opzioni di funzione, JSON di richiesta).
- "collection" esiste nel codice come metodo del client: `client.collection('posts')`. Scrivi il nome del metodo in `code`, ma nella prosa resta "Seed".

### Le parole della Dashboard

La Dashboard mostra "content type" e "field" dove il codice dice Seed e Branch. Il lettore cerca sullo schermo l'etichetta che legge nella pagina, quindi:

| Dove | Regola |
|---|---|
| `manage/` | Usa "content type" e "field" anche nella prosa. Seed e Branch non compaiono. |
| Tutte le altre sezioni | Usa Seed e Branch nella prosa. |
| Etichette della UI, in ogni sezione | In grassetto e identiche a `apps/dashboard/src/locales/en.json`: "select **New content type**". Non tradurle in Seed o Branch. |

- "entry" vale ovunque: il codice e la Dashboard usano la stessa parola.
- In una pagina fuori da `manage/` che guida nella Dashboard, collega i due nomi alla prima occorrenza: "a Seed (**Content type** in the Dashboard)".

## Estensioni ed eventi

| Usa | Significato | Non confondere con |
|---|---|---|
| lifecycle hook | funzione nel tuo codice (`beforeCreate`, `afterUpdate`, ...) | webhook, automation |
| automation | regola configurata: trigger, conditions, actions | hook, workflow |
| webhook action | azione di un'automation che invia una richiesta HTTP | webhook in ingresso |
| middleware | solo il livello HTTP di Hono | hook |
| widget | componente della Dashboard | plugin |

## Prodotto e infrastruttura

| Usa | Non usare |
|---|---|
| BeechCMS (Beech dopo la prima occorrenza) | Beech CMS |
| Dashboard | admin panel, back office, CMS UI |
| Worker | server, backend, instance |
| D1, R2 | database e storage generici, se intendi questi |
| Public API, Internal Content API | "the API" quando il contesto non basta |
| Botanical Engine | schema engine, compiler |
| secret (Wrangler), environment variable | chiamare "env var" un secret |

## Regole
- I comandi valgono per un progetto creato con `npx @beechcms/cms`: il suo `wrangler.jsonc` non ha un blocco `env`, quindi niente `--env production`. Quel flag serve solo nel monorepo, cioè nelle pagine per chi contribuisce.
- Identificatori, comandi, file, header ed errori vanno in `code`, con le maiuscole del codice.
- Per la UI, i termini non traducibili sono in `apps/dashboard/src/locales/glossary.json`.
- Un termine nuovo va aggiunto qui prima di usarlo in due pagine.
