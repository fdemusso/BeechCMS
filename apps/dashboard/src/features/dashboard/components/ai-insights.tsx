// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Sparkles, ArrowRight } from '@/components/icons'

export function AIInsights() {
  const { t } = useTranslation()
  return (
    <Card className="relative overflow-hidden border border-border bg-card">
      {/* Decorative background element */}
      <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full bg-muted blur-3xl" />
      
      <CardHeader className="relative flex flex-row items-center justify-between pb-2 text-foreground">
        <CardTitle className="flex items-center gap-2 text-xl font-bold">
          <Sparkles className="h-5 w-5 text-foreground" />
          {t("dashboard.aiInsights.title")}
        </CardTitle>
      </CardHeader>
      
      <CardContent className="relative space-y-4 text-foreground">
        <p className="text-sm leading-relaxed text-muted-foreground">
          {t("dashboard.aiInsights.observation", { category: "Blog" })}
        </p>
        
        <div className="rounded-lg bg-background/50 p-3 text-sm">
          <p className="font-medium">{t("dashboard.aiInsights.suggestionLabel")}</p>
          <p className="text-muted-foreground">{t("dashboard.aiInsights.suggestion")}</p>
        </div>
        
        <button className="group flex items-center gap-1 text-sm font-medium text-foreground hover:opacity-80 transition-all hover:gap-2">
          {t("dashboard.aiInsights.action")}
          <ArrowRight className="h-4 w-4" />
        </button>
      </CardContent>
    </Card>
  )
}
