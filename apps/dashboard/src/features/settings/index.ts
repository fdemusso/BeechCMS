// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

export { SettingsDialog } from './components/settings-dialog'
export { SettingsDialogHost } from './components/settings-dialog-host'
export { AccountLanguageRecorder } from './components/account-language-recorder'
export { SettingsRedirect } from './components/settings-redirect'
export { getVisibleSettingsEntries, getVisibleSections, matchSettings, resolveSettingsTab, SETTINGS_GROUP_LABELS, SETTINGS_GROUP_ORDER } from './lib/settings-registry'
export type { SettingsEntry } from './lib/settings-registry'
export { ConfirmEmailPage } from './pages/confirm-email-page'
export { useSettingsDialog } from './hooks/use-settings-dialog'
export { useProfile, useGeneralSettings, useUpdateGeneralSettings } from './hooks/use-settings'
export { DASHBOARD_LANGUAGES, useDashboardLanguage } from './hooks/use-dashboard-language'
export type { DashboardLanguage, DashboardLanguageControl } from './hooks/use-dashboard-language'
export { useNotificationPrefToggle } from './hooks/use-notification-pref-toggle'
export type { NotificationPrefToggle } from './hooks/use-notification-pref-toggle'
export { NOTIFICATION_PREF_ITEMS } from './lib/notification-pref-items'

