// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// Breakpoint test of the public read API, as a site built on Beech would use it.
//
// Open model: each step fixes how many visits arrive per second, whether or not the server keeps
// up (k6 `constant-arrival-rate`), and steps climb until one of them crosses the limits. A closed
// model (fixed VUs) would slow down together with the server and hide where it gives way.
//
// One iteration is one page view of a content site: the home list, a category list, two articles
// (80% of article reads go to the 20 most popular entries, the rest are spread over the table).
// So one visit is 4 requests; visits/s x 4 = requests/s.
//
// Each step is tagged `step`, and has its own thresholds: the first step with a red mark is where
// Beech stops meeting the limits. Nothing aborts, so the run always reaches the top step.
//
// Request budget: Cloudflare's free plan allows 100,000 Worker requests a day. `smoke` and `load`
// stay well below it; `stress` is meant for the local Worker. See `stepRates` before changing it.

import http from 'k6/http'
import { check, sleep } from 'k6'
import { Counter } from 'k6/metrics'
import { PROFILE, SLO } from '../lib/config.js'
import { publicEntry, publicList } from '../lib/api.js'

// Visits per second per step, and how long each lasts.
const STEPS = {
  smoke: { rates: [1, 2], seconds: 10 },
  load: { rates: [2, 5, 10, 20, 40], seconds: 30 },
  stress: { rates: [5, 10, 20, 40, 80, 120, 160, 240], seconds: 30 },
}

// A step is "over the limit" past this p95 or error rate. Wider than the 100 ms of the other
// scenarios: a visitor's own network is part of what k6 measures when it runs against a deployed Worker.
const STEP_P95_MS = Number(__ENV.STEP_P95_MS || 300)

// STEP_RATES="40,80,120" and STEP_SECONDS=20 replace the profile's steps, to probe higher without the lower ones.
const shape = __ENV.STEP_RATES
  ? { rates: __ENV.STEP_RATES.split(',').map(Number), seconds: Number(__ENV.STEP_SECONDS || 30) }
  : STEPS[PROFILE]
if (!shape) throw new Error(`Unknown PROFILE "${PROFILE}". Use one of: ${Object.keys(STEPS).join(', ')}`)

const failedVisits = new Counter('failed_visits')
// Why a request failed: status 0 is a timeout or a dropped connection, the rest are HTTP codes.
const statusCount = {
  s0: new Counter('status_0_network'),
  s429: new Counter('status_429'),
  s5xx: new Counter('status_5xx'),
  other: new Counter('status_other_non2xx'),
}
let sampled = 0

// Treated as ok: 2xx/3xx only. A 429/5xx/1xxx edge error is exactly what this test looks for.
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }))

const scenarios = {}
const thresholds = { dropped_iterations: ['count<1'] }

// A site that is live has a warm cache; a cold one sends every first request to D1 at once and
// measures the stampede instead of the steady state. The warm-up has no thresholds and is not a step.
// STEP_WARMUP=0 turns it off (the uncached path of workers.dev or the local Worker, where nothing is cached anyway).
const warmupSeconds = Number(__ENV.STEP_WARMUP ?? 30)
const offset = warmupSeconds > 0 ? warmupSeconds + 10 : 0
if (warmupSeconds > 0) {
  scenarios.warmup = {
    executor: 'constant-arrival-rate',
    rate: 10,
    timeUnit: '1s',
    duration: `${warmupSeconds}s`,
    preAllocatedVUs: 20,
    maxVUs: 100,
    tags: { step: 'warmup' },
  }
}

shape.rates.forEach((rate, index) => {
  const step = `r${rate}`
  scenarios[step] = {
    executor: 'constant-arrival-rate',
    rate,
    timeUnit: '1s',
    duration: `${shape.seconds}s`,
    startTime: `${offset + index * (shape.seconds + 5)}s`, // 5 s of quiet between steps so one does not queue into the next
    preAllocatedVUs: Math.max(5, rate * 2),
    maxVUs: Math.max(50, rate * 10),
    tags: { step },
  }
  thresholds[`http_req_duration{step:${step}}`] = [`p(95)<${STEP_P95_MS}`]
  thresholds[`http_req_failed{step:${step}}`] = [`rate<${SLO.failedRate}`]
})

export const options = { scenarios, thresholds }

export function setup() {
  const ids = []
  for (let page = 1; page <= 5; page++) {
    const res = publicList(`?limit=100&page=${page}&fields=id&orderBy=view_count&orderDir=desc`, 'setup list')
    if (res.status !== 200) break
    const rows = res.json('data') || []
    for (const row of rows) ids.push(row.id)
    if (rows.length < 100) break
  }
  if (ids.length === 0) throw new Error('setup found no rows to read. Provision the seed first (tests/k6/run.mjs --provision).')
  return { ids }
}

function pickId(ids) {
  const popular = Math.min(20, ids.length)
  const pool = Math.random() < 0.8 ? popular : ids.length
  return ids[Math.floor(Math.random() * pool)]
}

export default function (data) {
  const category = Math.random() < 0.5 ? 'low' : 'high'
  const filter = encodeURIComponent(JSON.stringify({ logic: 'AND', where: [{ field: 'priority', op: 'has_tag', value: category }] }))
  const responses = [
    publicList('?limit=10&orderBy=view_count&orderDir=desc', 'visit: home'),
    publicList(`?limit=20&page=${1 + Math.floor(Math.random() * 5)}&filter=${filter}`, 'visit: category'),
    publicEntry(pickId(data.ids), '', 'visit: article'),
    publicEntry(pickId(data.ids), '', 'visit: article'),
  ]
  for (const r of responses) {
    if (r.status >= 200 && r.status < 400) continue
    if (r.status === 0) statusCount.s0.add(1)
    else if (r.status === 429) statusCount.s429.add(1)
    else if (r.status >= 500) statusCount.s5xx.add(1)
    else statusCount.other.add(1)
    if (__VU <= 2 && sampled++ < 2) console.warn(`non-2xx sample: ${r.status} ${r.error_code || ''} ${String(r.body).slice(0, 600)}`)
  }
  const ok = check(responses, { 'visit: every request 200': (all) => all.every((r) => r.status === 200) })
  if (!ok) failedVisits.add(1)
  sleep(0) // arrival rate, not think time, paces the load
}
