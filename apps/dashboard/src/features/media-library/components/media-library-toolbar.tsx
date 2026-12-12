// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { MAX_MEDIA_FOLDER_DEPTH, MEDIA_LIBRARY_SEARCH_MAX, MEDIA_LIBRARY_TYPES, type MediaLibraryType } from "@beechcms/core"
import { Broom, FolderAdd, Grid, RowVertical, Search } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Toggle } from "@/components/ui/toggle"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { MEDIA_LIBRARY_SORT_OPTIONS, type MediaLibraryLocation } from "../lib/media-library-location"
import type { MediaLibraryViewMode } from "../lib/view-mode-storage"

const SEARCH_DEBOUNCE_MS = 300
const ALL_TYPES = "all"

export interface MediaLibraryToolbarProps {
  readonly location: MediaLibraryLocation
  readonly onLocationChange: (next: MediaLibraryLocation) => void
  readonly viewMode: MediaLibraryViewMode
  readonly onViewModeChange: (mode: MediaLibraryViewMode) => void
  /** Viewers holding media:organize get "New folder". */
  readonly organize: boolean
  /** The current folder is already at the deepest level a folder may have. */
  readonly folderDepthReached: boolean
  readonly onNewFolder: () => void
  /** Below `md` the tree lives in a sheet opened from here. */
  readonly onOpenFolders: () => void
  /** Types the type filter offers; one type or fewer hides the filter. Defaults to every library type. */
  readonly types?: readonly MediaLibraryType[]
  /** The Unused toggle; the picker leaves it out. Defaults to true. */
  readonly showUnused?: boolean
}

const sortKey = (sort: string, order: string) => `${sort}:${order}`
const sortLabelKey = (sort: string, order: string) =>
  `mediaLibrary.toolbar.sort.${sort}${order === "asc" ? "Asc" : "Desc"}`

export function MediaLibraryToolbar({
  location,
  onLocationChange,
  viewMode,
  onViewModeChange,
  organize,
  folderDepthReached,
  onNewFolder,
  onOpenFolders,
  types = MEDIA_LIBRARY_TYPES,
  showUnused = true,
}: MediaLibraryToolbarProps) {
  const { t } = useTranslation()
  const [searchInput, setSearchInput] = useState(location.search)
  // The last term this toolbar sent up: a different `location.search` came from outside (clear filters, Back).
  const emittedSearch = useRef(location.search)

  useEffect(() => {
    if (location.search === emittedSearch.current) return
    emittedSearch.current = location.search
    setSearchInput(location.search)
  }, [location.search])

  useEffect(() => {
    const term = searchInput.trim()
    if (term === location.search) return
    const timer = setTimeout(() => {
      emittedSearch.current = term
      onLocationChange({ ...location, search: term })
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [searchInput, location, onLocationChange])

  const newFolderButton = (
    <Button variant="outline" disabled={folderDepthReached} onClick={onNewFolder}>
      <FolderAdd className="size-4" />
      {t("mediaLibrary.toolbar.newFolder")}
    </Button>
  )

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" className="md:hidden" onClick={onOpenFolders}>
        {t("mediaLibrary.toolbar.folders")}
      </Button>

      <InputGroup className="w-full sm:w-64">
        <InputGroupAddon>
          <Search className="size-4" />
        </InputGroupAddon>
        <InputGroupInput
          value={searchInput}
          maxLength={MEDIA_LIBRARY_SEARCH_MAX}
          placeholder={t("mediaLibrary.toolbar.search")}
          aria-label={t("mediaLibrary.toolbar.search")}
          onChange={(event) => setSearchInput(event.target.value)}
        />
      </InputGroup>

      {types.length > 1 && (
        <Select
          value={location.type !== null && types.includes(location.type) ? location.type : ALL_TYPES}
          onValueChange={(value) => onLocationChange({ ...location, type: types.find((type) => type === value) ?? null })}
        >
          <SelectTrigger className="w-40" aria-label={t("mediaLibrary.toolbar.type.label")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_TYPES}>{t("mediaLibrary.toolbar.type.all")}</SelectItem>
            {types.map((type: MediaLibraryType) => (
              <SelectItem key={type} value={type}>
                {t(`mediaLibrary.toolbar.type.${type}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {showUnused && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Toggle
              variant="outline"
              pressed={location.unused}
              onPressedChange={(unused) => onLocationChange({ ...location, unused })}
            >
              <Broom className="size-4" />
              {t("mediaLibrary.toolbar.unused")}
            </Toggle>
          </TooltipTrigger>
          <TooltipContent>{t("mediaLibrary.toolbar.unusedHint")}</TooltipContent>
        </Tooltip>
      )}

      <Select
        value={sortKey(location.sort, location.order)}
        onValueChange={(value) => {
          const chosen = MEDIA_LIBRARY_SORT_OPTIONS.find((option) => sortKey(option.sort, option.order) === value)
          if (chosen) onLocationChange({ ...location, sort: chosen.sort, order: chosen.order })
        }}
      >
        <SelectTrigger className="w-44" aria-label={t("mediaLibrary.toolbar.sort.label")}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {MEDIA_LIBRARY_SORT_OPTIONS.map((option) => (
            <SelectItem key={sortKey(option.sort, option.order)} value={sortKey(option.sort, option.order)}>
              {t(sortLabelKey(option.sort, option.order))}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <ToggleGroup
        type="single"
        variant="outline"
        value={viewMode}
        aria-label={t("mediaLibrary.toolbar.view.label")}
        onValueChange={(value) => {
          if (value === "grid" || value === "list") onViewModeChange(value)
        }}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <ToggleGroupItem value="grid" aria-label={t("mediaLibrary.toolbar.view.grid")}>
              <Grid className="size-4" />
            </ToggleGroupItem>
          </TooltipTrigger>
          <TooltipContent>{t("mediaLibrary.toolbar.view.grid")}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <ToggleGroupItem value="list" aria-label={t("mediaLibrary.toolbar.view.list")}>
              <RowVertical className="size-4" />
            </ToggleGroupItem>
          </TooltipTrigger>
          <TooltipContent>{t("mediaLibrary.toolbar.view.list")}</TooltipContent>
        </Tooltip>
      </ToggleGroup>

      {organize &&
        (folderDepthReached ? (
          <Tooltip>
            <TooltipTrigger asChild>
              {/* A disabled button swallows pointer events; the span keeps the tooltip reachable. */}
              <span className="inline-flex">{newFolderButton}</span>
            </TooltipTrigger>
            <TooltipContent>{t("mediaLibrary.toolbar.tooDeep", { max: MAX_MEDIA_FOLDER_DEPTH })}</TooltipContent>
          </Tooltip>
        ) : (
          newFolderButton
        ))}
    </div>
  )
}
