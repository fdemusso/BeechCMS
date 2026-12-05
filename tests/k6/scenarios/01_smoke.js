// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// Sanity pass over every surface the other scenarios load. Run it first: if this fails, the
// numbers from the heavier scenarios mean nothing.

import http from 'k6/http'
import { check, sleep } from 'k6'
import { BASE_URL } from '../lib/config.js'
import { adminToken, bearer, contentList, publicList } from '../lib/api.js'

export const options = {
  vus: 2,
  duration: '30s',
  thresholds: {
    checks: ['rate==1'],
    http_req_failed: ['rate<0.01'],
  },
}

export function setup() {
  return { token: adminToken() }
}

export default function (data) {
  const health = http.get(`${BASE_URL}/api/v1/public/health`, { tags: { name: 'GET /public/health' } })
  check(health, { 'public health 200': (r) => r.status === 200 })

  const trap = http.get(`${BASE_URL}/api/v1/public/timetrap/token`, { tags: { name: 'GET /public/timetrap/token' } })
  check(trap, { 'time-trap token issued': (r) => r.status === 200 && Boolean(r.json('token')) })

  const list = publicList('?limit=10&page=1')
  check(list, {
    'public list 200': (r) => r.status === 200,
    'public list has rows': (r) => r.json('data').length > 0,
  })

  const authed = contentList(data.token, '?limit=10')
  check(authed, { 'authenticated list 200': (r) => r.status === 200 })

  const seeds = http.get(`${BASE_URL}/api/seeds`, { headers: bearer(data.token), tags: { name: 'GET /api/seeds' } })
  check(seeds, { 'seeds 200': (r) => r.status === 200 })

  const spa = http.get(`${BASE_URL}/admin/some/deep/route`, { tags: { name: 'GET /admin/*' } })
  check(spa, {
    'SPA fallback serves index.html': (r) => r.status === 200 && String(r.headers['Content-Type']).includes('text/html'),
  })

  sleep(1)
}
