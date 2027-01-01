// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { formatDecimal, formatFixed, uiLocale } from "@/lib/locale"
import { useTranslation } from "react-i18next"
import { useSystemHealth } from "../hooks/use-dashboard-stats"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { ShieldCheck, ShieldAlert, Database, Cloud } from '@/components/icons'
import { cn } from "@/lib/utils"

export function SystemHealth() {
  const { t } = useTranslation()
  const { data: health, isLoading } = useSystemHealth()

  if (isLoading || !health) {
    return (
      <Card className="overflow-hidden border-none bg-card/50 backdrop-blur-sm">
        <CardHeader>
          <CardTitle className="text-sm font-medium">{t("dashboard.widgetRegistry.widgets.systemHealth.label")}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="h-[120px] w-full animate-pulse rounded-lg bg-muted" />
        </CardContent>
      </Card>
    )
  }

  const isWarning = health.status === "warning"

  return (
    <Card className="overflow-hidden border-none bg-card/50 backdrop-blur-sm shadow-sm transition-all hover:shadow-md">
      <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
        <CardTitle className="text-sm font-medium flex items-center gap-2">
          {isWarning ? (
            <ShieldAlert className="size-4 text-status-warning" />
          ) : (
            <ShieldCheck className="size-4 text-status-live" />
          )}
          {t("dashboard.widgetRegistry.widgets.systemHealth.label")}
        </CardTitle>
        <div className={cn(
          "px-2 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider",
          isWarning ? "bg-status-warning-soft text-status-warning-foreground" : "bg-status-live-soft text-status-live-foreground"
        )}>
          {t(`dashboard.systemHealth.status.${health.status}`, health.status)}
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* D1 Quota */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 text-muted-foreground">
              <Database className="size-3" />
              <span>{t("dashboard.systemHealth.monthlyRequests")}</span>
            </div>
            <span className="font-medium text-foreground">
              {formatDecimal(health.database.requests30d)} / {formatFixed(health.database.limit / 1000000, 0)}M
            </span>
          </div>
          <Progress 
            value={health.database.percentage} 
            className="h-1.5" 
            indicatorClassName={cn(
              health.database.percentage > 80 ? "bg-status-warning" : "bg-status-live"
            )}
          />
        </div>

        {/* R2 Quota */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 text-muted-foreground">
              <Cloud className="size-3" />
              <span>{t("dashboard.systemHealth.storageUsed")}</span>
            </div>
            <span className="font-medium text-foreground">
              {formatFixed(health.storage.used / (1024 * 1024), 1)} MB / {formatFixed(health.storage.limit / (1024 * 1024 * 1024), 0)} GB
            </span>
          </div>
          <Progress 
            value={health.storage.percentage} 
            className="h-1.5" 
            indicatorClassName={cn(
              health.storage.percentage > 80 ? "bg-status-warning" : "bg-status-live"
            )}
          />
        </div>

        <p className="text-xs text-muted-foreground pt-2 border-t border-border">
          {t("dashboard.systemHealth.lastCheck", { time: new Date(health.lastUpdate * 1000).toLocaleTimeString(uiLocale()) })}
        </p>
      </CardContent>
    </Card>
  )
}
