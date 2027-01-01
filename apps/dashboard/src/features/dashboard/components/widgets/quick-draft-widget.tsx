// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"
import { CheckCircle as CheckCircle2, FilePlus } from '@/components/icons'
import { rpc } from "@/lib/rpc"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select"
import { DashboardWidgetShell } from "../dashboard-widget-shell"
import { DASHBOARD_QUERY_KEYS, GLOBAL_DRAFTS_QUERY_KEY } from "@/features/shared"
import { cn } from "@/lib/utils"

interface QuickDraftSeedOption {
  slug: string
  label: string
  /** Alias del branch che funge da nome leggibile dell'entry (es. "title", "name", "author") */
  displayNameAlias: string
  /** Etichetta da mostrare nel campo di input (es. "Titolo", "Nome", "Autore") */
  displayNameLabel: string
}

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
  const [title, setTitle] = useState("")
  const [selectedSeed, setSelectedSeed] = useState(seeds[0]?.slug ?? "")
  const [success, setSuccess] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const effectiveSeed = (selectedSeed && seeds.some(s => s.slug === selectedSeed))
    ? selectedSeed
    : (seeds[0]?.slug ?? "")

  const selectedSeedOption = seeds.find(s => s.slug === effectiveSeed)
  const nameAlias = selectedSeedOption?.displayNameAlias ?? "title"
  const nameLabel = t(`dashboard.widgets.quickDraft.fieldLabels.${nameAlias}`, {
    defaultValue: selectedSeedOption?.displayNameLabel ?? nameAlias,
  })

  const { mutate, isPending } = useMutation({
    mutationFn: async () => {
      const res = await rpc.api.content[":slug"].$post({
        param: { slug: effectiveSeed },
        json: { status: "draft", [nameAlias]: title },
      })
      const { id } = await res.json()
      return { id, seedSlug: effectiveSeed }
    },
    onSuccess: ({ id, seedSlug }) => {
      void queryClient.invalidateQueries({ queryKey: ["content"] })
      void queryClient.invalidateQueries({ queryKey: ["widget", "recent-content", seedSlug] })
      void queryClient.invalidateQueries({ queryKey: ["widget", "pending-drafts", seedSlug] })
      void queryClient.invalidateQueries({ queryKey: DASHBOARD_QUERY_KEYS.activity() })
      void queryClient.invalidateQueries({ queryKey: GLOBAL_DRAFTS_QUERY_KEY })
      onCreated?.(id, seedSlug)
      setSuccess(true)
      setTimeout(() => {
        void navigate(`/content/${seedSlug}/${id}`)
      }, 800)
    },
    onError: (err: Error) => {
      setErrorMsg(err.message || t("dashboard.widgets.quickDraft.errorCreating"))
    },
  })

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErrorMsg(null)
    if (!title.trim() || !effectiveSeed) return
    mutate()
  }

  if (success) {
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
              onChange={(e) => setTitle(e.target.value)}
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
              <Select value={effectiveSeed} onValueChange={setSelectedSeed}>
                <SelectTrigger className="h-8 text-sm w-full overflow-hidden">
                  <span className="truncate block">{selectedSeedOption?.label ?? t("dashboard.widgets.quickDraft.type")}</span>
                </SelectTrigger>
                <SelectContent>
                  {seeds.map((s) => (
                    <SelectItem key={s.slug} value={s.slug}>{s.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {variant === "minimal" && (
              <Button type="submit" size="sm" disabled={isPending || !title.trim() || !effectiveSeed} className="shrink-0 h-8">
                {isPending ? "…" : t("dashboard.widgets.quickDraft.create")}
              </Button>
            )}
          </div>
        </div>
        {variant === "expanded" && (
          <Button type="submit" size="sm" disabled={isPending || !title.trim() || !effectiveSeed} className="w-full h-8">
            {isPending ? t("dashboard.widgets.quickDraft.creating") : t("dashboard.widgets.quickDraft.createDraft")}
          </Button>
        )}
        {errorMsg && <p className="text-xs text-status-danger-foreground">{errorMsg}</p>}
      </form>
    </DashboardWidgetShell>
  )
}
