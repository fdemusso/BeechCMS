// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import type { MediaLibraryFile } from "@beechcms/core"

/** Folder path of a file found by search, as one line: the library root reads as the root label. */
export function useFolderPathLabel() {
  const { t } = useTranslation()
  return (file: Pick<MediaLibraryFile, "folderPath">) =>
    file.folderPath.length === 0 ? t("mediaLibrary.tree.root") : file.folderPath.map((segment) => segment.name).join(" / ")
}
