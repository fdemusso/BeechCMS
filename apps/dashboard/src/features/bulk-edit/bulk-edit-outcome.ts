// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { BulkUpdateResult } from "@/features/content-management"
import { isApiError } from "@/lib/http/api-error"

/**
 * How a bulk edit ended.
 * - `done`: the server answered, entry by entry.
 * - `refused`: the server rejected the request before writing anything; `reasons` is empty when it gave none.
 * - `unknown`: no answer (timeout, network) or a server error, so any number of entries may have been written.
 */
export type BulkEditOutcome =
  | ({ kind: "done" } & Pick<BulkUpdateResult, "updated" | "failed">)
  | { kind: "refused"; reasons: string[] }
  | { kind: "unknown" }

export function outcomeOfError(error: unknown): BulkEditOutcome {
  if (!isApiError(error) || error.status >= 500) return { kind: "unknown" }

  const messages = (error.data?.errors ?? []).flatMap(({ message }) => (message ? [message] : []))
  if (messages.length > 0) return { kind: "refused", reasons: [...new Set(messages)] }
  return { kind: "refused", reasons: error.data?.detail ? [error.data.detail] : [] }
}
