// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.

import type { WidgetOnlyIconName } from '@beechcms/core'
import {
  Chart,
  ChartBar,
  ChartLine,
  Checklist,
  ClipboardAdd,
  History,
  Images,
  Sparkles,
  Text,
} from '@/components/icons'
import { resolveIcon, type IconComponent } from '@/lib/icon-registry'

/**
 * The icons widgets name in their definitions that the shared registry (built for content types) does not
 * hold. Typed by the core list: a name added to or removed from WIDGET_ONLY_ICON_NAMES without its component
 * here fails type-check.
 */
const WIDGET_ICONS: Record<WidgetOnlyIconName, IconComponent> = {
  LineChart: ChartLine,
  BarChart3: ChartBar,
  AreaChart: Chart,
  History,
  HeartPulse: History,
  Sparkles,
  FilePlus: ClipboardAdd,
  Images,
  ListChecks: Checklist,
  Type: Text,
}

export function resolveWidgetIcon(name: string | undefined): IconComponent {
  return name && Object.hasOwn(WIDGET_ICONS, name) ? WIDGET_ICONS[name as WidgetOnlyIconName] : resolveIcon(name)
}
