// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import { isEffectivelyEmpty, type Branch } from "@beechcms/core"

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { FieldDisplay } from "@/components/fields"
import { useContentEntry, useDraftEntry } from "@/features/content-management"
import { useSchema } from "@/features/schema"

import { draftChanges } from "../lib/draft-changes"

export interface DraftDiffSheetProps {
  seedSlug: string
  id: string
  title: string
  onClose: () => void
}

function Version({ label, branch, value }: Readonly<{ label: string; branch: Branch; value: unknown }>) {
  const { t } = useTranslation()
  return (
    <div className="min-w-0 space-y-1 rounded-lg border border-border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      {isEffectivelyEmpty(value, branch.type) ? (
        <p className="text-sm text-muted-foreground">{t("drafts.compare.empty")}</p>
      ) : (
        <div className="text-sm break-words">
          <FieldDisplay branch={branch} value={value} />
        </div>
      )}
    </div>
  )
}

/** Side by side view of the fields a pending draft would change. Mounted only while open. */
export function DraftDiffSheet({ seedSlug, id, title, onClose }: DraftDiffSheetProps) {
  const { t } = useTranslation()
  const { data: seeds } = useSchema()
  const seed = seeds?.find((candidate) => candidate.slug === seedSlug)
  const current = useContentEntry(seedSlug, id)
  const draft = useDraftEntry(seedSlug, id)

  const changes = React.useMemo(
    () => (seed && current.data && draft.data ? draftChanges(seed, current.data.data, draft.data.data) : null),
    [seed, current.data, draft.data],
  )

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>{t("drafts.compare.title", { title })}</SheetTitle>
          <SheetDescription>{t("drafts.compare.description")}</SheetDescription>
        </SheetHeader>

        <div className="space-y-4 overflow-y-auto px-4 pb-4">
          {current.isError || draft.isError ? (
            <p role="alert" className="text-sm text-status-danger-foreground">
              {t("common.error")}
            </p>
          ) : !changes ? (
            <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
          ) : changes.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("drafts.compare.none")}</p>
          ) : (
            changes.map((change) => (
              <section key={change.key} className="space-y-2">
                <h3 className="text-sm font-medium">
                  {change.branch.label ?? change.branch.alias}
                  {change.locale && <span className="text-muted-foreground"> · {change.locale}</span>}
                </h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Version label={t("drafts.compare.current")} branch={change.branch} value={change.current} />
                  <Version label={t("drafts.compare.draft")} branch={change.branch} value={change.draft} />
                </div>
              </section>
            ))
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
