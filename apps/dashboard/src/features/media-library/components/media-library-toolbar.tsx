// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { MAX_MEDIA_FOLDER_DEPTH, MEDIA_LIBRARY_SEARCH_MAX, MEDIA_LIBRARY_TYPES, type MediaLibraryType } from "@beechcms/core"
import { Broom, ChevronDown, DocumentUpload, FolderAdd, Grid, Plus, RowVertical, SortV } from "@/components/icons"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import { SearchBar, ToolbarStrip, useToolbarSearch } from "@/features/content-toolbar"
import { cn } from "@/lib/utils"
import { DEFAULT_MEDIA_LIBRARY_LOCATION, MEDIA_LIBRARY_SORT_OPTIONS, type MediaLibraryLocation } from "../lib/media-library-location"
import type { MediaLibraryViewMode } from "../lib/view-mode-storage"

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
  /** Where the viewer is and how to jump elsewhere: the folder picker, at the start of the left side. */
  readonly leading?: ReactNode
  /** Present when the viewer holds media:upload: the upload action. */
  readonly onUploadFiles?: (files: readonly File[]) => void
  /** The `accept` attribute of the upload input: the picker narrows it to what its field takes. */
  readonly uploadAccept?: string
  /** In a dialog the footer holds the one filled button, so Upload is outlined. Defaults to "page". */
  readonly surface?: "page" | "dialog"
  /** Types the type filter offers; one type or fewer hides the filter. Defaults to every library type. */
  readonly types?: readonly MediaLibraryType[]
  /** The Unused toggle; the picker leaves it out. Defaults to true. */
  readonly showUnused?: boolean
}

const SEARCH_DEBOUNCE_MS = 300

const sortKey = (sort: string, order: string) => `${sort}:${order}`
const sortLabelKey = (sort: string, order: string) =>
  `mediaLibrary.toolbar.sort.${sort}${order === "asc" ? "Asc" : "Desc"}`

const TAB_CLASS = "flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm transition-colors"

/** Search, sort, filters and the primary action of the library, laid out like the content toolbar. */
export function MediaLibraryToolbar({
  location,
  onLocationChange,
  viewMode,
  onViewModeChange,
  organize,
  folderDepthReached,
  onNewFolder,
  leading,
  onUploadFiles,
  uploadAccept,
  surface = "page",
  types = MEDIA_LIBRARY_TYPES,
  showUnused = true,
}: MediaLibraryToolbarProps) {
  const { t } = useTranslation()
  const uploadInputRef = useRef<HTMLInputElement>(null)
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

  const search = useToolbarSearch({
    searchValue: searchInput,
    onSearchChange: (value) => setSearchInput(value.slice(0, MEDIA_LIBRARY_SEARCH_MAX)),
  })

  const activeType = location.type !== null && types.includes(location.type) ? location.type : null
  const sortIsActive = location.sort !== DEFAULT_MEDIA_LIBRARY_LOCATION.sort || location.order !== DEFAULT_MEDIA_LIBRARY_LOCATION.order

  const handleUploadChange = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = [...(event.target.files ?? [])]
    // Reset so picking the same file twice fires change again.
    event.target.value = ""
    if (picked.length > 0) onUploadFiles?.(picked)
  }

  const newFolderLabel = t("mediaLibrary.toolbar.newFolder")
  const tooDeepHint = t("mediaLibrary.toolbar.tooDeep", { max: MAX_MEDIA_FOLDER_DEPTH })

  const renderPrimaryAction = () => {
    if (onUploadFiles) {
      return (
        <div className="inline-flex">
          <Button
            type="button"
            variant={surface === "dialog" ? "outline" : "default"}
            size="sm"
            className={organize ? "gap-1.5 rounded-r-none bg-clip-border" : "gap-1.5"}
            onClick={() => uploadInputRef.current?.click()}
          >
            <DocumentUpload className="size-4" />
            {t("mediaLibrary.upload.button")}
          </Button>
          {organize && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  className="rounded-l-none border-l-primary-foreground/20 bg-clip-border px-1.5"
                  aria-label={t("toolbar.newEntry.moreOptions")}
                >
                  <ChevronDown className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <Tooltip>
                  <TooltipTrigger asChild>
                    {/* A disabled item swallows pointer events; the span keeps the tooltip reachable. */}
                    <span className="block">
                      <DropdownMenuItem disabled={folderDepthReached} onSelect={onNewFolder}>
                        <FolderAdd className="size-4" />
                        {newFolderLabel}
                      </DropdownMenuItem>
                    </span>
                  </TooltipTrigger>
                  {folderDepthReached && <TooltipContent side="left">{tooDeepHint}</TooltipContent>}
                </Tooltip>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )
    }
    if (!organize) return null
    const button = (
      <Button type="button" size="sm" className="gap-1.5" disabled={folderDepthReached} onClick={onNewFolder}>
        <Plus className="size-4" />
        {newFolderLabel}
      </Button>
    )
    if (!folderDepthReached) return button
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex">{button}</span>
        </TooltipTrigger>
        <TooltipContent side="bottom">{tooDeepHint}</TooltipContent>
      </Tooltip>
    )
  }

  return (
    <ToolbarStrip surface={surface}>
      <div className="flex items-center justify-between gap-2">
        {/* Left: where to look, like the view tabs of the content editor. */}
        <div className="flex min-w-0 items-center gap-1">
          {leading}
          {leading && types.length > 1 && <Separator orientation="vertical" className="mx-2 data-[orientation=vertical]:h-5" />}
          {types.length > 1 && (
            // The padding gives the scrollbar its own line under the tabs; the margin keeps the row's height.
            <ScrollArea type="auto" className="-mb-2.5 min-w-0" viewportProps={{ className: "pb-2.5" }}>
              <div role="tablist" aria-label={t("mediaLibrary.toolbar.type.label")} className="flex w-max items-center gap-0.5">
                {[null, ...types].map((type) => {
                  const selected = type === activeType
                  return (
                    <button
                      key={type ?? "all"}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      className={cn(TAB_CLASS, selected ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}
                      onClick={(event) => {
                        // A tab cut by the edge comes fully into view once chosen.
                        event.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" })
                        onLocationChange({ ...location, type })
                      }}
                    >
                      {t(`mediaLibrary.toolbar.type.${type ?? "all"}`)}
                    </button>
                  )
                })}
              </div>
              <ScrollBar orientation="horizontal" className="data-horizontal:h-1.5" />
            </ScrollArea>
          )}
        </div>

        {/* Right: tools, then the primary action. */}
        <div className="flex shrink-0 items-center gap-2">
          {showUnused && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant={location.unused ? "secondary" : "ghost"}
                  size="icon-sm"
                  aria-pressed={location.unused}
                  aria-label={t("mediaLibrary.toolbar.unused")}
                  onClick={() => onLocationChange({ ...location, unused: !location.unused })}
                >
                  <Broom className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">{t("mediaLibrary.toolbar.unusedHint")}</TooltipContent>
            </Tooltip>
          )}

          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant={sortIsActive ? "secondary" : "ghost"}
                    size="icon-sm"
                    aria-label={t("mediaLibrary.toolbar.sort.label")}
                  >
                    <SortV className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="top">{t("mediaLibrary.toolbar.sort.label")}</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>{t("mediaLibrary.toolbar.sort.label")}</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={sortKey(location.sort, location.order)}
                onValueChange={(value) => {
                  const chosen = MEDIA_LIBRARY_SORT_OPTIONS.find((option) => sortKey(option.sort, option.order) === value)
                  if (chosen) onLocationChange({ ...location, sort: chosen.sort, order: chosen.order })
                }}
              >
                {MEDIA_LIBRARY_SORT_OPTIONS.map((option) => (
                  <DropdownMenuRadioItem key={sortKey(option.sort, option.order)} value={sortKey(option.sort, option.order)}>
                    {t(sortLabelKey(option.sort, option.order))}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          <SearchBar
            isSearchOpen={search.isSearchOpen}
            searchValue={searchInput}
            searchInputRef={search.searchInputRef}
            handleSearchSubmit={search.handleSearchSubmit}
            onSearchChange={(value) => setSearchInput(value.slice(0, MEDIA_LIBRARY_SEARCH_MAX))}
            handleSearchBlur={search.handleSearchBlur}
            handleSearchClose={search.handleSearchClose}
            handleSearchOpen={search.handleSearchOpen}
          />

          <ToggleGroup
            type="single"
            value={viewMode}
            aria-label={t("mediaLibrary.toolbar.view.label")}
            onValueChange={(value) => {
              if (value === "grid" || value === "list") onViewModeChange(value)
            }}
          >
            <Tooltip>
              <TooltipTrigger asChild>
                <ToggleGroupItem value="grid" size="sm" aria-label={t("mediaLibrary.toolbar.view.grid")}>
                  <Grid className="size-4" />
                </ToggleGroupItem>
              </TooltipTrigger>
              <TooltipContent side="top">{t("mediaLibrary.toolbar.view.grid")}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <ToggleGroupItem value="list" size="sm" aria-label={t("mediaLibrary.toolbar.view.list")}>
                  <RowVertical className="size-4" />
                </ToggleGroupItem>
              </TooltipTrigger>
              <TooltipContent side="top">{t("mediaLibrary.toolbar.view.list")}</TooltipContent>
            </Tooltip>
          </ToggleGroup>

          {renderPrimaryAction()}
          {onUploadFiles && <input ref={uploadInputRef} type="file" accept={uploadAccept} multiple hidden onChange={handleUploadChange} />}
        </div>
      </div>
    </ToolbarStrip>
  )
}
