# Testing

BeechCMS test files belong to exactly one tier. The full binding rules — placement, anatomy,
fixtures, forbidden patterns, the review checklist — live in
`_config/testing_conventions.md`; this page is only a map to
that document, not a second copy of its rules.

| Tier | What is real | What may be faked | Where it lives |
|------|--------------|--------------------|-----------------|
| **unit** | the module under test, its pure collaborators | anything crossing an I/O boundary (HTTP client, D1, R2, SMTP) | next to the source file, or `<slice>/test/unit/` |
| **integration** | the full request path — Hono, every middleware, repositories, real D1 (`@cloudflare/vitest-plugin`) | `IClock`, `ITokenService` — nothing else | `<slice>/test/integration/` |
| **e2e** | everything, including a browser and a live API | nothing | top-level `e2e/` |

## Where a new test file goes

1. Pick the tier from the table above — a file mixing tiers is rejected at review.
2. Place it inside the slice that owns the code under test (Vertical Slice Architecture):
   `apps/api/src/features/<slice>/test/integration/*.integration.test.ts` for integration,
   co-located `*.test.ts` or `<slice>/test/unit/` for unit.
3. Build integration-tier fixtures through `@beechcms/testing` (`createTestHarness()`, the
   canonical seeds and users) — never a hand-rolled fake repository.

For everything else — the four-zone test anatomy, comment policy, naming, and the full forbidden
list — read `_config/testing_conventions.md`.

## Where a test file lives

| Kind | apps/api | apps/dashboard |
|------|----------|----------------|
| unit, subject inside a feature slice | co-located in the slice, or `src/features/<slice>/test/unit/` | `src/features/<slice>/test/unit/` |
| unit, subject outside any slice (`lib/`, `components/`, `middleware/`, `shared/`) | next to the source file | next to the source file |
| integration (real D1, `@beechcms/testing`) | `src/features/<slice>/test/integration/<name>.integration.test.ts` | — |
| crosses two or more slices | `test/flow/` | `src/test/cross-slice/` |
| e2e (browser) | top-level `e2e/` — `<flow>.e2e.ts` | ← same |

`pnpm beech lint` runs `scripts/check-test-placement.mjs`, which fails the build on a misplaced test
file or a cross-slice import from inside a slice. The rules it enforces are the normative ones in
`_config/testing_conventions.md` §0-§1; the script is their executable form, not a second source of
truth.

A test that needs two feature slices is not a slice test. It goes to the cross-slice location above —
never into one of the slices it spans, which would manufacture the cross-slice import VSA forbids.

## Running one tier

| Tier | Command | CI job | Needs Docker |
|------|---------|--------|--------------|
| unit | `pnpm beech test --tier unit` | `unit` | no |
| flow | `pnpm beech test --tier flow` | `flow` | yes (`pnpm beech dev` stack) |
| integration | `pnpm beech test --tier integration` | `integration` | no (workerd + miniflare D1) |
| e2e | `pnpm beech test --tier e2e` | `e2e` (PR→master + nightly) | no (wrangler dev + miniflare D1) |

`pnpm beech test --diff` runs the **unit and integration** tiers for the workspaces whose files
changed on the branch. The flow tier is never implicit — it costs the whole Docker stack. `--diff`
still refuses `--tier e2e`: the e2e tier is pre-merge/nightly only, never selected by a diff. Add
`--tier flow` to include the flow tier.

### What `--diff` runs

- A changed test file goes only to the tier whose vitest config includes it. If that tier was not
  selected, the file is listed as `NOT RUN`, and the run fails when nothing else tested the change.
- A source file whose compiled JavaScript did not change (types, comments, JSDoc) needs no test.
- A script under a `scripts/` directory that a `node --test` suite in `scripts/lib` names or imports
  is judged by that suite, as part of the unit tier.
- A change in `packages/testing` also runs the `apps/api` integration tier, whose every suite goes through the harness.
- A tier with nothing to select is `SKIPPED`, with the reason, when there is nothing to test or
  another tier tested the change. The integration tier always runs as a whole, so it counts only
  when the change includes one of its tests: an `apps/api` source change needs a related unit test
  or a new or edited integration test.
- Otherwise the tier fails and names the files, and the run exits 1.

Tiers are declared once in `scripts/lib/test-tiers.mjs`; the vitest projects in
`apps/api/vitest.config.ts` and the CI jobs in `.github/workflows/test.yml` are its two consumers.

## Running the e2e tier

`pnpm beech test --tier e2e` boots a throwaway database (`e2e/.wrangler-e2e/`, recreated on every run),
a `wrangler dev` API on port 8799 and a Vite dashboard on port 5273, then drives Chromium against them.
It needs no Docker stack — the flow tier owns MinIO, Mailpit and the webhook tester.

Specs live in `e2e/tests/` as `<flow>.e2e.ts` and are provisioned by `e2e/tests/global.setup.ts`, which
creates the administrator, the canonical seeds and one canonical entry over HTTP using the fixtures
exported by `@beechcms/testing`. `scripts/check-test-placement.mjs` rules R6/R7 keep `*.e2e.ts` out of
the slice tree and `*.test.ts` out of `e2e/`.

The tier never runs from `--diff` and never on a push: CI runs it on pull requests targeting `master`
and nightly (`.github/workflows/e2e.yml`).

## Running the load suite

The k6 suite in `tests/k6/` measures latency and failure rate under concurrent load. It is **not a
test tier**: it asserts on thresholds (p95 < 100 ms, under 1% failed requests), not behaviour, so it
never runs from `pnpm beech test`, `--diff` or CI. It is also not the `scale` tier, which runs inside
Vitest and measures volume (rows, chunks), not concurrent HTTP traffic.

```bash
pnpm beech test:perf                      # smoke scenario, load profile
pnpm beech test:perf read --profile load  # one scenario
pnpm beech test:perf all --profile smoke  # every scenario, ~1 min each
pnpm beech test:perf write --port 8797    # another port, for a run in another worktree at the same time
```

`tests/k6/run.mjs` boots a throwaway `wrangler dev` on port 8798 by default (`--port N` or `BEECH_PERF_PORT`
change it, so runs from different worktrees can coexist; its own D1 in `tests/k6/.wrangler-perf/` of that
checkout, removed afterwards, so two runs in the same checkout would wipe each other's database; `--keep` retains it), provisions an administrator, two seeds and `--rows` published rows
over HTTP, then runs k6. It uses a local `k6` binary when there is one and the `grafana/k6` image otherwise,
so Docker is the only prerequisite. Port 8789 (`pnpm beech dev`) is never touched.

| Scenario | Alias | Measures |
|----------|-------|----------|
| `01_smoke.js` | `smoke` | Every surface the others load; run it first |
| `02_public_read.js` | `read` | `GET /api/v1/public/:seed`: pagination, filters, sort, search, relation include, and a fixed warm URL |
| `03_auth_cpu.js` | `auth` | `POST /auth/login` (bcrypt) and `/auth/refresh` under concurrency |
| `04_write_contention.js` | `write` | Up to 3 authenticated plus 1 public writer: D1 serialises writes and Beech targets read-heavy sites |
| `05_rate_limit.js` | `rate` | 429 with `Retry-After`, no 5xx, the Worker stays healthy; the MFA verify step compares at most 5 codes per account |
| `06_spa_assets.js` | `spa` | `/admin/*` served by Workers Assets, SPA fallback, security headers |
| `07_read_capacity.js` | `capacity` | Breakpoint of the public read API: visits per second climb in steps, each step has its own thresholds. Not part of `all` |
| `08_mfa_login.js` | `mfa` | Sign-in with TOTP (`/auth/login` then `/auth/mfa/verify`) and a wrong code, each with its own p95 and 5xx thresholds |

| Profile | VUs | Duration | Use |
|---------|-----|----------|-----|
| `smoke` | 1–3 | ~1 min | Any environment |
| `load` | 25 | ~4 min | Sized for Cloudflare's free tier |
| `stress` | 200 | ~12 min | Local only |

**Rate limiters.** The local limiters (login 5/min, public add 20/min) would turn almost every request into
a 429. The runner therefore starts the Worker with `DISABLE_RATE_LIMITS=true`, which replaces every limiter
with a no-op, and restarts it with the limiters on for `05_rate_limit.js`. The switch is honoured only when
`ENV=development`; a deployed Worker ignores it.

**MFA accounts.** For `mfa` and `rate` the runner also creates accounts and enrols them in TOTP over HTTP
(user creation, sign-in, re-auth, enrolment, confirmation), then writes their secrets to
`tests/k6/.wrangler-perf/mfa-users.json` for the scenarios; it sets `MFA_ENCRYPTION_KEY` on the throwaway
Worker. A TOTP code is accepted once per account per 30 s step, so `mfa` gives each VU 30 accounts of its own
and never repeats a step: 30 accounts for `smoke`, 180 for `load`, 360 for `stress`. `tests/k6/lib/totp.js`
checks itself against the RFC 6238 test vectors at every run.

Measured locally on 2026-12-27 (Windows, k6 from the Docker image, limiters off), p95:

| Profile | Sign-in (both steps) | Verify step | Wrong code |
|---------|---------------------:|------------:|-----------:|
| `smoke` (1 VU) | 147 ms | 43 ms | 32 ms |
| `load` (6 VUs), two runs | 650 and 671 ms | 186 and 187 ms | 408 and 422 ms |

The thresholds are about 1.5x the `load` figures: 1,000 ms, 300 ms and 650 ms. The rise from `smoke` to `load`
is time spent queued behind bcrypt, which runs on the Worker's single thread.

**k6 in Docker on Windows.** Through `host.docker.internal` a few requests per minute hang until k6's 60 s
timeout, while the Worker answers the same load from plain Node with no request above 1.2 s (20 content plus
10 public writers, 120 s). On Windows install a native `k6` so the runner does not fall back to the image;
otherwise read `http_req_failed` and p99 with that artifact in mind.

**What a local run cannot tell you.** `workerd` does not enforce Cloudflare's 10 ms CPU cap, so
`03_auth_cpu.js` and `08_mfa_login.js` report wall-clock latency and will never raise error 1102 (CPU limit): a pass is necessary, not
sufficient. D1's replication and network latency are also absent locally. To check either against a
deployed Worker, point the runner at it with `--target <url> --provision` (see below) and keep to the `smoke`
or `load` profile so the run stays inside the free-tier quotas.

### Against a deployed Worker

```bash
node tests/k6/cloud.mjs up      # throwaway Worker `beech-perf` + D1 `beech-perf-db` on the logged-in account
node tests/k6/cloud.mjs up --domain beech-perf.example.com   # also attach a custom domain of a zone on the account
pnpm beech test:perf capacity --target https://beech-perf.<account>.workers.dev --provision --rows 900 --profile load
node tests/k6/cloud.mjs down    # delete both
```

`cloud.mjs` names everything `beech-perf*`, so it never touches another Worker or database. It deploys with
`ENV=development` and `DISABLE_RATE_LIMITS=true` and no queue, cron or rate-limit binding: a single k6 IP would
otherwise be throttled like one very busy visitor. `--provision` creates the admin and seeds on an empty
Worker, and adds `--rows` more rows to one that already has them. `STEP_RATES=40,80 STEP_SECONDS=20`
replaces the steps of `07_read_capacity.js`.

`pnpm beech test:perf mfa --target <url> --provision --profile smoke` measures the sign-in with TOTP where the
CPU cap applies. `--provision` enrols a new set of accounts each time; without it the runner reuses the ones
of the last run from `.wrangler-perf/`, and refuses to start if a local run has wiped them.

`caches.default` is a no-op on `workers.dev`, so the edge cache only shows on a custom domain (`--domain`). There the
scenario first runs a 30 s warm-up at 10 visits/s (`STEP_WARMUP=0` turns it off), because a cold cache sends every
first request to D1 at once and measures the stampede, not the steady state.

**Mind the free plan.** 100,000 Worker requests a day, shared by everything on the account, and D1 rows read
or written beyond the daily quota fail from 2026-09-01. One visit in `07` is 4 requests, so steps of
`visits/s x 4 x seconds` add up quickly: the `load` profile is about 9,500 requests, `stress` about 86,000.

### Measured capacity of public reads (Cloudflare free plan, 2026-11-29)

One visit is a page view of a content site: the home list, a category list and two articles, 80% of the article
reads on the 20 most popular entries. About 1,000 published rows, k6 on a home connection (about 43 ms of
network to the nearest edge is part of every number), Worker and D1 deployed without cache.

| Visits/s | Requests/s | p95 | Failed |
|---------:|-----------:|----:|-------:|
| 2 to 20 | 8 to 80 | 95 to 118 ms | 0% |
| **40** | **160** | **120 ms** | **0%** |
| 80 | 320 | 433 ms | 8.4% |
| 120 | 480 | 1.79 s | 27.8% |
| 160 | 640 | 2.07 s | 43.5% |

Beech stays inside the limits up to about 40 visits/s and gives way before 80. Every failure is a 500 carrying
`D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window`: the limit is the
single D1 database, not the Worker CPU (no 1101/1102) and not a 429. 40 visits/s is about 144,000 page views
an hour, tens of times the peak of a small business site.

These runs were made before #1080 (2026-12-02). Since then a public read that D1 sheds answers `503 service-overloaded` with
`Retry-After: 5` instead of a 500, and writes keep the 500. The tables were not measured again.

**With the edge cache** (custom domain on a Free zone, 30 s warm-up at 10 visits/s first, same catalogue, 2026-11-30):

| Visits/s | Requests/s | p95 | Failed |
|---------:|-----------:|----:|-------:|
| 40 | 160 | 87 ms | 0% |
| 80 | 320 | 98 ms | 6.7% |
| 160 | 640 | 423 ms | 19.1% |

The cache lowers latency (p95 at 40 visits/s goes from 120 to 87 ms, and at 80 from 433 to 98 ms) but does
not move the point where errors start: they appear between 40 and 80 visits/s either way, at roughly the same
rate. Only the 5xx count was recorded, not the hit ratio, so how much of the traffic the cache absorbed is not
known; one visit asks for 2 of 1,000 articles (20% of those spread uniformly), so many requests are still
distinct URLs that reach D1. The failing responses were plain-text `Internal Server Error`, not Beech's JSON
problem body, so the exact D1 message is not confirmed for this run.

**Acceptance run** (custom domain with the edge cache, 2026-11-30): 10 visits/s held for 10 minutes after a 30 s warm-up,
which is about 6,300 visits and 25,200 requests, against a limit of p95 under 300 ms and under 1% failed requests.

| Metric | Result | Limit |
|--------|-------:|------:|
| Requests in the 10 minute step | 24,000 | |
| Failed requests | 0 (0.00%) | < 1% |
| p95 | 90.7 ms | < 300 ms |
| Median / p90 / max | 54 / 85 / 571 ms | |
| Dropped iterations | 0 | 0 |
| Visits with every request 200 | 6,300 of 6,300 | |

```bash
node tests/k6/cloud.mjs up --domain beech-perf.example.com
STEP_RATES=10 STEP_SECONDS=600 pnpm beech test:perf capacity --target https://beech-perf.example.com --provision --rows 1000 --profile load
node tests/k6/cloud.mjs down
```

10 visits/s is about 36,000 page views an hour, many times the peak of a small business site (5,000 visits a day with a
10x peak is about 0.6 visits/s), and a quarter of the 40 visits/s where errors were still absent. It shows reads of one
seed with about 1,000 rows from a single IP, with the rate limiters off, on the Cloudflare free plan: it does not cover
writes, a large catalogue or distinct client IPs, and the p95 includes about 43 ms of network from the test machine.

What the uncached table does not show: `caches.default` is a no-op on `workers.dev`, so it is the path without cache (see the cached table above); the limiters are off, as a single IP would be throttled where distinct visitors are not;
and the table is 1,000 rows, not a large catalogue. The point between 40 and 80 visits/s is not narrowed.

Public reads may be answered by the edge cache. `02_public_read.js` varies page, filter and search so most
requests reach D1, and keeps one fixed URL (`read_warm_ms`) to show the cached cost on its own.

### Measured CPU cost of password hashing (Cloudflare free plan, 2026-12-02)

Passwords are hashed with `bcryptjs` at 10 rounds (`BCRYPT_SALT_ROUNDS`). CPU time is the `cpuTime` that
`wrangler tail --format json` reports for each request on a deployed Worker (`cloud.mjs up`, workers.dev, free plan).

| Request | CPU time |
| --- | ---: |
| `POST /auth/login`, right password | 80-140 ms |
| `POST /auth/login`, wrong password | 80-234 ms |
| `POST /auth/setup` | 163 ms |
| 40 concurrent logins | min 80, median 117, p95 191, max 239 ms, all `ok` |

The documented 10 ms cap of the free plan was **not enforced** on any of these requests: none ended in error 1102 or
`exceededCpu`. Cloudflare documents the cap, so treat this as observed behaviour on one account, not a guarantee.

A throwaway probe Worker (not in the repo) timed the alternatives, 3 runs each:

| Algorithm | CPU time | Outcome |
| --- | ---: | --- |
| bcryptjs, 4 / 6 / 8 rounds | 7-21 / 7-21 / 25-55 ms | ok |
| bcryptjs, 10 rounds (current) | 88-127 ms | ok |
| bcryptjs, 12 rounds | 323-346 ms | ok |
| PBKDF2-SHA256, `crypto.subtle`, 100,000 iterations | 19-38 ms | ok |
| Argon2id in pure JS (`@noble/hashes`), 19 MiB, t=2 | 640-1,380 ms | one of three `exceededCpu` (503) |
| Argon2id in pure JS, 64 MiB, t=2 | 20-1,970 ms | three of three `exceededCpu` (503) |

What follows from it: bcrypt cost grows with the rounds (about 2.5x per 2 rounds), so 10 rounds is a working
default on the free plan and needs no change. Pure-JS Argon2id is not viable there. PBKDF2 through Web Crypto is cheap
but the 100,000 iterations it is reported to be capped at on Workers are far below OWASP's 600,000, so it is not a
drop-in replacement. Argon2id as WASM was not measured. Each hash is single-threaded on the isolate, so a burst of
logins costs CPU time in proportion, not just latency.

---

## Integration testing with `@beechcms/testing`

The `@beechcms/testing` package provides an in-process integration harness designed to run against real Cloudflare D1 databases inside `@cloudflare/vitest-plugin`. It eliminates repository mocks while keeping tests fast and deterministic.

### Core Principles

1. **Real D1 Engine**: Runs against real SQLite/D1 in Cloudflare `workerd`. Foreign keys, triggers, constraints, and JSON functions behave identically to production.
2. **Minimal Fakes**: Only `IClock` and `ITokenService` are faked. All Hono middlewares, repository layers, and validation pipelines are executed for real.
3. **Automatic D1 Provisioning**: When seeds are passed, the harness automatically runs migrations, provisions the `_beech_seeds` registry, creates content tables/indices, and resets content between runs.

---

### `createTestHarness` Options & Return Values

```ts
import { createTestHarness } from '@beechcms/testing'

const harness = await createTestHarness({
  db: env.DB,                          // Real D1 binding from cloudflare:test
  createApp: (authProviders) => ...,   // Factory returning the Hono app under test
  seeds?: readonly Seed[],             // Custom seeds/sections (defaults to CANONICAL_SEEDS)
  users?: readonly CanonicalUser[],    // Custom test users (defaults to CANONICAL_USERS)
  nowMs?: number,                      // Initial frozen epoch ms (defaults to 2026-01-01)
  env?: Record<string, unknown>,       // Additional Cloudflare environment variables
})
```

The returned `TestHarness` object exposes:

| Property / Method | Description |
|---|---|
| `harness.asUser('admin' \| 'editor' \| 'viewer' \| CanonicalUser, options?)` | Returns an authenticated `TestClient` injecting `Authorization: Bearer <token>`, with a token carrying only `sub`, `email` and `name`. Authority comes from the users' RBAC assignments, provisioned at seed time: a user with `grantSuperAdmin: true` gets `SuperAdmin` at `*` (`admin` does, `editor` and `viewer` do not). Supports `{ ttlSeconds }`. |
| `harness.anonymous()` | Returns an unauthenticated `TestClient` for testing public endpoints and 401 unauthenticated access. |
| `harness.clock` | `FixedClock` instance with `.now()`, `.nowSeconds()`, `.advance(ms)`, and `.set(epochMs)` to test token expiry and time-based rules. |
| `harness.tokenService` | `FakeTokenService` for issuing or inspecting deterministic test tokens. |
| `harness.db` | Direct access to the `D1Database` instance for assertions or manual inserts. |

### Background work (`waitUntil`)

A harness client carries no `ExecutionContext`, so the app skips what depends on one, such as the public
read cache. Opt in per client with a `CollectingExecutionContext`, then call `settle()` before asserting:
it waits for everything handed to `waitUntil`, including work registered while it waits, and rejects if any
of it failed.

```ts
import { CollectingExecutionContext } from '@beechcms/testing'

const executionCtx = new CollectingExecutionContext()
const reader = harness.anonymous().withExecutionContext(executionCtx)

await reader.get('/api/v1/public/posts')
await executionCtx.settle()
```

The setting carries over to `withHeaders()`. With a context, the in-memory queue also runs its jobs in the
background, so settle before reading what a job wrote.

---

### Recipe 1: Testing a Custom Section (Seed)

To test a custom content type / section, pass your custom seed definition to `seeds`:

```ts
// apps/api/src/features/catalog/test/integration/products.integration.test.ts
import { describe, it, expect, beforeEach } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, field } from '@beechcms/core'
import { createTestHarness, UUID_V4_PATTERN, type TestHarness, type TestClient } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

// Define the custom section
const productsSeed = defineSeed({
  slug: 'products',
  name: 'Products',
  fields: {
    title: field.text().required(),
    sku: field.text().required(),
    price: field.number().required(),
  },
})

describe('Custom Section: Products (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [productsSeed], // Auto-provisions D1 tables & indexes for 'products'
      createApp: (authProviders) =>
        createBeechApp({
          seeds: [productsSeed],
          authProviders,
        }),
    })
    admin = await harness.asUser('admin')
  })

  it('creates and retrieves a product entry', async () => {
    const createRes = await admin.post('/api/content/products', {
      title: 'Ergonomic Keyboard',
      sku: 'KB-001',
      price: 120,
    })

    expect(createRes.status).toBe(201)
    const { id } = await createRes.json<{ id: string }>()
    expect(id).toMatch(UUID_V4_PATTERN)

    const getRes = await admin.get(`/api/content/products/${id}`)
    expect(getRes.status).toBe(200)
    const product = await getRes.json<{ title: string; price: number }>()
    expect(product.title).toBe('Ergonomic Keyboard')
    expect(product.price).toBe(120)
  })
})
```

---

### Recipe 2: Testing Lifecycle Hooks & Business Logic

Test `beforeCreate`, `beforeUpdate`, or other lifecycle hooks configured in `BeechConfig`:

```ts
// apps/api/src/features/orders/test/integration/orders-hook.integration.test.ts
import { describe, it, expect, beforeEach } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, field } from '@beechcms/core'
import { createTestHarness, type TestHarness, type TestClient } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'

const ordersSeed = defineSeed({
  slug: 'orders',
  name: 'Orders',
  fields: {
    amount: field.number().required(),
    status: field.text().default('pending'),
  },
})

describe('Orders Lifecycle Hooks', () => {
  let harness: TestHarness
  let client: TestClient

  beforeEach(async () => {
    harness = await createTestHarness({
      db: env.DB,
      seeds: [ordersSeed],
      createApp: (authProviders) =>
        createBeechApp({
          seeds: [ordersSeed],
          hooks: {
            beforeCreate: async ({ seedSlug, data }) => {
              if (seedSlug === 'orders' && (data.amount as number) <= 0) {
                throw new Error('Order amount must be greater than zero')
              }
            },
          },
          authProviders,
        }),
    })
    client = await harness.asUser('admin')
  })

  it('rejects order creation with negative amount via beforeCreate hook', async () => {
    const res = await client.post('/api/content/orders', { amount: -50 })
    expect(res.status).toBe(500)
    const body = await res.json<{ error?: string; message?: string }>()
    expect(JSON.stringify(body)).toContain('Order amount must be greater than zero')
  })
})
```

---

### Recipe 3: Testing Custom Routes & Authorization Roles

Verify developer-defined routes with RBAC roles (`admin`, `editor`, etc.) or public unauthenticated access:

```ts
// apps/api/src/features/custom-routes/test/integration/custom-routes.integration.test.ts
import { describe, it, expect, beforeEach } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'

describe('Custom developer routes', () => {
  let harness: TestHarness

  beforeEach(async () => {
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) =>
        createBeechApp({
          seeds: [],
          customRoutes: ({ publicRouter, protectedRouter }) => {
            publicRouter.get('/hello', (c) => c.json({ message: 'public' }))
            protectedRouter.get('/secret', (c) => {
              const user = c.get('user')
              return c.json({ message: `hello ${user?.name}` })
            })
          },
          authProviders,
        }),
    })
  })

  it('allows unauthenticated access to public routes', async () => {
    const anonymous = harness.anonymous()
    const res = await anonymous.get('/api/custom/hello')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ message: 'public' })
  })

  it('rejects unauthenticated access to protected routes', async () => {
    const anonymous = harness.anonymous()
    const res = await anonymous.get('/api/custom/secret')
    expect(res.status).toBe(401)
  })

  it('allows authenticated editor access to protected routes', async () => {
    const editor = await harness.asUser('editor')
    const res = await editor.get('/api/custom/secret')
    expect(res.status).toBe(200)
    const body = await res.json<{ message: string }>()
    expect(body.message).toContain('Editor')
  })
})
```

---

### Recipe 4: Testing Token Expiry & Time Manipulation with `FixedClock`

```ts
it('rejects requests when the JWT token has expired', async () => {
  // Issue a token valid for 60 seconds
  const client = await harness.asUser('admin', { ttlSeconds: 60 })

  const validRes = await client.get('/api/content/posts')
  expect(validRes.status).toBe(200)

  // Advance clock forward by 61 seconds
  harness.clock.advance(61 * 1000)

  const expiredRes = await client.get('/api/content/posts')
  expect(expiredRes.status).toBe(401)
})
```

