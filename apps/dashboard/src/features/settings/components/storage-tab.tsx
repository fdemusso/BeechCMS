// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { formatFixed } from "@/lib/locale"
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { SettingsReadout, SettingsReadouts, SettingsRow, SettingsSection } from '@/components/ui/settings-section'
import { usePermissions } from '@/features/shared'
import { useStorageStats } from '../hooks/use-settings'

/** The allowance as a whole number of GB: it is a round figure of the plan, not a measurement. */
function formatAllowance(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024 * 1024))} GB`
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${formatFixed(bytes / 1024, 1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${formatFixed(bytes / (1024 * 1024), 1)} MB`
  return `${formatFixed(bytes / (1024 * 1024 * 1024), 2)} GB`
}

/**
 * Storage: how much space the uploaded files take, against the plan's free allowance.
 * Unused files are cleaned up in the media library.
 * When the API finds private files readable without a signed URL, an alert on top says so and what to change.
 */
export function StorageTab() {
  const { t } = useTranslation()
  const { canGlobally } = usePermissions()
  const { data: stats, isLoading, isError } = useStorageStats()

  if (isLoading) {
    return (
      <div role="status" className="space-y-6">
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-24 w-full" />
        <span className="sr-only">{t('common.loading')}</span>
      </div>
    )
  }

  if (isError) {
    return <p role="alert">{t('settings.storage.loadFailed')}</p>
  }

  // R2 has no capacity to ask for: the meter is read against the free allowance the API reports.
  const limitBytes = stats?.limitBytes ?? 0
  const allowance = formatAllowance(limitBytes)
  const usagePercent = limitBytes > 0 ? Math.min(100, ((stats?.totalBytes ?? 0) / limitBytes) * 100) : 0

  return (
    <div className="space-y-10">
      {stats?.mediaExposure.state === 'exposed' && (
        <SettingsSection id="exposure" title={t('settings.storage.exposure.title')} description={t('settings.storage.exposure.desc')}>
          <div role="alert" className="space-y-1.5 rounded-lg bg-status-danger-soft px-4 py-3 text-sm text-status-danger-foreground">
            <p className="font-medium">{t('settings.storage.exposure.exposed.title')}</p>
            <p>{t('settings.storage.exposure.exposed.cause', { key: stats.mediaExposure.probedKey })}</p>
            <p>{t('settings.storage.exposure.exposed.remediation')}</p>
          </div>
        </SettingsSection>
      )}

      <SettingsSection id="usage" title={t('settings.storage.usage.title')} description={t('settings.storage.usageDesc')}>
        <SettingsReadouts>
          <SettingsReadout label={t('settings.storage.used.label')}>
            <span className="text-2xl font-medium tabular-nums">{formatBytes(stats?.totalBytes ?? 0)}</span>
          </SettingsReadout>
          <SettingsReadout label={t('settings.storage.files.label')}>
            {t('settings.storage.fileCount', { count: stats?.fileCount ?? 0 })}
          </SettingsReadout>
        </SettingsReadouts>
        <SettingsRow
          label={t('settings.storage.progress.label', { limit: allowance })}
          description={t('settings.storage.referenceVisual', { limit: allowance })}
        >
          <div className="flex items-center gap-3">
            <Progress value={usagePercent} className="h-2" aria-label={t('settings.storage.progress.label', { limit: allowance })} />
            <span className="w-12 shrink-0 text-right text-sm tabular-nums text-muted-foreground">{formatFixed(usagePercent, 1)}%</span>
          </div>
        </SettingsRow>
      </SettingsSection>

      {canGlobally('media:read') && (
        <SettingsSection
          id="unused"
          title={t('settings.storage.unused.title')}
          description={t('settings.storage.unusedDesc')}
          action={
            <Button variant="outline" asChild>
              <Link to="/media-library?unused=true">{t('settings.storage.unused.open')}</Link>
            </Button>
          }
        >
          {/* Header-only section */}
          {null}
        </SettingsSection>
      )}
    </div>
  )
}
