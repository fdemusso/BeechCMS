// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { Skeleton } from "@/components/ui/skeleton"
import { formatMediaBytes } from "../lib/media-file-display"

/** Count and size of every unused file across all folders; stands in for the breadcrumb at the unused location. */
export function MediaUnusedSummary({ summary }: { readonly summary: { files: number; bytes: number } | undefined }) {
  const { t, i18n } = useTranslation()

  if (summary === undefined) return <Skeleton className="h-5 w-64" />
  return (
    <p className="text-sm text-muted-foreground">
      {t("mediaLibrary.unused.summary", { count: summary.files, size: formatMediaBytes(summary.bytes, i18n.language) })}
    </p>
  )
}
