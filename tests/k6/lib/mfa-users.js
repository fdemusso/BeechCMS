// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { SharedArray } from 'k6/data'

// Written by `run.mjs` when it enrols the accounts. `../` leads to tests/k6 from `lib/` and from `scenarios/`
// alike, whichever of the two k6 resolves a relative `open()` against.
export const mfaUsers = new SharedArray('mfa users', () => JSON.parse(open('../.wrangler-perf/mfa-users.json')))
