// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { CheckCircle as CheckCircle2, FilePlus } from '@/components/icons'
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select"
import { DashboardWidgetShell } from "../dashboard-widget-shell"
import { useQuickDraft, type QuickDraftSeedOption } from "../../hooks/use-quick-draft"
import { cn } from "@/lib/utils"

export interface QuickDraftWidgetProps {
  seeds: Array<QuickDraftSeedOption>
  variant?: "minimal" | "expanded"
  title?: string
  placeholder?: string
  onCreated?: (id: string, seedSlug: string) => void
}

function toKebab(value: string): string {
  return value.toLowerCase().trim().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "")
}

export function QuickDraftWidget({
  seeds,
  variant = "minimal",
  title: customTitle,
  placeholder: customPlaceholder,
  onCreated
}: QuickDraftWidgetProps) {
  const { t } = useTranslation()
  const draft = useQuickDraft(seeds, onCreated)
  const { title, seed, nameAlias, isPending } = draft
  const nameLabel = t(`dashboard.widgets.quickDraft.fieldLabels.${nameAlias}`, {
    defaultValue: seed?.displayNameLabel ?? nameAlias,
  })

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    draft.submit()
  }

  if (draft.isCreated) {
    return (
      <DashboardWidgetShell>
        <div className="flex h-full items-center justify-center gap-2 text-status-live-foreground">
          <CheckCircle2 className="size-5" />
          <span className="text-sm font-medium">{t("dashboard.widgets.quickDraft.draftCreated")}</span>
        </div>
      </DashboardWidgetShell>
    )
  }

  return (
    <DashboardWidgetShell icon={FilePlus} title={variant === "minimal" ? (customTitle || t("dashboard.widgets.quickDraft.title")) : undefined}>
      <form onSubmit={handleSubmit} className="space-y-3">
        {variant === "expanded" && (
          <h3 className="font-heading text-xs font-bold text-muted-foreground uppercase tracking-wider">
            {customTitle || t("dashboard.widgets.quickDraft.createDraft")}
          </h3>
        )}
        {/* Minimal variant: on mobile stack input+select on first row, button full-width below.
            On sm+: single row as designed.
            Expanded variant: always stacked vertically. */}
        <div className={cn(
          "flex gap-2",
          variant === "expanded"
            ? "flex-col"
            : "flex-col sm:flex-row sm:items-center"
        )}>
          <div className="flex-1 space-y-1">
            {variant === "expanded" && <label className="text-xs text-muted-foreground">{nameLabel}</label>}
            <Input
              placeholder={customPlaceholder || `${nameLabel}…`}
              value={title}
              onChange={(e) => draft.setTitle(e.target.value)}
              className="h-8 text-sm"
            />
            {variant === "expanded" && title && (
              <p className="text-xs text-muted-foreground font-mono">/{toKebab(title)}</p>
            )}
          </div>
          {/* On mobile (minimal): select + button side by side below the input */}
          <div className={cn(
            "flex gap-2",
            variant === "minimal" ? "items-center sm:contents" : ""
          )}>
            <div className={cn(
              variant === "expanded" ? "w-full space-y-1" : "flex-1 min-w-0 sm:w-28 sm:shrink-0 sm:flex-none"
            )}>
              {variant === "expanded" && <label className="text-xs text-muted-foreground">{t("dashboard.widgets.quickDraft.type")}</label>}
              <Select value={seed?.slug ?? ""} onValueChange={draft.selectSeed}>
                <SelectTrigger className="h-8 text-sm w-full overflow-hidden">
                  <span className="truncate block">{seed?.label ?? t("dashboard.widgets.quickDraft.type")}</span>
                </SelectTrigger>
                <SelectContent>
                  {seeds.map((s) => (
                    <SelectItem key={s.slug} value={s.slug}>{s.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {variant === "minimal" && (
              <Button type="submit" size="sm" disabled={!draft.canSubmit} className="shrink-0 h-8">
                {isPending ? "…" : t("dashboard.widgets.quickDraft.create")}
              </Button>
            )}
          </div>
        </div>
        {variant === "expanded" && (
          <Button type="submit" size="sm" disabled={!draft.canSubmit} className="w-full h-8">
            {isPending ? t("dashboard.widgets.quickDraft.creating") : t("dashboard.widgets.quickDraft.createDraft")}
          </Button>
        )}
        {draft.error && <p className="text-xs text-status-danger-foreground">{draft.error}</p>}
      </form>
    </DashboardWidgetShell>
  )
}
