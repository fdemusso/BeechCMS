// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ReactElement } from "react"
import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { Progress } from "@/components/ui/progress"
import { Skeleton } from "@/components/ui/skeleton"
import { fetchStorageUsage } from "../api/media-library.api"
import { MEDIA_LIBRARY_QUERY_KEYS } from "../consts/media-library.keys"
import { formatMediaAllowance, formatMediaBytes } from "../lib/media-file-display"

/** Storage used against the free allowance. The page renders it for view_analytics@* holders only. */
export function MediaStorageMeter(): ReactElement | null {
  const { t, i18n } = useTranslation()
  const { data, isPending } = useQuery({
    queryKey: MEDIA_LIBRARY_QUERY_KEYS.storage(),
    queryFn: fetchStorageUsage,
    staleTime: 60_000,
  })

  if (isPending) return <Skeleton className="h-4 w-72" />
  // A readout beside the page's job: a failed read must not put an error on the library.
  if (data === undefined) return null

  const limit = formatMediaAllowance(data.limitBytes, i18n.language)
  const usedPercent = data.limitBytes > 0 ? Math.min(100, Math.max(0, (data.totalBytes / data.limitBytes) * 100)) : 0

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <Progress value={usedPercent} className="h-1.5 w-40 bg-muted-strong" aria-label={t("mediaLibrary.storage.meter", { limit })} />
      <span>{t("mediaLibrary.storage.usage", { used: formatMediaBytes(data.totalBytes, i18n.language), limit })}</span>
      <span>{t("mediaLibrary.storage.files", { count: data.fileCount })}</span>
    </div>
  )
}
