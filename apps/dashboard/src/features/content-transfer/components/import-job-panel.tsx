// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import { Loader, AlertTriangle } from "@/components/icons"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { downloadCsv } from "@/lib/download-csv"

import { useImportJob } from "../hooks/use-import-job"
import { readProblem, type ImportJobResponse, type ImportJobState } from "../api/transfer.api"

export interface ImportJobPanelProps {
  jobId: string
  /** Fired once, on the first render in which the job reaches `completed`. */
  onCompleted?: (job: ImportJobResponse) => void
}

const STATE_BADGE_VARIANT: Record<ImportJobState, "default" | "secondary" | "destructive"> = {
  pending: "secondary",
  processing: "secondary",
  completed: "default",
  failed: "destructive",
}

export function ImportJobPanel({ jobId, onCompleted }: ImportJobPanelProps) {
  const { t } = useTranslation()
  const query = useImportJob(jobId)
  const job = query.data

  const problemDetail = React.useMemo(() => {
    if (!query.error) return null
    const problem = readProblem(query.error)
    if (problem?.status === 403) return t("transfer.job.errors.forbidden")
    if (problem?.status === 404) return t("transfer.job.errors.notFound")
    return problem?.detail ?? t("transfer.job.errors.unknown")
  }, [query.error, t])

  const completedFiredRef = React.useRef(false)
  React.useEffect(() => {
    if (job?.state === "completed" && !completedFiredRef.current) {
      completedFiredRef.current = true
      onCompleted?.(job)
    }
  }, [job, onCompleted])

  if (query.isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader className="size-4 animate-spin" />
        {t("transfer.job.loading")}
      </div>
    )
  }

  if (query.error || !job) {
    return (
      <div className="flex items-center gap-2 text-sm text-status-danger-foreground">
        <AlertTriangle className="size-4" />
        {problemDetail ?? t("transfer.job.errors.unknown")}
      </div>
    )
  }

  const unlistedFailures = job.failedRows - job.errors.length

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Badge variant={STATE_BADGE_VARIANT[job.state]}>
          {job.state === "processing" && <Loader className="size-3 animate-spin" />}
          {t(`transfer.job.state.${job.state}`)}
        </Badge>
        <span className="text-sm text-muted-foreground">
          {job.targetSeed} · {job.format.toUpperCase()}
        </span>
      </div>

      <dl className="grid grid-cols-3 gap-4 text-sm">
        <div>
          <dt className="text-muted-foreground">{t("transfer.job.rowsRead")}</dt>
          <dd className="font-medium tabular-nums">{job.rowsRead}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t("transfer.job.insertedRows")}</dt>
          <dd className="font-medium tabular-nums">{job.insertedRows}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t("transfer.job.failedRows")}</dt>
          <dd className="font-medium tabular-nums">{job.failedRows}</dd>
        </div>
      </dl>

      {(job.state === "pending" || job.state === "processing") &&
        (job.totalRows ? (
          <div className="space-y-1">
            <Progress value={Math.min(100, (job.rowsRead / job.totalRows) * 100)} />
            <p className="text-xs text-muted-foreground tabular-nums">
              {t("transfer.job.progress", { read: job.rowsRead, total: job.totalRows })}
            </p>
          </div>
        ) : (
          // Indeterminate until the first chunk has counted the file.
          <Progress value={undefined} className="animate-pulse" />
        ))}

      {job.errors.length > 0 && (
        <div className="rounded-control border">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b bg-muted/50 text-left">
                <th className="px-2 py-1.5">{t("transfer.job.errorTable.row")}</th>
                <th className="px-2 py-1.5">{t("transfer.job.errorTable.field")}</th>
                <th className="px-2 py-1.5">{t("transfer.job.errorTable.code")}</th>
                <th className="px-2 py-1.5">{t("transfer.job.errorTable.message")}</th>
              </tr>
            </thead>
            <tbody>
              {job.errors.map((rowError) => (
                <tr key={`${rowError.row}-${rowError.field}-${rowError.code}`} className="border-b last:border-0">
                  <td className="px-2 py-1.5 tabular-nums">{rowError.row}</td>
                  <td className="px-2 py-1.5">{rowError.field ?? "—"}</td>
                  <td className="px-2 py-1.5 font-mono">{rowError.code}</td>
                  <td className="px-2 py-1.5">{rowError.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {job.errors.length > 0 && (
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            downloadCsv(`import-errors-${job.targetSeed}.csv`, [
              ["row", "field", "code", "message"],
              ...job.errors.map((rowError) => [
                String(rowError.row),
                rowError.field ?? "",
                rowError.code,
                rowError.message,
              ]),
            ])
          }
        >
          {t("transfer.job.errorTable.download")}
        </Button>
      )}

      {unlistedFailures > 0 && (
        // Regression guard: failedRows can exceed errors.length once the server's
        // MAX_JOB_ERROR_SAMPLES cap is hit — never present that truncated list as complete.
        <p className="text-xs text-muted-foreground">
          {t("transfer.job.errorTable.capped", { count: unlistedFailures })}
        </p>
      )}
    </div>
  )
}
