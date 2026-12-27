// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// Sign-in with a second factor: POST /auth/login (bcrypt) answers with a challenge, POST /auth/mfa/verify
// trades it and a TOTP code for the session (AES-GCM decrypt of the secret, three HMAC-SHA1, D1 writes).
// Each iteration also sends one wrong code on the same challenge before the right one, as a mistyped code
// does: the success that follows resets the account's attempt window, so nobody gets locked.
//
// A TOTP code works once per account per 30 s step. Every VU therefore rotates over its own accounts and
// never repeats a step on one of them; otherwise the run would measure replay refusals, not sign-ins.
//
// As in 03, workerd does not enforce the 10 ms CPU cap: run it against a deployed Worker to see error 1102.

import exec from 'k6/execution'
import http from 'k6/http'
import { check, sleep } from 'k6'
import { Rate, Trend } from 'k6/metrics'
import { SLO, stages } from '../lib/config.js'
import { login, mfaVerify } from '../lib/api.js'
import { mfaUsers } from '../lib/mfa-users.js'
import { assertTotpVectors, codeAt, currentStep, wrongCode } from '../lib/totp.js'

/** With `sleep(1)` per iteration, an account comes round again after more than 30 s. */
const USERS_PER_VU = 30

/** Both steps of a successful sign-in, added up. */
const loginMs = new Trend('mfa_login_ms', true)
/** The second step alone: what MFA adds on top of the password login 03 measures. */
const verifyMs = new Trend('mfa_verify_ms', true)
const wrongCodeMs = new Trend('mfa_wrong_code_ms', true)
const loginServerErrors = new Rate('mfa_login_5xx')
const wrongCodeServerErrors = new Rate('mfa_wrong_code_5xx')

// A wrong code is an expected 401, not a failed request.
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 299 }, 401))

export const options = {
  scenarios: {
    // Same ceiling as 03 (bcrypt on one thread), and never more VUs than the enrolled accounts cover.
    mfa: { executor: 'ramping-vus', startVUs: 1, stages: stages(0.25, Math.floor(mfaUsers.length / USERS_PER_VU)), gracefulRampDown: '10s' },
  },
  thresholds: {
    http_req_failed: [`rate<${SLO.failedRate}`],
    // About 1.5x the p95 of two `load` runs (docs/testing.md), where 6 VUs queue behind bcrypt on the single
    // thread: that wait, not the TOTP check (p95 under 50 ms with 1 VU), is most of what the verify steps show.
    mfa_login_ms: ['p(95)<1000', 'p(99)<1200'],
    mfa_verify_ms: ['p(95)<300'],
    mfa_wrong_code_ms: ['p(95)<650'],
    mfa_login_5xx: [`rate<${SLO.failedRate}`],
    mfa_wrong_code_5xx: [`rate<${SLO.failedRate}`],
    'checks{kind:login}': ['rate>0.99'],
    'checks{kind:wrong-code}': ['rate>0.99'],
  },
}

export function setup() {
  assertTotpVectors()
}

/** The last step this VU spent on each account. */
const spentSteps = {}

/** The current step, or the next one the API already accepts when the current one is spent. */
function freshStep(email) {
  const spent = spentSteps[email] ?? 0
  while (spent > currentStep()) sleep(1)
  return Math.max(currentStep(), spent + 1)
}

export default function () {
  const first = (exec.vu.idInTest - 1) * USERS_PER_VU
  const user = mfaUsers[first + (exec.vu.iterationInScenario % USERS_PER_VU)]

  const password = login(user.email, user.password, 'POST /auth/login (mfa)')
  loginServerErrors.add(password.status >= 500)
  const challenged = check(password, { 'password step answers a challenge': (r) => r.status === 200 && Boolean(r.json('challenge')) }, { kind: 'login' })
  if (!challenged) return sleep(1)
  const challenge = password.json('challenge')

  const refused = mfaVerify(challenge, wrongCode(user.secret), 'POST /auth/mfa/verify (wrong code)')
  wrongCodeMs.add(refused.timings.duration)
  wrongCodeServerErrors.add(refused.status >= 500)
  check(refused, { 'wrong code 401': (r) => r.status === 401 }, { kind: 'wrong-code' })

  const step = freshStep(user.email)
  const session = mfaVerify(challenge, codeAt(user.secret, step))
  spentSteps[user.email] = step
  loginServerErrors.add(session.status >= 500)
  verifyMs.add(session.timings.duration)
  loginMs.add(password.timings.duration + session.timings.duration)
  check(session, { 'verify 200 with token': (r) => r.status === 200 && Boolean(r.json('token')) }, { kind: 'login' })

  sleep(1)
}
