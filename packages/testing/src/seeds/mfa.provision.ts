// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { createMfaSecretCipher, generateTotpCode, totpStepAt } from '@beechcms/core'
import { TEST_MFA_ENCRYPTION_KEY } from '../env'

/** Fixed base32 secret (20 bytes). Never random: fixtures are deterministic (testing_conventions §7.7). */
export const TEST_MFA_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'

/** Fixed enrolment timestamp (unix seconds), so seeded rows carry no `Date.now()`. */
const SEEDED_ENROLMENT_AT = 1_700_000_000

/** Inserts an ACTIVE `user_mfa` row for `userId`, sealed with TEST_MFA_ENCRYPTION_KEY, replacing any existing row. */
export async function seedActiveMfaEnrolment(db: D1Database, userId: string): Promise<void> {
  const secretCiphertext = await createMfaSecretCipher(TEST_MFA_ENCRYPTION_KEY).encrypt(TEST_MFA_SECRET, userId)
  await db
    .prepare(
      `INSERT OR REPLACE INTO user_mfa (user_id, status, secret_ciphertext, last_used_step, created_at, activated_at)
       VALUES (?, 'active', ?, NULL, ?, ?)`
    )
    .bind(userId, secretCiphertext, SEEDED_ENROLMENT_AT, SEEDED_ENROLMENT_AT)
    .run()
}

/** The code for TEST_MFA_SECRET at `nowSeconds`, shifted by `stepOffset` 30-second steps. */
export function testTotpCode(nowSeconds: number, stepOffset = 0): Promise<string> {
  return generateTotpCode(TEST_MFA_SECRET, totpStepAt(nowSeconds) + stepOffset)
}
