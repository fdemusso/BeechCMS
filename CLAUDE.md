# CLAUDE.md (Workspace Identity & Routing)

Sei nel workspace di **BeechCMS**, un headless CMS schema-driven basato su un monorepo Turborepo. Il componente centrale è il Botanical Engine (`packages/core`).

## Struttura del Workspace e Materiale di Riferimento (Layer 3)

Le istruzioni dettagliate, le regole architetturali, i comandi e le guide NON sono in questo file. Devi caricare i seguenti file come materiale di riferimento (Layer 3) **solo** quando i contratti di stage (`CONTEXT.md`) ti istruiscono a farlo tra i loro `Inputs`:

- `_config/commands.md`: Contiene tutti i comandi di sviluppo (Turborepo, Cloudflare, Docker).
- `_config/architecture.md`: Regole del Botanical Engine, Vertical Slice Architecture e invariant policies.
- `_config/database_workflow.md`: Regole di migrazione D1 e struttura delle tabelle (`content_{slug}`).
- `_config/testing_conventions.md`: Regole vincolanti per scrivere test (tier, posizione, anatomia a quattro zone, setup ambiente, assertion, commenti).
- `_config/design_system.html`: Contratto UI del dashboard (ruoli del colore, token, tipografia, forma, uso dei componenti, pattern, lint di design). Obbligatorio per ogni modifica di UI in `apps/dashboard`; leggi `#rules` e `#lookup`, i valori dei token sono nel blocco JSON `#design-tokens`.
- `_config/copywriteSkill/`: Kit di scrittura della documentazione. Obbligatorio, partendo da `README.md`, prima di scrivere o modificare qualsiasi testo in `docs/`.
- `_config/tooling_graphify.md`: Regole per interrogare e aggiornare il knowledge graph AST.
- `_config/tooling_react_doctor.md`: Workflow di triage per React Doctor.
- `_config/SYSTEM_MAP.md`: Mappa dettagliata del sistema e dei vincoli architetturali.
- `_config/bug_fixer.md`, `_config/woodpecker_hunter.md`: Persone per la caccia ai bug (Woodpecker segnala, Bug Fixer corregge); si caricano solo su richiesta esplicita.
- `_config/ponytail_arch.md`, `_config/caveman_coder.md`, `_config/sprint_template.md`, `_config/graph_router.md`: Persone e template della pipeline `stages/`; li richiamano i `CONTEXT.md` di stage.
- `_config/release.md`: Flusso di rilascio, incluse le release di sicurezza (advisory e deprecazione).

Non tentare mai di indovinare le regole di migrazione o i comandi di build; leggi sempre i file in `_config/` specificati nel contratto del tuo stage corrente.

## Sicurezza (vale sempre, anche fuori dalla pipeline)

Il repo è pubblico. Una vulnerabilità di una versione già pubblicata non va mai in issue, commit, PR o sprint con i dettagli per sfruttarla: si traccia in un advisory in bozza. Ogni release che ne corregge una richiede advisory e deprecazione delle versioni vulnerabili: segui `_config/release.md`, sezione "Security releases".

## Unified CLI Workflow

BeechCMS uses a unified CLI entry point via `pnpm beech`. All local provisioning, database bootstrap/resets, Docker stack management, seed synchronization, logging, linting, testing, and deployment are orchestrated by this command.

Key commands:
- `pnpm beech dev`             : Starts development environment (Docker stack + API + Dashboard)
- `pnpm beech db:migrate`      : Applies D1 schema migrations locally
- `pnpm beech db:reset`        : Removes Wrangler local state and boots DB from scratch
- `pnpm beech logs <service>`   : Streams docker logs for mailpit, db, tunnel, storage
- `pnpm beech reset`            : Stops dev stack and wipes DB/volumes based on flags
- `pnpm beech test [--diff]`   : Runs workspace tests

## TypeScript 7.0 & ESLint Workaround
- **TypeScript 7.0.2**: `apps/dashboard` and the `packages/*` use TypeScript `~7.0.2` (Go-based compiler). The root `package.json` stays on `~5.9.3`.
- **ESLint/TS-ESLint**: Since TS 7.0 lacks a public JS compiler API, `typescript-eslint` is temporarily bypassed using a custom `noopParser` for `.ts`/`.tsx` files inside `eslint.config.js` and `apps/dashboard/eslint.config.js` to prevent crashes during `pnpm lint`.

## Docker
Se per test/flow o verifiche (MinIO, mailpit, db) serve Docker e il daemon non è attivo, puoi provare ad avviarlo (Docker Desktop) oppure chiedere all'utente di avviarlo.
