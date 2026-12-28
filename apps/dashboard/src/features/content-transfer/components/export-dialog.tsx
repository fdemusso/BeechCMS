// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import { confidentialExportAliases, isFlatSeed, nonFlatBranches } from "@beechcms/core"
import type { Seed, TransferFormat } from "@beechcms/core"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"

import { downloadExport, readProblem, type ExportScope } from "../api/transfer.api"

export interface ExportDialogProps extends ExportScope {
  open: boolean
  onOpenChange: (open: boolean) => void
  seed: Seed
}

/** Format choice and the outcome of the export. The file holds what the current view's search and filters match. */
export function ExportDialog({ open, onOpenChange, seed, search, filters }: ExportDialogProps) {
  const { t } = useTranslation()
  const isFlat = isFlatSeed(seed)

  const [format, setFormat] = React.useState<TransferFormat>(isFlat ? "csv" : "ndjson")
  const [safe, setSafe] = React.useState(false)
  const [includeConfidential, setIncludeConfidential] = React.useState(false)
  const [isPending, setIsPending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const hasConfidential = confidentialExportAliases(seed).length > 0
  const isNarrowed = Boolean(search) || Object.keys(filters ?? {}).length > 0

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setError(null)
      // Sending values in clear is chosen for each export, never remembered.
      setIncludeConfidential(false)
    }
    onOpenChange(next)
  }

  const handleExport = async () => {
    setIsPending(true)
    setError(null)
    try {
      await downloadExport(seed.slug, format, { search, filters, safe: format === "csv" && safe, includeConfidential })
      handleOpenChange(false)
    } catch (caught) {
      const problem = readProblem(caught)
      if (problem?.type.endsWith("content-export-too-large")) {
        const cap = problem.errors?.[0]
        setError(
          t("transfer.export.errors.tooLarge", {
            total: cap?.received,
            max: cap?.expected?.replace(/\D/g, ""),
          }),
        )
      } else {
        setError(problem?.detail ?? t("transfer.export.errors.unknown"))
      }
    } finally {
      setIsPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("transfer.export.title", { label: seed.labelPlural ?? seed.label })}</DialogTitle>
          <DialogDescription>
            {t(isNarrowed ? "transfer.export.scopeFiltered" : "transfer.export.scopeAll")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label>{t("transfer.import.format.label")}</Label>
            <RadioGroup value={format} onValueChange={(value) => setFormat(value as TransferFormat)}>
              <div className="flex items-center gap-2">
                <RadioGroupItem id="export-format-csv" value="csv" disabled={!isFlat} />
                <Label htmlFor="export-format-csv">CSV</Label>
              </div>
              {!isFlat && (
                <p className="pl-6 text-xs text-muted-foreground">
                  {t("transfer.menu.csvDisabled", {
                    branches: nonFlatBranches(seed).map((branch) => branch.alias).join(", "),
                  })}
                </p>
              )}
              <div className="flex items-center gap-2">
                <RadioGroupItem id="export-format-ndjson" value="ndjson" />
                <Label htmlFor="export-format-ndjson">NDJSON</Label>
              </div>
            </RadioGroup>
          </div>

          {hasConfidential && (
            <div className="flex items-start gap-2">
              <Checkbox
                id="export-confidential"
                checked={includeConfidential}
                onCheckedChange={(checked) => setIncludeConfidential(checked === true)}
              />
              <div className="space-y-1">
                <Label htmlFor="export-confidential">{t("transfer.export.confidential.label")}</Label>
                <p className="text-xs text-muted-foreground">{t("transfer.export.confidential.hint")}</p>
              </div>
            </div>
          )}

          {format === "csv" && (
            <div className="flex items-start gap-2">
              <Checkbox id="export-safe" checked={safe} onCheckedChange={(checked) => setSafe(checked === true)} />
              <div className="space-y-1">
                <Label htmlFor="export-safe">{t("transfer.export.safe.label")}</Label>
                <p className="text-xs text-muted-foreground">{t("transfer.export.safe.hint")}</p>
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="text-sm text-status-danger-foreground">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)}>
            {t("common.action.cancel")}
          </Button>
          <Button onClick={handleExport} disabled={isPending}>
            {t(isPending ? "transfer.export.pending" : "transfer.export.start")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
