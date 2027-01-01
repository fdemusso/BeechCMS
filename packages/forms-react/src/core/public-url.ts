// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/** The URL of one public endpoint of a seed. `baseUrl` may end with slashes. */
export function publicSeedUrl(baseUrl: string, seedSlug: string, endpoint: 'schema' | 'add'): string {
  return `${baseUrl.replace(/\/+$/, '')}/api/v1/public/${encodeURIComponent(seedSlug)}/${endpoint}`
}
