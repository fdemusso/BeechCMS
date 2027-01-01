// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { MEDIA_LIBRARY_QUERY_KEYS } from "../consts/media-library.keys"

/** A file the server no longer has may still be in the loaded listing: refreshes the library once per gone file. */
export function useRefreshWhenFileGone(fileKey: string, fileGone: boolean): void {
  const queryClient = useQueryClient()

  useEffect(() => {
    if (fileGone) void queryClient.invalidateQueries({ queryKey: MEDIA_LIBRARY_QUERY_KEYS.all })
  }, [fileKey, fileGone, queryClient])
}
