// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useMe, usePermissions } from "@/features/shared"
import type { MediaDeleteAccess } from "../lib/media-delete-access"

/** What the viewer may delete. Cosmetic: the server decides every request. */
export function useMediaDeleteAccess(): MediaDeleteAccess {
  const { canGlobally } = usePermissions()
  const { data } = useMe()
  return {
    viewerId: data?.id ?? null,
    deleteOwn: canGlobally("media:delete"),
    deleteAny: canGlobally("media:delete_any"),
  }
}
