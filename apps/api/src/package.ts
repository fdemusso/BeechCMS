// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/** Entry point of the published `@beechcms/api` package. `index.ts` is the monorepo's own Worker. */

export * from './factory'
export { createBeechWorker, type BeechWorker } from './worker'
