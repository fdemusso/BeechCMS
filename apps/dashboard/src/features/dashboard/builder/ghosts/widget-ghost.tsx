// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.

import * as React from 'react'
import { Trans, useTranslation } from 'react-i18next'
import type { DashboardWidgetInstance } from '@beechcms/core'
import { AlertTriangle } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { resolveWidgetIcon } from '../widget-icon'
import type { WidgetConfigStatus } from '../../lib/widget-config-messages'
import { getWidgetDefinition, isWidgetDisabled } from '../../registry/widget-registry'
import {
  ActionsGhost,
  ChartGhost,
  ChecklistGhost,
  FormGhost,
  GalleryGhost,
  GenericGhost,
  ListGhost,
  MeterGhost,
  PercentageBarGhost,
  PieGhost,
  StatGhost,
  StatTrioGhost,
  StatusGhost,
  TableGhost,
  TextGhost,
  type ArchetypeProps,
} from './archetypes'

/** Which ghost draws which built-in widget. Anything else (custom widgets) gets the generic card. */
const ARCHETYPE_BY_TYPE: Record<string, { Ghost: React.ComponentType<ArchetypeProps>; variant?: string }> = {
  'core/stat': { Ghost: StatGhost },
  'core/publication-stats': { Ghost: StatTrioGhost },
  'core/line-chart': { Ghost: ChartGhost, variant: 'line' },
  'core/area-chart': { Ghost: ChartGhost, variant: 'area' },
  'core/bar-chart': { Ghost: ChartGhost, variant: 'bar' },
  'core/pie-chart': { Ghost: PieGhost },
  'core/percentage-bar': { Ghost: PercentageBarGhost },
  'core/content-pulse': { Ghost: PieGhost },
  'core/data-table': { Ghost: TableGhost },
  'core/recent-content': { Ghost: ListGhost },
  'core/pending-drafts': { Ghost: ListGhost },
  'core/recent-activity': { Ghost: ListGhost },
  'core/activity-feed': { Ghost: ListGhost },
  'core/media-gallery': { Ghost: GalleryGhost },
  'core/text': { Ghost: TextGhost },
  'core/quick-draft': { Ghost: FormGhost },
  'core/quick-actions': { Ghost: ActionsGhost },
  'core/setup-checklist': { Ghost: ChecklistGhost },
  'core/storage': { Ghost: MeterGhost },
  'core/site-status': { Ghost: StatusGhost },
  'core/system-health': { Ghost: StatusGhost },
}

const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

export interface WidgetGhostProps {
  readonly widget: DashboardWidgetInstance
  readonly status?: WidgetConfigStatus
}

/** What a ghost draws from: change any of it and the ghost redraws, change nothing else and it does not. */
function ghostKey({ widget, status }: WidgetGhostProps): string {
  const c = widget.config ?? {}
  return [widget.id, widget.type, widget.title, str(c.variant), str(c.seedSlug), str(c.content), str(c.align), status].join('|')
}

function UnavailableGhost({ widget, disabled }: { readonly widget: DashboardWidgetInstance; readonly disabled: boolean }) {
  const { t } = useTranslation()
  const def = getWidgetDefinition(widget.type)
  return (
    <div className="flex min-h-24 h-full w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-status-warning/60 p-4 text-center">
      <AlertTriangle className="size-4 text-status-warning" />
      <p className="text-sm text-muted-foreground">
        {disabled ? (
          <>
            {t('dashboard.widgetRegistry.disabled')}{' '}
            <span className="font-mono font-medium">{def ? t(def.labelKey) : widget.type}</span>
          </>
        ) : (
          <Trans
            i18nKey="dashboard.widgetRegistry.unknown.sentence"
            values={{ type: widget.type }}
            tOptions={{ interpolation: { escapeValue: true } }}
            shouldUnescape
            components={{ code: <span className="font-mono font-medium" /> }}
          />
        )}
      </p>
    </div>
  )
}

/**
 * One widget as the builder draws it: inert, data-less, shaped like the card the dashboard will show. It is
 * memoised on exactly what it draws, because the builder clones the whole draft on every change and the
 * widget objects never keep their identity.
 */
export const WidgetGhost = React.memo(
  function WidgetGhost({ widget, status }: WidgetGhostProps) {
    const { t } = useTranslation()
    const def = getWidgetDefinition(widget.type)
    if (!def || isWidgetDisabled(widget.type)) return <UnavailableGhost widget={widget} disabled={Boolean(def)} />

    const entry = ARCHETYPE_BY_TYPE[widget.type]
    const Ghost = entry?.Ghost ?? GenericGhost
    const seedSlug = str(widget.config?.seedSlug)
    const variant = entry?.variant ?? str(widget.config?.variant)

    let tag: React.ReactNode
    if (status === 'needs-setup') {
      tag = (
        <Badge variant="outline" className="border-status-warning/60 text-xs text-status-warning-foreground">
          {t('dashboard.builder.widget.needsSetup')}
        </Badge>
      )
    } else if (status === 'invalid') {
      tag = (
        <Badge variant="outline" className="border-status-danger/60 text-xs text-status-danger-foreground">
          {t('dashboard.widgetConfig.invalid')}
        </Badge>
      )
    } else if (seedSlug) {
      tag = <Badge variant="secondary" className="text-xs">{seedSlug}</Badge>
    }

    const Icon = resolveWidgetIcon(def.icon)
    return (
      <div aria-hidden className="pointer-events-none select-none">
        <Ghost
          seed={widget.id}
          variant={variant}
          text={str(widget.config?.content)}
          align={widget.config?.align === 'center' ? 'center' : 'left'}
          shell={{ icon: Icon, title: widget.title || t(def.labelKey), tag }}
        />
      </div>
    )
  },
  (prev, next) => ghostKey(prev) === ghostKey(next),
)
