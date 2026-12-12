// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useMemo } from "react"
import { useSearchParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import {
  MediaLibraryBrowser,
  MediaLibraryDenied,
  MediaStorageMeter,
  MediaUploadPanel,
  UploadFilesButton,
  parseMediaLibraryLocation,
  toMediaLibrarySearchParams,
  useMediaUploadQueue,
  type MediaLibraryLocation,
} from "@/features/media-library"
import { AppShell, PageBody, PageHeader, PageShellLoading } from "@/features/navigation"
import { usePermissions } from "@/features/shared"

/** Every uploaded file, in folders. The URL carries where the browser is, so Back and shared links work. */
export function MediaLibraryPage() {
  const { t } = useTranslation()
  const { canGlobally, isLoading } = usePermissions()
  const [searchParams, setSearchParams] = useSearchParams()
  const queue = useMediaUploadQueue()
  const location = useMemo(() => parseMediaLibraryLocation(searchParams), [searchParams])

  if (isLoading) return <PageShellLoading message={t("common.loading")} />

  const title = t("mediaLibrary.page.title")

  // No redirect: a viewer whose grant was revoked mid-session sees why the page is empty.
  if (!canGlobally("media:read")) {
    return (
      <AppShell>
        <PageBody>
          <PageHeader className="mb-6" title={title} />
          <MediaLibraryDenied />
        </PageBody>
      </AppShell>
    )
  }

  const canUpload = canGlobally("media:upload")

  const handleLocationChange = (next: MediaLibraryLocation) =>
    // Typing in the search box rewrites the entry; a folder change is a step Back can undo.
    setSearchParams(toMediaLibrarySearchParams(next), { replace: next.search !== location.search })

  return (
    <AppShell>
      <PageBody>
        <PageHeader
          className="mb-6"
          title={title}
          description={t("mediaLibrary.page.description")}
          actions={canUpload ? <UploadFilesButton onFiles={(files) => queue.add(files, location.folderId)} /> : undefined}
        />
        {canGlobally("view_analytics") && (
          <div className="mb-6">
            <MediaStorageMeter />
          </div>
        )}
        {queue.items.length > 0 && (
          <div className="mb-6">
            <MediaUploadPanel queue={queue} />
          </div>
        )}
        <MediaLibraryBrowser
          location={location}
          onLocationChange={handleLocationChange}
          onUploadFiles={canUpload ? queue.add : undefined}
        />
      </PageBody>
    </AppShell>
  )
}
