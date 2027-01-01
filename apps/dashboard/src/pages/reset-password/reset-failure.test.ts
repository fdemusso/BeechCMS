// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { ApiError } from "@/lib/http/api-error"
import { describeResetFailure } from "./reset-failure"

describe("describeResetFailure", () => {
  it.each([
    ["400 mfa_required", new ApiError(400, { code: "mfa_required" }), { messageKey: "resetPassword.mfa.required", needsCode: true }],
    ["400 mfa_invalid", new ApiError(400, { code: "mfa_invalid" }), { messageKey: "resetPassword.mfa.invalid", clearCode: true }],
    ["any other 400", new ApiError(400, null), { messageKey: "resetPassword.invalidToken" }],
    ["429", new ApiError(429, null), { messageKey: "resetPassword.mfa.tooManyAttempts" }],
    ["503 mfa_unavailable", new ApiError(503, { code: "mfa_unavailable" }), { messageKey: "resetPassword.mfa.unavailable" }],
    ["any other 503", new ApiError(503, null), { messageKey: "resetPassword.generic.error" }],
    ["a network failure", new TypeError("Failed to fetch"), { messageKey: "resetPassword.generic.error" }],
  ])("%s has its own message and effect on the form", (_case, error, expected) => {
    const failure = describeResetFailure(error)

    expect(failure).toEqual(expected)
  })
})
