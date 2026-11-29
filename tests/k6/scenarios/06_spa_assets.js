// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// Workers Assets: the dashboard shell and the SPA fallback for deep /admin/* routes. Needs the
// dashboard built (`pnpm --filter @beechcms/dashboard build`), because wrangler serves ../dashboard/dist.

import http from 'k6/http'
import { check, sleep } from 'k6'
import { BASE_URL, stages, defaultThresholds } from '../lib/config.js'

const ROUTES = ['/admin/', '/admin/login', '/admin/content/perfposts', '/admin/settings/security', '/admin/a/b/c/not-a-route']

export const options = {
  scenarios: {
    spa: { executor: 'ramping-vus', startVUs: 1, stages: stages(), gracefulRampDown: '10s' },
  },
  thresholds: defaultThresholds(),
}

// '/admin/' is a real file in dist/, so Workers Assets answers it before the Worker runs and the
// security headers the Worker injects never reach it. The check below reports that (about 1 in 5
// requests); it is deliberately not a threshold, so the scenario stays a latency gate.
export default function () {
  const route = ROUTES[Math.floor(Math.random() * ROUTES.length)]
  const res = http.get(`${BASE_URL}${route}`, { tags: { name: 'GET /admin/*' } })
  check(res, {
    'status 200': (r) => r.status === 200,
    'serves HTML': (r) => String(r.headers['Content-Type']).includes('text/html'),
    'sets X-Content-Type-Options': (r) => r.headers['X-Content-Type-Options'] === 'nosniff',
  })
  sleep(0.2)
}
