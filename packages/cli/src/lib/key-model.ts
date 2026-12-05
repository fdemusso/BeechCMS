// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/** Local Public API keys. The same values as the scaffolder (`bin/template.mjs`) and the docs. */
export const DEV_PUBLISHABLE_KEY = 'beech_pk_dev'
export const DEV_SECRET_KEY = 'beech_sk_dev'

/** Key names 0.10.x scaffolds wrote in `wrangler.jsonc` vars; the runtime no longer reads them. */
export const LEGACY_KEY_VARS = ['PUBLIC_READ_API_KEY', 'PUBLIC_WRITE_API_KEY'] as const

/** Secrets 0.10.x committed in `wrangler.jsonc` vars; `keys:migrate` moves them to `.dev.vars` with fresh values. */
export const EXPOSED_SECRET_VARS = ['JWT_SECRET', 'PUBLIC_TIME_TRAP_SECRET'] as const

/** Secrets production must hold after the migration, in the order they are printed. Never a GENERATED_ENCRYPTION_KEYS entry. */
export const MIGRATED_PRODUCTION_SECRETS = ['JWT_SECRET', 'BEECH_SECRET_KEY', 'PUBLIC_TIME_TRAP_SECRET'] as const

/** A random key `init` writes to `.dev.vars` when absent or blank, and never overwrites. */
export interface GeneratedDevVarsKey {
  readonly name: string
  /** The `#` comment line written above the entry when it is appended. */
  readonly comment: string
}

/** Encryption keys generated per project. Changing one makes stored data unreadable, so they are never rotated or migrated. */
export const GENERATED_ENCRYPTION_KEYS: readonly GeneratedDevVarsKey[] = [
  { name: 'PRIVACY_MASTER_KEY', comment: '# Master key for protected fields (AES-GCM + blind index). Do NOT change once data is stored.' },
  { name: 'MFA_ENCRYPTION_KEY', comment: '# Encrypts two-factor (TOTP) secrets. Do NOT change once a user has enrolled.' },
]

/** Names from LEGACY_KEY_VARS then EXPOSED_SECRET_VARS that are own keys of `vars`, in that order. */
export function legacyVarNames(vars: Record<string, unknown>): string[] {
  return [...LEGACY_KEY_VARS, ...EXPOSED_SECRET_VARS].filter((name) => Object.prototype.hasOwnProperty.call(vars, name))
}
