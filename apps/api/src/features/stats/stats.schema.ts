// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { z } from 'zod'

/** Query of `GET /stats/recent-activity`: an optional seed slug to scope the feed. */
export const recentActivityQuerySchema = z.object({
  slug: z.string().optional(),
})
