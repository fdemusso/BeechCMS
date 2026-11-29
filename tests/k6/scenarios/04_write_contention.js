// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// Concurrent writes against the single writer of SQLite/D1. Two entry points, run side by side:
//   - authenticated POST /api/content/:seed   (validation + type table + draft mirror + event log)
//   - public POST /api/v1/public/:seed/add    (secret-key write with an Idempotency-Key)
// The signal is the 5xx count and the latency tail as VUs climb, not the mean.

import { check } from 'k6'
import { Counter, Trend } from 'k6/metrics'
import { SLO, stages } from '../lib/config.js'
import { adminToken, contentCreate, postPayload, publicAdd } from '../lib/api.js'

const writeMs = new Trend('write_ms', true)
const serverErrors = new Counter('write_5xx')

export const options = {
  scenarios: {
    // The issue sizes this at 10-30 simultaneous writers, so the VU ceilings are capped at 20 + 10 whatever the profile.
    content_write: { executor: 'ramping-vus', exec: 'contentWrite', startVUs: 1, stages: stages(1, 20), gracefulRampDown: '10s' },
    public_write: { executor: 'ramping-vus', exec: 'publicWrite', startVUs: 1, stages: stages(1, 10), gracefulRampDown: '10s' },
  },
  thresholds: {
    http_req_failed: [`rate<${SLO.failedRate}`],
    write_5xx: ['count==0'],
    write_ms: ['p(95)<250', 'p(99)<750'],
  },
}

export function setup() {
  return { token: adminToken() }
}

function record(res, okStatus) {
  writeMs.add(res.timings.duration)
  if (res.status >= 500) serverErrors.add(1)
  check(res, { [`write ${okStatus}`]: (r) => r.status === okStatus })
}

export function contentWrite(data) {
  record(contentCreate(data.token, postPayload(`c-${__VU}-${__ITER}`)), 201)
}

export function publicWrite() {
  const key = `perf-${__VU}-${__ITER}-${Date.now()}`
  record(publicAdd(postPayload(`p-${__VU}-${__ITER}`), key), 201)
}
