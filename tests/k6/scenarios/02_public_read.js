// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// GET /api/v1/public/:seed under load. Each variant exercises a different query path of the
// Botanical Engine and gets its own latency trend, so a regression points at one path.
//
// Edge cache: identical URLs may be answered from `caches.default`. "warm" hits one fixed URL on
// purpose (cache-hit cost); the other variants vary page/search so they reach D1 every time.

import http from 'k6/http'
import { check, group, sleep } from 'k6'
import { Trend } from 'k6/metrics'
import { stages, defaultThresholds } from '../lib/config.js'
import { publicEntry, publicList, publicSchema } from '../lib/api.js'

const latency = {
  warm: new Trend('read_warm_ms', true),
  paginated: new Trend('read_paginated_ms', true),
  filtered: new Trend('read_filtered_ms', true),
  sorted: new Trend('read_sorted_ms', true),
  search: new Trend('read_search_ms', true),
  relations: new Trend('read_relations_ms', true),
  single: new Trend('read_single_ms', true),
  fields: new Trend('read_fields_ms', true),
  schema: new Trend('read_schema_ms', true),
  notFound: new Trend('read_not_found_ms', true),
}

// The unknown-id probe answers 404 on purpose; it must not count as a failed request.
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }, 404))

export const options = {
  scenarios: {
    public_read: { executor: 'ramping-vus', startVUs: 1, stages: stages(), gracefulRampDown: '10s' },
  },
  thresholds: defaultThresholds({
    // Same bound as the uncached paths: workerd gives no visible edge-cache speedup, so a tighter one only measures noise.
    read_warm_ms: ['p(95)<100'],
    read_paginated_ms: ['p(95)<100'],
    read_filtered_ms: ['p(95)<100'],
    read_sorted_ms: ['p(95)<100'],
    read_search_ms: ['p(95)<150'],
    read_relations_ms: ['p(95)<150'],
    read_single_ms: ['p(95)<75'],
    read_fields_ms: ['p(95)<100'],
    read_schema_ms: ['p(95)<75'],
    read_not_found_ms: ['p(95)<75'],
  }),
}

/** Ids of real rows, so single-entry reads hit existing data spread over the table. */
export function setup() {
  const ids = []
  for (let page = 1; page <= 5; page++) {
    const res = publicList(`?limit=100&page=${page}&fields=id`, 'setup list')
    if (res.status !== 200) break
    const rows = res.json('data') || []
    for (const row of rows) ids.push(row.id)
    if (rows.length < 100) break
  }
  if (ids.length === 0) throw new Error('setup found no rows to read. Run through tests/k6/run.mjs so the seed is provisioned.')
  return { ids }
}

function timed(trend, query) {
  const res = publicList(query)
  trend.add(res.timings.duration)
  check(res, {
    'status 200': (r) => r.status === 200,
    // Informational, like the header check in 06: how it is cached downstream, not a latency gate.
    'Cache-Control public': (r) => String(r.headers['Cache-Control']).includes('public'),
  })
  return res
}

function filterParam(where, logic = 'AND') {
  return `filter=${encodeURIComponent(JSON.stringify({ logic, where }))}`
}

export default function (data) {
  const page = 1 + Math.floor(Math.random() * 20)
  const id = data.ids[Math.floor(Math.random() * data.ids.length)]

  group('warm: fixed URL', () => {
    timed(latency.warm, '?limit=20&page=1')
  })

  group('pagination', () => {
    timed(latency.paginated, `?limit=${[10, 25, 50, 100][page % 4]}&page=${page}`)
  })

  group('filter', () => {
    const priority = Math.random() < 0.5 ? 'low' : 'high'
    timed(latency.filtered, `?limit=20&${filterParam([{ field: 'priority', op: 'has_tag', value: priority }])}`)
    timed(latency.filtered, `?limit=20&${filterParam([{ field: 'view_count', op: 'gte', value: Math.floor(Math.random() * 900) }])}`)
  })

  group('sort', () => {
    timed(latency.sorted, `?limit=20&page=${page}&orderBy=view_count&orderDir=${page % 2 ? 'asc' : 'desc'}`)
  })

  group('search', () => {
    timed(latency.search, `?limit=20&search=${encodeURIComponent(`perf ${Math.floor(Math.random() * 1000)}`)}`)
  })

  group('relations', () => {
    timed(latency.relations, `?limit=20&page=${page}&include=author_id`)
  })

  group('single entry', () => {
    const res = publicEntry(id)
    latency.single.add(res.timings.duration)
    check(res, { 'entry 200': (r) => r.status === 200, 'entry matches id': (r) => r.json('data.id') === id })
  })

  group('fields projection', () => {
    timed(latency.fields, `?limit=20&page=${page}&fields=id,title`)
  })

  group('schema', () => {
    const res = publicSchema()
    latency.schema.add(res.timings.duration)
    check(res, { 'schema 200': (r) => r.status === 200 })
  })

  group('unknown id', () => {
    const res = publicEntry(`missing-${__VU}-${__ITER}`)
    latency.notFound.add(res.timings.duration)
    check(res, { 'entry 404': (r) => r.status === 404 })
  })

  sleep(Math.random() * 0.5)
}
