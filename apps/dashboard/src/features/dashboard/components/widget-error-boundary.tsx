// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import i18n from "i18next"
import { Component } from "react"
import type { ReactNode } from "react"
import { AlertTriangle } from '@/components/icons'

interface Props {
  widgetId: string
  children: ReactNode
}

interface State {
  hasError: boolean
  error?: Error
}

/**
 * WidgetErrorBoundary — wraps individual widgets to prevent one
 * failing widget from crashing the entire dashboard.
 *
 * When a widget throws, the boundary renders a graceful fallback
 * card instead of a blank screen.
 */
export class WidgetErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    // In production you could pipe this to an observability service
    console.error(`[BeechCMS] Widget "${this.props.widgetId}" crashed:`, error, info)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full min-h-[80px] flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-status-danger/40 bg-status-danger-soft p-4 text-center">
          <AlertTriangle className="h-5 w-5 text-status-danger" />
          <p className="text-xs font-medium text-status-danger-foreground">
            {i18n.t("dashboard.builder.widget.locked.label")}
          </p>
          <p className="text-xs text-muted-foreground">
            ID: <span className="font-mono">{this.props.widgetId}</span>
          </p>
        </div>
      )
    }

    return this.props.children
  }
}
