// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// Rate limiters must refuse with 429 + Retry-After, and the refusal must stay cheap and local:
// no 5xx, and other routes keep answering while one client is being throttled.
//
// Needs the limiters ON. `run.mjs` starts the Worker without DISABLE_RATE_LIMITS for this
// scenario; against a stack started elsewhere, make sure that variable is not set.
//
// The second step of an MFA sign-in is flooded with wrong codes on a real challenge: only five may be
// checked (the account's budget), and once throttled the right code is refused too.

import http from 'k6/http'
import { check } from 'k6'
import { Counter } from 'k6/metrics'
import { BASE_URL, PUBLISHABLE_KEY } from '../lib/config.js'
import { login, mfaVerify, publicList } from '../lib/api.js'
import { mfaUsers } from '../lib/mfa-users.js'
import { assertTotpVectors, codeAt, currentStep, wrongCode } from '../lib/totp.js'

http.setResponseCallback(http.expectedStatuses({ min: 200, max: 299 }, 401, 429))

const throttled = new Counter('throttled_429')
const mfaThrottled = new Counter('mfa_throttled_429')
const mfaGuessesChecked = new Counter('mfa_guesses_checked')

export const options = {
  scenarios: {
    login_flood: { executor: 'constant-arrival-rate', exec: 'loginFlood', rate: 20, timeUnit: '1s', duration: '20s', preAllocatedVUs: 10, maxVUs: 30 },
    read_flood: { executor: 'constant-arrival-rate', exec: 'readFlood', rate: 4, timeUnit: '1s', duration: '40s', preAllocatedVUs: 5, maxVUs: 40 },
    mfa_flood: { executor: 'constant-arrival-rate', exec: 'mfaFlood', rate: 5, timeUnit: '1s', duration: '10s', preAllocatedVUs: 5, maxVUs: 20 },
  },
  thresholds: {
    // Nothing the limiters do may turn into a server error.
    http_req_failed: ['rate==0'],
    'checks{kind:retry-after}': ['rate==1'],
    // The login flood must actually have been throttled, or the limiter is not wired.
    throttled_429: ['count>0'],
    // The verify step has its own limiters: they must trip, and no more than five codes may be compared.
    mfa_throttled_429: ['count>0'],
    mfa_guesses_checked: ['count<=5'],
    'checks{kind:mfa}': ['rate==1'],
    'checks{kind:health}': ['rate==1'],
  },
}

export function setup() {
  assertTotpVectors()
  const user = mfaUsers[0]
  const res = login(user.email, user.password, 'setup login (mfa)')
  if (res.status !== 200 || !res.json('challenge')) throw new Error(`setup MFA login failed (${res.status}): ${res.body}`)
  return { challenge: res.json('challenge'), secret: user.secret }
}

export function mfaFlood({ challenge, secret }) {
  const res = mfaVerify(challenge, wrongCode(secret), 'POST /auth/mfa/verify (flood)')
  check(res, { 'mfa verify answered 401 or 429': (r) => r.status === 401 || r.status === 429 }, { kind: 'mfa' })
  if (res.status === 401) mfaGuessesChecked.add(1)
  if (res.status === 429) {
    mfaThrottled.add(1)
    check(res, { 'has Retry-After': (r) => Number(r.headers['Retry-After']) > 0 }, { kind: 'retry-after' })
  }
}

export function loginFlood() {
  const res = login('rate-limit-target@beech.local', 'wrong-password')
  check(res, { 'login answered 401 or 429': (r) => r.status === 401 || r.status === 429 })
  if (res.status === 429) {
    throttled.add(1)
    check(res, { 'has Retry-After': (r) => Number(r.headers['Retry-After']) > 0 }, { kind: 'retry-after' })
  }
}

export function readFlood() {
  const res = publicList('?limit=5', 'GET /public/:seed (flood)')
  check(res, { 'read answered 200 or 429': (r) => r.status === 200 || r.status === 429 })
  if (res.status === 429) {
    throttled.add(1)
    check(res, { 'has Retry-After': (r) => Number(r.headers['Retry-After']) > 0 }, { kind: 'retry-after' })
  }
}

// A throttled client must not take the rest of the API down: health comes from another route.
export function teardown({ challenge, secret }) {
  const throttledUser = mfaVerify(challenge, codeAt(secret, currentStep()), 'POST /auth/mfa/verify (right code, throttled)')
  check(throttledUser, { 'right code refused while throttled': (r) => r.status === 429 }, { kind: 'mfa' })

  const res = http.get(`${BASE_URL}/api/v1/public/health`, { headers: { 'X-API-Key': PUBLISHABLE_KEY } })
  check(res, { 'worker still healthy after the flood': (r) => r.status === 200 }, { kind: 'health' })
}
