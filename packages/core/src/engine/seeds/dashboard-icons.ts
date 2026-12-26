// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { closestNames } from './closest-names.js'

/**
 * Icon names the dashboard resolves for `DashboardSeedConfig.icon` and a role `icon`.
 * Single source of truth: the dashboard types its `ICON_MAP` as `Record<DashboardIconName, …>`, so a name
 * added or removed here without the matching component fails type-check, and the validation warning and the
 * bundled agent docs read this same list. A name outside it renders the default `Folder` icon.
 */
export const DASHBOARD_ICON_NAMES = [
  'Folder', 'Newspaper', 'ShoppingBag', 'Users', 'MessageSquare', 'Layout', 'UserCircle', 'Mail',
  'FileText', 'Image', 'Video', 'Music', 'Tag', 'Bookmark', 'Star', 'Heart', 'Globe', 'Link',
  'Calendar', 'Clock', 'Map', 'MapPin', 'Package', 'Box', 'Archive', 'Database', 'Settings',
  'Wrench', 'Code', 'Terminal', 'Book', 'BookOpen', 'GraduationCap', 'Award', 'Trophy', 'Flag',
  'Layers', 'Grid', 'List', 'Table', 'BarChart', 'PieChart', 'TrendingUp', 'Activity', 'Zap',
  'Shield', 'Lock', 'Key', 'Bell', 'Phone', 'Camera', 'Mic', 'Monitor', 'Cpu', 'HardDrive', 'Wifi',
  'Home', 'Building', 'Store', 'Briefcase', 'DollarSign', 'CreditCard', 'ShoppingCart', 'Truck',
  'Percent', 'Hash', 'AtSign', 'Info', 'HelpCircle', 'AlertCircle', 'CheckCircle',
  'Car', 'ClipboardList', 'ClipboardCheck', 'Checklist', 'Warehouse', 'Receipt', 'Wallet', 'User',
  'Gift', 'Rocket', 'LifeBuoy',
] as const

export type DashboardIconName = (typeof DASHBOARD_ICON_NAMES)[number]

/**
 * Names only a widget definition may use, on top of `DASHBOARD_ICON_NAMES`. Kept apart so the icon picker of
 * content types and roles does not offer them. The dashboard types its table by this list.
 */
export const WIDGET_ONLY_ICON_NAMES = [
  'LineChart', 'BarChart3', 'AreaChart', 'History', 'HeartPulse', 'Sparkles', 'FilePlus', 'Images', 'ListChecks', 'Type',
] as const

export type WidgetOnlyIconName = (typeof WIDGET_ONLY_ICON_NAMES)[number]

/** Every name the dashboard draws for `WidgetDefinition.icon`. Any other renders the default icon. */
export const WIDGET_ICON_NAMES = [...DASHBOARD_ICON_NAMES, ...WIDGET_ONLY_ICON_NAMES] as const

/** Icon rendered when a name is missing or not in `DASHBOARD_ICON_NAMES`. */
export const DEFAULT_DASHBOARD_ICON: DashboardIconName = 'Folder'

const ICON_NAME_SET: ReadonlySet<string> = new Set(DASHBOARD_ICON_NAMES)

export function isDashboardIconName(name: string): name is DashboardIconName {
  return ICON_NAME_SET.has(name)
}

/** The valid icon names nearest to `name`, best first. */
export function closestDashboardIconNames(name: string, limit = 3): DashboardIconName[] {
  return closestNames(name, DASHBOARD_ICON_NAMES, limit)
}

/**
 * The warning for an icon name the dashboard cannot draw, or `null` when there is nothing to say (a known name,
 * or none given). Shared by the seed checks and the role routes, so both give the same advice.
 *
 * @param field - How the caller names the field, e.g. `dashboard.icon`.
 */
export function dashboardIconWarning(field: string, icon: string | null | undefined): string | null {
  if (typeof icon !== 'string' || icon === '' || isDashboardIconName(icon)) return null
  return `${field} '${icon}' is not a dashboard icon name; the dashboard shows '${DEFAULT_DASHBOARD_ICON}' instead. ` +
    `Closest: ${closestDashboardIconNames(icon).join(', ')}. ` +
    `Valid names: DASHBOARD_ICON_NAMES in @beechcms/core, or beech_docs_search "icon".`
}
