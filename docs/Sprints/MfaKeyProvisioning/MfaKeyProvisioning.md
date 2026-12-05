# Sprint 02 — MfaKeyProvisioning

Feature: optional TOTP second factor for the dashboard. Roadmap: `output/backlog/ROADMAP.md` (sprint 02 of 06). Sprint 01 (`docs/Sprints/MfaCoreFoundation/`) shipped `MFA_ENCRYPTION_KEY?: string` on `Env` and fixed the key format as `MFA_ENCRYPTION_KEY_PATTERN = /^[0-9a-fA-F]{64}$/` (`packages/core/src/auth/mfa/mfa-secret-cipher.ts:7`). Nothing writes that key yet.

### Pre-Computation Analysis

**Graph refreshed** with `graphify update . --force` (34,061 nodes, 49,490 edges).

**a) God nodes found with the CLI**
- `init()` (`packages/cli/src/commands/init.ts:L127`): degree 12. It is re-exported by `packages/cli/src/index.ts:4` and called by `cmdInit()` (`packages/cli/bin/beech.mjs:128`). It calls `checkFiles()` and `echoKeys()`. The INFERRED edges `dbMigrate() → init()` and `dbReset() → init()` are false: I grepped both files and neither imports `init`. `checkFiles()` is the only caller of the private `ensurePrivacyMasterKey`.
- `buildDevVars()` (`bin/template.mjs:L96`): consumers are `main()` in `bin/create.mjs:L154` (called at `:236`) and `template.test.mjs`.
- `PRODUCTION_SECRETS` (`bin/template.mjs:L11`): consumers are `create.mjs` (`:288`), `create.test.mjs` (`:77`, `:86`) and `template.test.mjs` (`:77`). The two tests iterate the array, so a new entry is covered by them automatically.
- `ensureDevSecretKey()` / `ensurePrivacyMasterKey()` in `scripts/dev-cli/orchestrator.ts:178,200`: their caller is `.allocatePorts()` (`:398`), reached from `.start()` (`:353`). `graphify affected "ensurePrivacyMasterKey"` returns "No unique node match", because the name exists in both `init.ts` and `orchestrator.ts`. I resolved it by hand (grep): two separate private/exported copies.
- `graphify path "init()" "ensureDevSecretKey()"` returns only a 10-hop chain through the generic `resolve()` and `LogStore` (INFERRED). There is no real dependency between `packages/cli` and `scripts/dev-cli`, so each keeps its own backfill helper (Task 3, Task 4).

**b) Architectural boundaries affected**
- `@beechcms/core`: **not touched.** The key format is consumed, not changed.
- `apps/api`: only `.dev.vars.example` and comments in `wrangler.jsonc`. No `src/` file, no migration, no route.
- `apps/dashboard`: **not touched.**
- Scaffolder (`bin/`): `template.mjs`, `create.mjs`.
- CLI (`packages/cli`): `src/lib/key-model.ts`, `src/commands/init.ts`, two test files.
- Dev orchestrator (`scripts/dev-cli`): `orchestrator.ts`, one new test file.
- No feature slice under `apps/api/src/features/**` and no dashboard feature is touched.

**c) `graphify affected` impact output**
- `graphify affected "buildDevVars" --depth 2` → `create.mjs`, `main()`, `template.test.mjs`. The signature does not change (`buildDevVars(cloudflare)`). Only the returned text gains one block. `create.test.mjs` parses `.dev.vars` by regex (`:56`) and picks the new entry up.
- `graphify affected "PRODUCTION_SECRETS" --depth 2` → `create.mjs`, `create.test.mjs`, `template.test.mjs`. Appending one element does not break any consumer. `create.test.mjs:74–91` then also proves that the MFA value is never committed and never printed.
- `graphify affected "checkFiles" --depth 2` → `init()`, `cmdInit()`, plus the same false `dbMigrate`/`dbReset` edges. `init()`'s exported signature does not change.
- `graphify affected "MIGRATED_PRODUCTION_SECRETS" --depth 2` → `keys-migrate.ts`, `keys-migrate.test.ts`, `packages/cli/src/index.ts`. **This sprint does not change the array** (decision in the VETO Audit), so `keys:migrate` keeps its behaviour and `keys-migrate.test.ts:239–245` stays green untouched.
- `graphify affected "ensureDevSecretKey" --depth 2` → `.allocatePorts()`, `.start()`. Its exported name and behaviour stay the same after the refactor in Task 4. `dev-secret-key.test.ts` is the regression guard and must pass untouched.

### VETO Audit

- **Botanical invariant.** No D1 access, no SQL, no content table. The sprint writes text files (`.dev.vars`) and console output only. **PASS (not applicable).**
- **VSA.** No file under `apps/api/src/features/**` or `apps/dashboard/src/features/**`. The CLI and the dev orchestrator are separate tools. Neither imports the other, and the plan adds no such import. That is why the backfill helper exists twice (Tasks 3 and 4). This duplication already exists today for `PRIVACY_MASTER_KEY`. `bin/template.mjs` already copies `DEV_PUBLISHABLE_KEY` from `key-model.ts:4` for the same reason. **PASS.**
- **Cloudflare purity.** The key is produced by `node:crypto.randomBytes(32)` (a CSPRNG) in Node-only tooling, the same source the existing secrets use (`template.mjs:97`). Brief rule 9 is met: the key is never derived from time, from input or from another secret. Production uses `wrangler secret put`. No new dependency. **PASS.**
- **YAGNI.**
  - The roadmap entry names `key-model.ts` "production list". I checked `MIGRATED_PRODUCTION_SECRETS` (`key-model.ts:15`). It is the list `keys:migrate` *rotates* (`keys-migrate.ts:97–108` generates a fresh value whenever the entry is blank) and prints as "Set each secret to a fresh value" (`:322–323`). Adding the MFA key there would have two effects. First, a project already on the new key model would get a migration report whose only change was a new MFA key, and that report would tell the user to rotate `JWT_SECRET`. Second, the "fresh value" instruction would be wrong for a key that must never change. **Decision:** `MIGRATED_PRODUCTION_SECRETS` stays as it is. `key-model.ts` instead gains the list of *generated, never-rotated* encryption keys that `init` backfills, which is where the roadmap's `key-model.ts` touch is really needed. The roadmap is updated to say so.
  - `keys:migrate` itself is not touched. It is a 0.10.x migration tool and predates MFA.
  - No key validation in the CLI (for example a warning that an existing value is not 64 hex). The runtime already fails closed with an actionable `mfa_not_configured` (sprint 01). A second validator would drift from `MFA_ENCRYPTION_KEY_PATTERN`.
  - No `MFA_ENCRYPTION_KEY` in any `wrangler.jsonc` `vars` (the monorepo or the scaffolded one). `vars` are committed, and the brief forbids a known MFA key in any environment.
- **Behaviour preserved.** `PRIVACY_MASTER_KEY` and `BEECH_SECRET_KEY` backfill behaviour is byte-for-byte unchanged (same comments, same newline handling). The existing `dev-secret-key.test.ts` stays green untouched and proves it.

**Verdict: approved, no VETO.**

==========================================================================
SECTION 1 — WHY THIS SPRINT EXISTS FIRST
==========================================================================

Sprint 01 built a fail-closed cipher. Without `MFA_ENCRYPTION_KEY` every enrolment attempt throws `mfa_not_configured`. Sprint 03 (login gate) and sprint 04 (enrolment API) are only testable end-to-end on a developer machine if the key already exists in `.dev.vars`. They are only shippable if new projects receive the key and production operators are told to set it. So provisioning has to land before any HTTP surface exists.

It is also the cheapest point to land it. No user can enrol yet, so no stored secret depends on a key value. Generating keys in `.dev.vars` now cannot make anything unreadable. Once sprint 04 ships, a missing or changed key starts locking real users out.

VSA and Botanical: the sprint touches only tooling (scaffolder, CLI, dev orchestrator) and configuration text. It adds no runtime code path, no D1 access and no slice. Runtime consumption already goes through `context.get('mfaService')`, built from `context.env.MFA_ENCRYPTION_KEY` (`apps/api/src/middleware/repository.middleware.ts:160`).

==========================================================================
SECTION 2 — CURRENT STATE (verified via graphify)
==========================================================================

**Runtime (unchanged by this sprint):**
- `Env.MFA_ENCRYPTION_KEY?: string` is at `apps/api/src/types.ts:141`.
- `repositoryMiddleware` builds the cipher with `createMfaSecretCipher(context.env.MFA_ENCRYPTION_KEY)` at `repository.middleware.ts:160`. A missing or malformed key gives a fail-closed cipher and never throws during wiring.
- Tests use the fixed `TEST_MFA_ENCRYPTION_KEY` (`apps/api/test/fixtures.ts:15`, `TEST_ENV` `:25`). It never reaches `.dev.vars`.

**Scaffolder (`bin/template.mjs`, `bin/create.mjs`):**
- `PRODUCTION_SECRETS` (`template.mjs:11`) = `['JWT_SECRET', 'BEECH_SECRET_KEY', 'PUBLIC_TIME_TRAP_SECRET', 'PRIVACY_MASTER_KEY']`. The order is the print order.
- `buildDevVars(cloudflare)` (`template.mjs:96–134`) builds `SECRET_LINES`, then the optional R2 block, then `PRIVACY_KEY_LINES` (`:97`) last in both branches (`:122`, `:132`). Every random value comes from its own `randomBytes(32).toString('hex')` call.
- `create.mjs:236` writes `.dev.vars`. `.gitignore` ignores it (`:237`). The "When you are ready to deploy" note prints one `npx wrangler secret put` line per `PRODUCTION_SECRETS` entry (`:288`), then the never-change warning for `PRIVACY_MASTER_KEY` (`:291`) and the shared generate command (`:292`).

**CLI (`packages/cli`):**
- `init.ts:63–82`: private `ensurePrivacyMasterKey(devVarsPath)`. It finds `^PRIVACY_MASTER_KEY=`, returns `false` when the value is non-blank, replaces a blank value in place, and otherwise appends `\n<comment>\n<entry>\n`. A separator newline is added when the file does not end with `\n`.
- `checkFiles()` (`init.ts:108–118`) calls it once `.dev.vars` exists and prints `✓ PRIVACY_MASTER_KEY — generated in .dev.vars`. The missing-file message (`:110`) lists the keys `.dev.vars` holds.
- `key-model.ts`: `DEV_*` keys, `LEGACY_KEY_VARS`, `EXPOSED_SECRET_VARS`, `MIGRATED_PRODUCTION_SECRETS` (`:15`, doc comment `:14` "Never `PRIVACY_MASTER_KEY`"), `legacyVarNames`. `init.ts:9` already imports from it.
- Tests: `packages/cli/src/test/*.test.ts`, vitest, MIT header (`init.test.ts:1–2`, `key-model.test.ts:1–2`). Run with `pnpm --filter @beechcms/cli test`.

**Dev orchestrator (`scripts/dev-cli/orchestrator.ts`):**
- `ensurePrivacyMasterKey()` (`:175–196`) and `ensureDevSecretKey()` (`:198–218`) are two near-identical exported functions on `apps/api/.dev.vars` (from `process.cwd()`). They differ only in name, value and comment.
- They are called in `allocatePorts()` at `:419–424` before `updateDevVars(...)` (`:426`), and each logs `this.logLine('bootstrap', ...)`.
- Test pattern: `scripts/dev-cli/__tests__/dev-secret-key.test.ts` (tmp workdir, `vi.spyOn(process, 'cwd')`, real file, BUSL header, why-comment at `:13`). Config: `scripts/dev-cli/vitest.config.ts`.

**Monorepo config text:**
- `apps/api/.dev.vars.example:20–28`: the Italian `PRIVACY_MASTER_KEY=` block (empty value, backfilled by `pnpm beech dev`).
- `apps/api/wrangler.jsonc:101–109`: the "Secrets che NON devono mai stare in vars" list, including `PRIVACY_MASTER_KEY` at `:108`.
- `apps/api/wrangler.jsonc:133–144`: the "Prima del primo deploy" list, `PRIVACY_MASTER_KEY` at `:140`.
- `vars` (`:110–127`) already holds a *known* `PUBLIC_TIME_TRAP_SECRET` dev value. That is exactly what the brief forbids for the MFA key.

**Test runners:** `node --test scripts/lib/*.test.mjs` covers `bin/` and `scripts/lib/` (`scripts/lib/test-tiers.mjs:113–121`). `pnpm test:dev-cli` covers `scripts/dev-cli/__tests__`. `pnpm beech test --diff` selects all of them for changed files.

==========================================================================
SECTION 3 — DELIVERABLES
==========================================================================

Only provisioning tooling and configuration text. No runtime code, no route, no UI, no docs page (sprint 06).

**Create**
- `packages/cli/src/test/ensure-dev-vars-key.test.ts`
- `scripts/dev-cli/__tests__/mfa-encryption-key.test.ts`

**Edit**
- `bin/template.mjs`: `PRODUCTION_SECRETS`, `buildDevVars`.
- `bin/create.mjs`: never-change warning line.
- `packages/cli/src/lib/key-model.ts`: `GeneratedDevVarsKey`, `GENERATED_ENCRYPTION_KEYS`, plus the doc comment on `MIGRATED_PRODUCTION_SECRETS`.
- `packages/cli/src/commands/init.ts`: `ensurePrivacyMasterKey` becomes the exported `ensureDevVarsKey`, and `checkFiles` loops over the keys.
- `packages/cli/src/test/key-model.test.ts`: one new `describe`.
- `scripts/dev-cli/orchestrator.ts`: private `ensureDevVarsEntry` helper, new export `ensureMfaEncryptionKey`, call in `allocatePorts`.
- `scripts/lib/template.test.mjs`: two new tests.
- `apps/api/.dev.vars.example`: MFA block.
- `apps/api/wrangler.jsonc`: two comment lines.

==========================================================================
SECTION 4 — TASK DETAILS
==========================================================================

### Shared constant text (used by Tasks 1, 3, 4)

The `.dev.vars` comment line for the MFA key, verbatim and identical in all three writers:

```
# Encrypts two-factor (TOTP) secrets. Do NOT change once a user has enrolled.
```

The existing `PRIVACY_MASTER_KEY` comment (`# Master key for protected fields (AES-GCM + blind index). Do NOT change once data is stored.`) stays byte-identical everywhere.

Generated value in every writer: `randomBytes(32).toString('hex')` from `node:crypto`. That is 64 lowercase hex characters, which matches `MFA_ENCRYPTION_KEY_PATTERN`. Each key comes from its own call, never derived from another value.

### Task 1 — Scaffolder (`bin/template.mjs`, `bin/create.mjs`)

**Approach:** treat the MFA key exactly like `PRIVACY_MASTER_KEY`: a generated block at the end of `.dev.vars`, an entry in `PRODUCTION_SECRETS`, and its own never-change line in the deploy note. *Why:* new projects get the key with no manual step (brief §4), and the existing scaffold tests pick it up through `PRODUCTION_SECRETS`.

- `PRODUCTION_SECRETS` (verbatim):
  ```js
  export const PRODUCTION_SECRETS = ['JWT_SECRET', 'BEECH_SECRET_KEY', 'PUBLIC_TIME_TRAP_SECRET', 'PRIVACY_MASTER_KEY', 'MFA_ENCRYPTION_KEY']
  ```
- `buildDevVars`: add a `MFA_KEY_LINES` constant next to `PRIVACY_KEY_LINES` (`:97`), made of the shared comment line plus `MFA_ENCRYPTION_KEY=<fresh 64 hex>`. In both branches it goes right after `PRIVACY_KEY_LINES` (`:122`, `:132`), separated by one blank line, like the other blocks. The output still ends with exactly one `\n`. The signature does not change.
- `create.mjs`: after the `PRIVACY_MASTER_KEY` line (`:291`) add, verbatim:
  `` `   Set MFA_ENCRYPTION_KEY once and never change it: users with two-factor authentication could no longer sign in.` ``
  The `secret put` line comes from `PRODUCTION_SECRETS` (`:288`), and the generate command at `:292` already applies. Nothing else changes.
- `buildWranglerJsonc` is **not** touched. The key must never be in committed `vars` (`template.test.mjs:63–69` already pins the vars list).

### Task 2 — Key model (`packages/cli/src/lib/key-model.ts`)

**Approach:** one data list of the generated encryption keys `init` backfills, beside the other key-name constants that `init.ts` already imports. *Why:* `init` iterates the list instead of hard-coding one function per key, and the "never rotated" property can be tested against `MIGRATED_PRODUCTION_SECRETS`.

Exports to add (verbatim):
```ts
/** A random key `init` writes to `.dev.vars` when absent or blank, and never overwrites. */
export interface GeneratedDevVarsKey {
  readonly name: string
  /** The `#` comment line written above the entry when it is appended. */
  readonly comment: string
}

/** Encryption keys generated per project. Changing one makes stored data unreadable, so they are never rotated or migrated. */
export const GENERATED_ENCRYPTION_KEYS: readonly GeneratedDevVarsKey[] = [
  { name: 'PRIVACY_MASTER_KEY', comment: '# Master key for protected fields (AES-GCM + blind index). Do NOT change once data is stored.' },
  { name: 'MFA_ENCRYPTION_KEY', comment: '# Encrypts two-factor (TOTP) secrets. Do NOT change once a user has enrolled.' },
]
```
- `MIGRATED_PRODUCTION_SECRETS` keeps its value. Its doc comment (`:14`) becomes: `Secrets production must hold after the migration, in the order they are printed. Never a GENERATED_ENCRYPTION_KEYS entry.`

### Task 3 — CLI backfill (`packages/cli/src/commands/init.ts`)

**Approach:** turn the private `ensurePrivacyMasterKey` (`:63–82`) into an exported per-key helper and call it for every `GENERATED_ENCRYPTION_KEYS` entry. *Why:* existing projects get the MFA key on `npx beech init` (brief §4 "backfill … never overwriting"), with one tested code path instead of two copies.

Signature (verbatim):
```ts
/**
 * Ensures `.dev.vars` holds `key.name`. Never overwrites a non-empty value: changing an
 * encryption key makes the data it protects unreadable. Returns true when a value was written.
 */
export function ensureDevVarsKey(devVarsPath: string, key: GeneratedDevVarsKey): boolean
```
Rules, the current behaviour made generic:
- The entry line matches `^<name>=` (escape nothing: names are `[A-Z_]`). The first match wins.
- If the value after `=` is non-blank after `trim()`, return `false` and do not write. This holds even when the value is malformed, because the runtime reports it, not the CLI.
- If the value is blank, replace that line in place with `<name>=<fresh>`, keep every other line byte-identical, write, and return `true`.
- If the line is absent, append `<separator>\n<comment>\n<name>=<fresh>\n`. `<separator>` is `''` when the content is empty or ends with `\n`, otherwise `'\n'`. Return `true`.
- Never prints the value.

`checkFiles` (`:113–117`): after `✓ .dev.vars`, loop over `GENERATED_ENCRYPTION_KEYS` in order and print `` pc.green(`  ✓ ${key.name} — generated in .dev.vars`) `` for each `true`. The missing-file message at `:110` becomes `(required: holds JWT_SECRET, BEECH_SECRET_KEY, PUBLIC_TIME_TRAP_SECRET, PRIVACY_MASTER_KEY, MFA_ENCRYPTION_KEY)`.

`ensureDevVarsKey` is **not** added to `packages/cli/src/index.ts`. It is exported from the module only so that it can be tested.

### Task 4 — Dev orchestrator (`scripts/dev-cli/orchestrator.ts`)

**Approach:** collapse the two copies (`:175–218`) into one private helper and add a third thin export for the MFA key. *Why:* `pnpm beech dev` must backfill the monorepo's `apps/api/.dev.vars` (no committed default exists, see Task 5). A third pasted copy would make three drifting implementations.

Private helper (signature verbatim, not exported):
```ts
function ensureDevVarsEntry(name: string, value: () => string, comment: string): boolean
```
- It has the same rules as Task 3. The path is `path.join(process.cwd(), 'apps', 'api', '.dev.vars')`. It returns `false` without creating anything when the file is missing. `value` is called only when a write happens.

Exports (signatures verbatim, behaviour unchanged for the first two):
```ts
export function ensurePrivacyMasterKey(): boolean
export function ensureDevSecretKey(): boolean
export function ensureMfaEncryptionKey(): boolean
```
- `ensurePrivacyMasterKey`: `PRIVACY_MASTER_KEY`, random 64 hex, comment from `:193`.
- `ensureDevSecretKey`: `BEECH_SECRET_KEY`, constant `beech_sk_dev`, comment `# Local Public API secret key (refused outside ENV=development).` (from `:215`).
- `ensureMfaEncryptionKey`: `MFA_ENCRYPTION_KEY`, random 64 hex, shared MFA comment.
- Keep each function's `//` doc comment (match the file's style). The MFA one reads: `Generates MFA_ENCRYPTION_KEY in apps/api/.dev.vars when absent or blank. Never overwrites an existing value: changing the key locks out every user with two-factor authentication. Returns true when a key was written.`
- `allocatePorts()`: right after the `ensurePrivacyMasterKey()` block (`:419–421`), add the same shape for `ensureMfaEncryptionKey()` that logs `'Generated MFA_ENCRYPTION_KEY in apps/api/.dev.vars'`. It stays before `ensureDevSecretKey()` and before `updateDevVars` (`:426`).

### Task 5 — Monorepo config text

- `apps/api/.dev.vars.example`: after the `PRIVACY_MASTER_KEY=` block (`:20–28`) insert a block in the same Italian banner style:
  - Title line: `# MFA — MFA_ENCRYPTION_KEY (64 caratteri hex = 32 byte). Cifra i segreti TOTP del secondo fattore.`
  - It says that without the key, enabling MFA fails with `mfa_not_configured` while login without MFA keeps working.
  - It says `pnpm beech dev` and `pnpm beech init` generate it when absent or empty, gives the same manual `node -e …randomBytes(32)…` line as `:24`, and warns `NON cambiarla dopo che un utente ha attivato l'MFA: non potrebbe più accedere.`
  - It names `In prod: wrangler secret put MFA_ENCRYPTION_KEY`.
  - The value line is `MFA_ENCRYPTION_KEY=`, **empty**. A filled example would be a publicly known key.
- `apps/api/wrangler.jsonc`: add `//   MFA_ENCRYPTION_KEY  → npx wrangler secret put MFA_ENCRYPTION_KEY --env production` after `:108`, and `//   npx wrangler secret put MFA_ENCRYPTION_KEY --env production` after `:140`. Use column alignment like the neighbouring lines. **No** entry in `vars` or `env.production.vars`.

### Task 6 — Tests

All files follow `_config/testing_conventions.md`: four zones, one act, named act result, no fake timers, no randomness in fixtures. Generated values are asserted by format (`/^[0-9a-f]{64}$/`) and by inequality, never by literal.

**`scripts/lib/template.test.mjs`** — unit, `node:test`, edit (append two `test(...)`, do not reformat the file). Fixture: the existing `cloudflareFixture` shape from `:72`.
- `test('.dev.vars defines MFA_ENCRYPTION_KEY as 64 hex characters after PRIVACY_MASTER_KEY, with and without Cloudflare credentials')`: in both branches, exactly one `^MFA_ENCRYPTION_KEY=[0-9a-f]{64}$` line, at a higher index than the `PRIVACY_MASTER_KEY` line.
- `test('two builds generate different MFA keys, and the MFA key differs from PRIVACY_MASTER_KEY')`: copies `:86–95`. A regression-guard comment is required: reusing another secret or a constant would pass every format check.

**`packages/cli/src/test/ensure-dev-vars-key.test.ts`** — new. Unit tier like its neighbours, but it touches a real temp file: the helper's whole contract is reading and writing `.dev.vars`, and `packages/cli` has no integration tier. Put that "why" comment at the top of the `describe`, copying `dev-secret-key.test.ts:13`. Header: MIT, like every file in `packages/cli/src/test/` (`init.test.ts:1–2`), because the package is MIT-licensed. This is a deliberate exception to Rule 1.2 so that a BUSL notice does not end up in an MIT package; state it in the execution log. Fixture: a `mkdtempSync` dir per test in `beforeEach`, removed in `afterEach`. Keys come from `GENERATED_ENCRYPTION_KEYS` (canonical source), never hand-written names. `describe('ensureDevVarsKey', …)`:
- `it('appends the MFA key with its comment when absent and keeps the existing content as a prefix')` → returns `true`, the file starts with the original content, the line before the entry is the key's `comment`, and the entry matches `^MFA_ENCRYPTION_KEY=[0-9a-f]{64}$`.
- `it('adds a separating newline when the file does not end with one')` → the original last line stays intact. Driven by content `'ENV=development'` with no trailing `\n`.
- `it('replaces a blank value in place and leaves every other line byte-identical')` → input `'A=1\nMFA_ENCRYPTION_KEY=\nB=2\n'`. Lines 0 and 2 are unchanged, line 1 is a 64-hex entry, the line count is unchanged, and `true` is returned.
- `it('leaves a non-empty value untouched even when it is not 64 hex')` → returns `false` and the file is byte-identical. Add a regression-guard comment: overwriting a key locks out enrolled users or makes protected fields unreadable.
- `it('generates a different value for every generated encryption key in the same file')` → arrange: apply `ensureDevVarsKey` for every `GENERATED_ENCRYPTION_KEYS` entry except the last. Act: apply it for the last entry. Then read the file: one entry per key, every value 64 hex, all values distinct. Add a regression-guard comment: a shared or reused value would pass every format check.

**`packages/cli/src/test/key-model.test.ts`** — unit, edit (append one `describe`).
- `describe('GENERATED_ENCRYPTION_KEYS', …)`, `it('holds PRIVACY_MASTER_KEY and MFA_ENCRYPTION_KEY, none of which keys:migrate rotates or treats as exposed')` → the names equal `['PRIVACY_MASTER_KEY', 'MFA_ENCRYPTION_KEY']`, and their intersection with `MIGRATED_PRODUCTION_SECRETS` and with `EXPOSED_SECRET_VARS` is empty. Add a regression-guard comment: `keys-migrate.ts:97–108` writes a fresh value for every blank entry of that list.

**`scripts/dev-cli/__tests__/mfa-encryption-key.test.ts`** — new, unit. Copy the whole scaffold of `dev-secret-key.test.ts:1–27` (BUSL header, dynamic import, tmp workdir with `apps/api/`, `cwd` spy, cleanup, why-comment). `describe('ensureMfaEncryptionKey', …)`:
- `it('appends a 64-hex key under its comment when absent')` → returns `true`, `'ENV=development\n'` is still the prefix, and the comment line is immediately before the entry.
- `it('replaces a blank value in place')` → `'ENV=development\nMFA_ENCRYPTION_KEY=\nOTHER=1\n'` keeps lines 0 and 2 and the line count, line 1 is 64 hex, and `true` is returned.
- `it('leaves an existing value untouched')` → returns `false`, file byte-identical.
- `it('returns false when .dev.vars is missing')` → returns `false` and no file is created.
- `it('generates a key different from PRIVACY_MASTER_KEY in the same file')` → arrange: `ensurePrivacyMasterKey()` on a file holding `ENV=development\n`. Act: `ensureMfaEncryptionKey()`. The two values differ. A regression-guard comment is required.

`scripts/dev-cli/__tests__/dev-secret-key.test.ts` is **not edited**. It is the proof that the Task 4 refactor kept `ensureDevSecretKey` behaviour.

`scripts/lib/create.test.mjs` is **not edited**. Its `PRODUCTION_SECRETS` loops (`:77`, `:86`) now also assert that `MFA_ENCRYPTION_KEY` is printed in a `secret put` line, that its value is never printed, and that it is never in the first commit.

==========================================================================
SECTION 5 — VALIDATION
==========================================================================

Run from the repo root unless stated:

```
node --test scripts/lib/template.test.mjs scripts/lib/create.test.mjs
pnpm --filter @beechcms/cli run build
pnpm --filter @beechcms/cli test
pnpm test:dev-cli
pnpm beech test --diff
pnpm lint
graphify update .
```

Manual smoke checks (in the scratch dir, never in the repo):
- `node bin/create.mjs smoke-app --yes --no-install` in a temp dir. `.dev.vars` has one 64-hex `MFA_ENCRYPTION_KEY`. The note prints `npx wrangler secret put MFA_ENCRYPTION_KEY` and the never-change line. `git -C smoke-app grep MFA_ENCRYPTION_KEY HEAD` finds nothing.
- In that project, blank the `MFA_ENCRYPTION_KEY=` value, then run `node <repo>/packages/cli/bin/beech.mjs init`. It prints `✓ MFA_ENCRYPTION_KEY — generated in .dev.vars`. A second run prints nothing for it and leaves `.dev.vars` byte-identical.

==========================================================================
SECTION 6 — ACCEPTANCE CRITERIA
==========================================================================

- [ ] `PRODUCTION_SECRETS` ends with `'MFA_ENCRYPTION_KEY'`. `buildDevVars` emits exactly one `MFA_ENCRYPTION_KEY=<64 hex>` after `PRIVACY_MASTER_KEY` in both branches, from its own `randomBytes(32)` call.
- [ ] `create.mjs` prints `npx wrangler secret put MFA_ENCRYPTION_KEY` and the verbatim never-change line. `create.test.mjs` passes unedited.
- [ ] `GeneratedDevVarsKey` and `GENERATED_ENCRYPTION_KEYS` exist in `key-model.ts` exactly as in Task 2. `MIGRATED_PRODUCTION_SECRETS` is unchanged in value. `keys-migrate.ts` and `keys-migrate.test.ts` are unchanged.
- [ ] `ensureDevVarsKey` is exported from `init.ts` with the exact signature and is not re-exported from `packages/cli/src/index.ts`. `checkFiles` backfills every `GENERATED_ENCRYPTION_KEYS` entry. No private `ensurePrivacyMasterKey` remains in `init.ts`.
- [ ] `orchestrator.ts` exports `ensurePrivacyMasterKey`, `ensureDevSecretKey`, `ensureMfaEncryptionKey`, all on one private `ensureDevVarsEntry`. `allocatePorts` calls the MFA one. `dev-secret-key.test.ts` passes unedited.
- [ ] No writer ever overwrites a non-blank value, and no writer prints a key value.
- [ ] The MFA comment line is byte-identical in `template.mjs`, `key-model.ts` and `orchestrator.ts`. The `PRIVACY_MASTER_KEY` comment and the `BEECH_SECRET_KEY` comment are byte-identical to before.
- [ ] `MFA_ENCRYPTION_KEY` appears in `apps/api/wrangler.jsonc` only inside `//` comments (two lines). `apps/api/.dev.vars.example` has `MFA_ENCRYPTION_KEY=` with an empty value. No committed file anywhere holds a 64-hex MFA key value except `apps/api/test/fixtures.ts:15` (test-only, sprint 01).
- [ ] No file changed under `packages/core`, `apps/api/src`, `apps/api/migrations`, `apps/dashboard`, `docs/`, or `CHANGELOG.md`.
- [ ] All new and edited test files follow `_config/testing_conventions.md` (the MIT header in `packages/cli` is the documented exception). No literal key values are asserted.
- [ ] Every command in Section 5 exits 0, and both smoke checks behave as described.

==========================================================================
SECTION 7 — OUT OF SCOPE
==========================================================================

- **`keys:migrate`** (`packages/cli/src/commands/keys-migrate.ts`) and `MIGRATED_PRODUCTION_SECRETS`: unchanged. It is a 0.10.x migration tool, and adding the key would make it tell users to rotate secrets (see the VETO Audit).
- **Key validation or rotation in the CLI**: no format warning for an existing value, no `keys:rotate`, no re-encryption. The runtime's `mfa_not_configured` is the single validator (sprint 01). Rotation is out of the feature (brief §5).
- **`beech setup:cloudflare`** and any command that writes to Cloudflare: never sets secrets. The operator runs `wrangler secret put` by hand, as today.
- **Documentation**: `docs/manage/environments.md`, the new MFA page and the changelog entry → roadmap **06 — `MfaDocs`**. `_config/database_workflow.md` is not touched.
- **Login challenge, `POST /auth/mfa/verify`, limiters, password-reset gate, security-events emitter** → roadmap **03 — `MfaLoginGate`**.
- **Enrolment endpoints, strong re-auth, confirmation window, `mfa_not_configured` HTTP mapping** → roadmap **04 — `MfaEnrolmentApi`**.
- **Any dashboard UI** → roadmap **05 — `MfaDashboard`**.
- **Any change to `packages/core`, `apps/api/src`, migrations or `TEST_ENV`.**
