// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { ApiError } from "@/lib/http/api-error"
import { SECURITY_PROBLEM_MESSAGES, securityProblem, securityProblemMessageKey, type SecurityProblem } from "./security-problems"

const GENERIC_KEY = "settings.security.twoFactor.errors.generic"

const problemError = (type: string) => new ApiError(403, { type: `https://beechcms.dev/problems/${type}` })

describe("securityProblemMessageKey", () => {
  const knownProblems = Object.entries(SECURITY_PROBLEM_MESSAGES) as Array<[SecurityProblem, string]>

  it.each(knownProblems)("maps the %s problem to its locale key", (type, key) => {
    const error = problemError(type)

    const result = securityProblemMessageKey(error)

    expect(result).toBe(key)
    expect(securityProblem(error)).toBe(type)
  })

  const unknownErrors: Array<[string, unknown]> = [
    ["an unknown problem type", problemError("something-else")],
    ["a prototype member posing as a type", problemError("constructor")],
    ["an ApiError without a type", new ApiError(500, { error: "boom" })],
    ["an ApiError without a body", new ApiError(502, null)],
    ["a network failure", new TypeError("Failed to fetch")],
    ["a non-error value", "mfa-invalid-code"],
  ]

  it.each(unknownErrors)("falls back to the generic message for %s", (_label, error) => {
    const result = securityProblemMessageKey(error)

    expect(result).toBe(GENERIC_KEY)
    expect(securityProblem(error)).toBeNull()
  })
})
