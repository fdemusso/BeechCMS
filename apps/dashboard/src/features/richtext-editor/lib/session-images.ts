// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { deleteUpload } from "@/lib/upload"

/** Deletes a file uploaded in this session that the saved text does not use. */
export async function deleteSessionImage(url: string): Promise<void> {
  try {
    // Extract the key from the URL path (e.g. /api/media/123-img.jpg?exp=…&sig=… -> 123-img.jpg):
    // the API adds a read grant to the URLs of private files.
    const key = new URL(url, window.location.origin).pathname.split('/').pop()
    if (key) {
      await deleteUpload(decodeURIComponent(key))
    }
  } catch (e) {
    console.error("Session image cleanup failed for:", url, e)
  }
}
