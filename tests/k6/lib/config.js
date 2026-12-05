// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// Shared settings for every k6 scenario. Values come from `tests/k6/run.mjs` through `-e`;
// the fallbacks let a scenario run by hand against a `pnpm beech dev` stack.

export const BASE_URL = __ENV.BASE_URL || 'http://localhost:8789'
export const PROFILE = __ENV.PROFILE || 'load'
export const SEED = __ENV.PERF_SEED || 'perfposts'
export const PUBLISHABLE_KEY = __ENV.PUBLISHABLE_KEY || 'beech_pk_dev'
export const SECRET_KEY = __ENV.SECRET_KEY || 'beech_sk_dev'
export const ADMIN_EMAIL = __ENV.ADMIN_EMAIL || 'perf-admin@beech.local'
export const ADMIN_PASSWORD = __ENV.ADMIN_PASSWORD || 'Perf-Admin-Passw0rd!'

/** SLO from RFC #430: p95 under 100 ms and under 1% failed requests. */
export const SLO = {
  p95Ms: Number(__ENV.SLO_P95_MS || 100),
  failedRate: Number(__ENV.SLO_FAILED_RATE || 0.01),
}

/**
 * Ramp shape per profile. `peak` is the VU ceiling of a scenario at full scale; a scenario that
 * is CPU-bound (bcrypt) or single-writer (D1) passes a smaller `scale` so "stress" stays meaningful.
 *
 * smoke  1-3 VU, ~1 min.      Sanity check of every route.
 * load   25 VU, ~4 min.       The profile sized for Cloudflare's free tier.
 * stress 200 VU, ~12 min.     Local only; never point this at a deployed Worker.
 */
const PROFILES = {
  smoke: { peak: 2, ramp: '10s', hold: '40s' },
  load: { peak: 25, ramp: '30s', hold: '3m' },
  stress: { peak: 200, ramp: '2m', hold: '8m' },
}

export function profile() {
  const shape = PROFILES[PROFILE]
  if (!shape) throw new Error(`Unknown PROFILE "${PROFILE}". Use one of: ${Object.keys(PROFILES).join(', ')}`)
  return shape
}

/** `ramping-vus` stages for the current profile: the VU ceiling times `scale`, never above `cap`. */
export function stages(scale = 1, cap = Infinity) {
  const { peak, ramp, hold } = profile()
  const target = Math.max(1, Math.min(cap, Math.round(peak * scale)))
  return [
    { duration: ramp, target },
    { duration: hold, target },
    { duration: '15s', target: 0 },
  ]
}

export function defaultThresholds(extra = {}) {
  return {
    http_req_failed: [`rate<${SLO.failedRate}`],
    http_req_duration: [`p(95)<${SLO.p95Ms}`],
    ...extra,
  }
}
