// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// GET /api/v1/public/:seed under load. Each variant exercises a different query path of the
// Botanical Engine and gets its own latency trend, so a regression points at one path.
//
// Edge cache: identical URLs may be answered from `caches.default`. "warm" hits one fixed URL on
// purpose (cache-hit cost); the other variants vary page/search so they reach D1 every time.

import { check, group, sleep } from 'k6'
import { Trend } from 'k6/metrics'
import { stages, defaultThresholds } from '../lib/config.js'
import { publicList } from '../lib/api.js'

const latency = {
  warm: new Trend('read_warm_ms', true),
  paginated: new Trend('read_paginated_ms', true),
  filtered: new Trend('read_filtered_ms', true),
  sorted: new Trend('read_sorted_ms', true),
  search: new Trend('read_search_ms', true),
  relations: new Trend('read_relations_ms', true),
}

export const options = {
  scenarios: {
    public_read: { executor: 'ramping-vus', startVUs: 1, stages: stages(), gracefulRampDown: '10s' },
  },
  thresholds: defaultThresholds({
    read_warm_ms: ['p(95)<50'],
    read_paginated_ms: ['p(95)<100'],
    read_filtered_ms: ['p(95)<100'],
    read_sorted_ms: ['p(95)<100'],
    read_search_ms: ['p(95)<150'],
    read_relations_ms: ['p(95)<150'],
  }),
}

function timed(trend, query) {
  const res = publicList(query)
  trend.add(res.timings.duration)
  check(res, { 'status 200': (r) => r.status === 200 })
  return res
}

function filterParam(where, logic = 'AND') {
  return `filter=${encodeURIComponent(JSON.stringify({ logic, where }))}`
}

export default function () {
  const page = 1 + Math.floor(Math.random() * 20)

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

  sleep(Math.random() * 0.5)
}
