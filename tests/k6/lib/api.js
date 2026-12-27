// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import http from 'k6/http'
import { BASE_URL, SEED, PUBLISHABLE_KEY, SECRET_KEY, ADMIN_EMAIL, ADMIN_PASSWORD } from './config.js'

const JSON_HEADERS = { 'Content-Type': 'application/json' }

function withTags(name, extra) {
  return { tags: { name, ...extra } }
}

export function login(email = ADMIN_EMAIL, password = ADMIN_PASSWORD, name = 'POST /auth/login') {
  return http.post(`${BASE_URL}/auth/login`, JSON.stringify({ email, password }), {
    headers: JSON_HEADERS,
    ...withTags(name),
  })
}

/** Second step of a sign-in with MFA: `challenge` comes from the password step. */
export function mfaVerify(challenge, code, name = 'POST /auth/mfa/verify') {
  return http.post(`${BASE_URL}/auth/mfa/verify`, JSON.stringify({ challenge, code }), {
    headers: JSON_HEADERS,
    ...withTags(name),
  })
}

/** Rotates the refresh cookie held in this VU's jar. */
export function refresh() {
  return http.post(`${BASE_URL}/auth/refresh`, null, withTags('POST /auth/refresh'))
}

export function bearer(token) {
  return { Authorization: `Bearer ${token}` }
}

export function publicList(query, name = 'GET /public/:seed') {
  return http.get(`${BASE_URL}/api/v1/public/${SEED}${query}`, {
    headers: { 'X-API-Key': PUBLISHABLE_KEY },
    ...withTags(name),
  })
}

/** Single entry by id (`?id=`), optionally projected with `fields`. */
export function publicEntry(id, extra = '', name = 'GET /public/:seed?id') {
  return publicList(`?id=${encodeURIComponent(id)}${extra}`, name)
}

export function publicSchema() {
  return http.get(`${BASE_URL}/api/v1/public/${SEED}/schema`, {
    headers: { 'X-API-Key': PUBLISHABLE_KEY },
    ...withTags('GET /public/:seed/schema'),
  })
}

export function publicAdd(data, idempotencyKey) {
  return http.post(`${BASE_URL}/api/v1/public/${SEED}/add`, JSON.stringify({ data }), {
    headers: { ...JSON_HEADERS, 'X-API-Key': SECRET_KEY, 'Idempotency-Key': idempotencyKey },
    ...withTags('POST /public/:seed/add'),
  })
}

export function contentCreate(token, data) {
  return http.post(`${BASE_URL}/api/content/${SEED}`, JSON.stringify(data), {
    headers: { ...JSON_HEADERS, ...bearer(token) },
    ...withTags('POST /api/content/:seed'),
  })
}

export function contentList(token, query = '') {
  return http.get(`${BASE_URL}/api/content/${SEED}${query}`, {
    headers: bearer(token),
    ...withTags('GET /api/content/:seed'),
  })
}

/** One login for the whole run, shared by every VU through k6's `setup()` return value. */
export function adminToken() {
  const res = login(ADMIN_EMAIL, ADMIN_PASSWORD, 'setup login')
  if (res.status !== 200) {
    throw new Error(`setup login failed (${res.status}): ${res.body}. Run through tests/k6/run.mjs so the admin is provisioned.`)
  }
  return res.json('token')
}

/** Deterministic-looking payload that satisfies the perf seed's required fields. */
export function postPayload(tag) {
  return {
    title: `perf ${tag}`,
    body: `<p>load test entry ${tag}</p>`,
    view_count: Math.floor(Math.random() * 1000),
    priority: [Math.random() < 0.5 ? 'low' : 'high'],
  }
}
