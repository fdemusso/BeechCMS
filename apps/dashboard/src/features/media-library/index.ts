// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/** Public API of the media library slice: the browser, the picker dialog, the page's upload pieces and the location helpers. */
export {
  MediaLibraryBrowser,
  type MediaLibraryBrowserProps,
  type MediaLibraryPickMode,
} from "./components/media-library-browser"
export { MediaPickerDialog } from "./components/media-picker-dialog"
export { MediaLibraryDenied } from "./components/media-library-states"
export { MediaStorageMeter } from "./components/media-storage-meter"
export { MediaUploadPanel } from "./components/media-upload-panel"
export { UploadFilesButton } from "./components/upload-files-button"
export {
  useMediaUploadQueue,
  type MediaUploadQueue,
  type MediaUploadQueueOptions,
} from "./hooks/use-media-upload-queue"
export {
  parseMediaLibraryLocation,
  toMediaLibrarySearchParams,
  type MediaLibraryLocation,
} from "./lib/media-library-location"
