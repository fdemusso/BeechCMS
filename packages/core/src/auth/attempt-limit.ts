// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/** A fixed window of at most `maxAttempts` attempts per `windowSeconds`, stored durably and shared by every isolate. */
export interface AttemptLimit {
  maxAttempts: number
  windowSeconds: number
}
