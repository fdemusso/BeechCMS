// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { Link } from "react-router-dom"
import { useTranslation } from "react-i18next"
import type { MediaUsageReport, MediaUsageSource } from "@beechcms/core"
import { StatusBadge } from "@/components/ui/status-badge"
import { cn } from "@/lib/utils"

export interface MediaUsageListProps {
  readonly report: MediaUsageReport
  /** Called when the viewer follows a link out of the library, so the panel or dialog can close. */
  readonly onNavigate?: () => void
  /** `boxed` draws the sources as rows of one bordered list, for a dialog. */
  readonly variant?: "plain" | "boxed"
}

const LINK_CLASS = "text-foreground font-medium hover:underline"

function UsageSource({ source, onNavigate }: { readonly source: MediaUsageSource; readonly onNavigate?: () => void }) {
  const { t } = useTranslation()

  if (source.kind === "entry") {
    // The trash page lists the entry; there is no per-entry trash route.
    const target = source.state === "trash" ? `/content/${source.seedSlug}/trash` : `/content/${source.seedSlug}/${source.entryId}`
    const fieldLabels = source.fields.map((field) => field.label).join(", ")
    return (
      <li className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link to={target} onClick={onNavigate} className={LINK_CLASS}>
            {source.title ?? t("mediaLibrary.usage.untitled")}
          </Link>
          <p className="text-xs text-muted-foreground">{`${source.seedLabel} · ${fieldLabels}`}</p>
        </div>
        {source.state === "live" && <StatusBadge status="published" />}
        {source.state === "draft" && <StatusBadge status="draft" />}
        {source.state === "trash" && <span className="text-xs text-muted-foreground">{t("mediaLibrary.usage.inTrash")}</span>}
      </li>
    )
  }

  if (source.kind === "entry_template") {
    return (
      <li>
        <Link to={`/content/${source.seedSlug}/entry-templates/${source.templateId}`} onClick={onNavigate} className={LINK_CLASS}>
          {source.name ?? t("mediaLibrary.usage.untitledTemplate")}
        </Link>
        <p className="text-xs text-muted-foreground">{t("mediaLibrary.usage.template", { seed: source.seedLabel })}</p>
      </li>
    )
  }

  // No page shows another user's profile, so an avatar is plain text.
  return (
    <li className="text-sm">
      {source.name === null ? t("mediaLibrary.usage.avatar") : t("mediaLibrary.usage.avatarOf", { name: source.name })}
    </li>
  )
}

/** Where a file is used, in the server's order: entries, then templates, then profile pictures. */
export function MediaUsageList({ report, onNavigate, variant = "plain" }: MediaUsageListProps) {
  const { t } = useTranslation()

  if (report.total === 0) return <p className="text-sm text-muted-foreground">{t("mediaLibrary.usage.none")}</p>

  return (
    <div className="flex flex-col gap-2">
      <ul
        className={cn(
          "flex flex-col text-sm",
          variant === "boxed" ? "divide-y divide-border rounded-control border border-border *:px-3 *:py-2" : "gap-2",
        )}
      >
        {report.sources.map((source) => (
          <UsageSource key={sourceKey(source)} source={source} onNavigate={onNavigate} />
        ))}
      </ul>
      {report.hiddenCount > 0 && (
        <p className="text-xs text-muted-foreground">{t("mediaLibrary.usage.hidden", { count: report.hiddenCount })}</p>
      )}
    </div>
  )
}

function sourceKey(source: MediaUsageSource): string {
  switch (source.kind) {
    case "entry":
      return `entry:${source.seedSlug}:${source.entryId}:${source.state}`
    case "entry_template":
      return `template:${source.seedSlug}:${source.templateId}`
    case "avatar":
      return `avatar:${source.userId}`
  }
}
