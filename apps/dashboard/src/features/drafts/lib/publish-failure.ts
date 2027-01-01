// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isApiError, problemCode } from "@/lib/http/api-error"

/** Why a draft was not published, by what the user can do about it. */
type PublishFailure =
  /** The entry changed since the draft was made: compare the two. */
  | { readonly kind: "conflict" }
  /** `count` required fields are empty: fill them in the editor. */
  | { readonly kind: "incomplete"; readonly count: number }
  | { readonly kind: "failed" }

export function publishFailure(error: unknown): PublishFailure {
  if (problemCode(error) === "draft-publish-conflict") return { kind: "conflict" }
  const fields = isApiError(error) && error.status === 400 ? error.data?.errors : undefined
  return fields?.length ? { kind: "incomplete", count: fields.length } : { kind: "failed" }
}
