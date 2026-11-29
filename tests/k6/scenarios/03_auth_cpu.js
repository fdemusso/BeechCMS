// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// POST /auth/login (bcryptjs, 10 rounds) and POST /auth/refresh under concurrent load.
//
// What this does NOT measure: Cloudflare's 10 ms CPU cap on the free plan. workerd does not
// enforce it, so a local run reports wall-clock latency only (a pass here is necessary, not
// sufficient). To see error 1101, run this scenario against a deployed Worker with PROFILE=smoke.

import { check, sleep } from 'k6'
import http from 'k6/http'
import { Trend } from 'k6/metrics'
import { ADMIN_EMAIL, ADMIN_PASSWORD, SLO, stages } from '../lib/config.js'
import { login, refresh } from '../lib/api.js'

const loginMs = new Trend('auth_login_ms', true)
const refreshMs = new Trend('auth_refresh_ms', true)
const wrongPasswordMs = new Trend('auth_wrong_password_ms', true)

// A wrong password is an expected 401, not a failed request.
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 299 }, 401))

export const options = {
  scenarios: {
    // bcrypt serialises on the worker's single thread: a quarter of the profile's VUs already saturate it.
    auth: { executor: 'ramping-vus', startVUs: 1, stages: stages(0.25), gracefulRampDown: '10s' },
  },
  thresholds: {
    http_req_failed: [`rate<${SLO.failedRate}`],
    auth_login_ms: ['p(95)<500', 'p(99)<1000'],
    auth_refresh_ms: ['p(95)<100'],
    auth_wrong_password_ms: ['p(95)<500'],
    'checks{kind:login}': ['rate>0.99'],
    'checks{kind:refresh}': ['rate>0.99'],
  },
}

export default function () {
  const ok = login(ADMIN_EMAIL, ADMIN_PASSWORD)
  loginMs.add(ok.timings.duration)
  check(ok, { 'login 200 with token': (r) => r.status === 200 && Boolean(r.json('token')) }, { kind: 'login' })

  const rotated = refresh()
  refreshMs.add(rotated.timings.duration)
  check(rotated, { 'refresh 200': (r) => r.status === 200 }, { kind: 'refresh' })

  // bcrypt.compare runs on the wrong-password path too: it must cost the same as a good login.
  const bad = login(ADMIN_EMAIL, 'definitely-not-the-password', 'POST /auth/login (wrong password)')
  wrongPasswordMs.add(bad.timings.duration)
  check(bad, { 'wrong password 401': (r) => r.status === 401 }, { kind: 'login' })

  sleep(0.5)
}
