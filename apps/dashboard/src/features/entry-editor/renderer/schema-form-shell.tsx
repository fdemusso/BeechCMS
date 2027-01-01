// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.

import { useState, useEffect, useLayoutEffect, useRef } from "react"
import type { ReactNode } from "react"
import { ChevronDown, Loader as Loader2, Edit as Pencil, Trash2, Layout as LayoutTemplate } from '@/components/icons'
import type { Seed } from "@beechcms/core"
import { usePermissions } from "@/features/shared/hooks/use-permissions"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ScrollArea } from "@/components/ui/scroll-area"
import { BuilderPane } from "../builder/builder-pane"
import { FOOTER_RADIUS } from "../builder/footer-style"
import { ButtonGroup } from "@/components/ui/button-group"
import { useAnimatedModeHeight } from "./use-animated-mode-height"
import { clearLayoutDraft, loadLayoutDraft } from "../builder/layout-draft-storage"
import { ReferencedByPanel } from "@/features/backrefs"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { PendingValuesContext } from "@/components/fields/hooks/use-pending-values"
import { LayoutRenderer } from "./layout-renderer"
import type { SchemaFormViewModel } from "./schema-form-view-model"

// ============================================================================
// TYPES & INTERFACES
// ============================================================================

export interface SchemaFormShellProps {
  readonly vm: SchemaFormViewModel
  readonly open: boolean
}

// ============================================================================
// BODY FRAGMENTS (no own <Dialog> — rendered inside the single stable shell dialog)
// ============================================================================

function ShellSkeletonBody() {
  return (
    <ScrollArea className="flex-1 max-h-[calc(100vh-12rem)]">
      <div className="px-6 pt-4 pb-4 space-y-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="min-h-[30vh] w-full rounded-lg" />
      </div>
    </ScrollArea>
  )
}

interface ShellMessageBodyProps {
  readonly message: string
  readonly onClose: () => void
  readonly t: SchemaFormViewModel["t"]
}

function ShellMessageBody({ message, onClose, t }: ShellMessageBodyProps) {
  return (
    <ScrollArea className="flex-1 max-h-[calc(100vh-12rem)]">
      <div className="px-6 pt-4 pb-4">
        <div className="rounded-lg border border-destructive bg-destructive/10 p-4">
          <p className="text-status-danger-foreground">{message}</p>
          <Button variant="outline" className="mt-2" onClick={onClose}>
            {t("common.action.close")}
          </Button>
        </div>
      </div>
    </ScrollArea>
  )
}

// ============================================================================
// MAIN SHELL COMPONENT
// ============================================================================

export function SchemaFormShell({ vm, open }: SchemaFormShellProps) {
  // `Esc` cancels a layout-builder drag; without this it would also close the dialog and drop the layout.
  const [isBuilderDragging, setIsBuilderDragging] = useState(false)
  const {
    t,
    title,
    isCreate,
    isDraftContext,
    seed,
    isSeedLoading,
    isLoadingEntry,
    errorEntry,
    notFoundLabel,
    showDiscardConfirm,
    setShowDiscardConfirm,
    effectiveDraftContext,
    hasPendingDraftNotice,
    isDiscarding,
    isDeleting,
    isPublishing,
    formData,
    fieldErrors,
    hasRestrictedRefs,
    setHasRestrictedRefs,
    builderMode,
    setBuilderMode,
    canEditLayoutFlag,
    closeGuard,
    branchById,
    layout,
    handleInputChange,
    goBack,
    navigate,
    handlePublishDraft,
    handleDiscardDraft,
    handleDelete,
    handleSubmit,
    isBusy,
    hasPendingValues,
    reportPendingValue,
    saveLabel,
    hasSaveDropdown,
    capabilities,
    dangerZoneSlot,
    schemaSlug,
    entryId,
    headerSlot,
    localization,
    formLeadSlot,
  } = vm

  const modeHeightRef = useAnimatedModeHeight(builderMode)

  // Closing by X, overlay or Esc plays the exit fade before the route changes: the route change unmounts
  // the dialog, which would otherwise vanish at once. The route change is made when the fade has ended, not
  // on a timer started with it: the list behind redraws on every route change, and that redraw, landing
  // mid-fade, froze the animation and cut it off. A form with unsaved changes asks before the fade starts.
  const FADE_FALLBACK_MS = 500
  const [closing, setClosing] = useState(false)
  const closeTimerRef = useRef<number | undefined>(undefined)
  const finishClose = () => {
    window.clearTimeout(closeTimerRef.current)
    goBack()
  }
  const fadeOut = () => {
    setClosing(true)
    window.clearTimeout(closeTimerRef.current)
    // Only if the fade never reports its end (animations switched off, a hidden tab).
    closeTimerRef.current = window.setTimeout(goBack, FADE_FALLBACK_MS)
  }
  const requestClose = () => {
    if (closeGuard.requestClose()) fadeOut()
  }
  const leaveWithoutSaving = () => {
    if (closeGuard.leave()) fadeOut()
  }
  // A route change can still be held while the dialog fades out (back button): it has to come back.
  const isRouteHeld = closeGuard.blocker.state === "blocked"
  useEffect(() => {
    if (isRouteHeld) setClosing(false)
  }, [isRouteHeld])
  // The host keeps the dialog mounted for a moment after the route closes it. Reopened in that window it is the
  // same instance, and a `closing` left on from the last close would keep it shut for good.
  useEffect(() => {
    if (!open) return
    window.clearTimeout(closeTimerRef.current)
    setClosing(false)
  }, [open])
  useEffect(() => () => window.clearTimeout(closeTimerRef.current), [])

  const [activeTabId, setActiveTabId] = useState(() => layout?.tabs[0]?.id ?? "")

  useEffect(() => {
    if (!layout) return
    const exists = layout.tabs.some((t) => t.id === activeTabId) || (!!dangerZoneSlot && activeTabId === "__danger_zone__")
    if (!exists && layout.tabs.length > 0) {
      setActiveTabId(layout.tabs[0].id)
    }
  }, [layout, activeTabId, dangerZoneSlot])

  const isLoading = isSeedLoading || (!!entryId && isLoadingEntry)
  const isNotFound = !isLoading && !seed
  const isError = !isLoading && !!seed && !!entryId && !!errorEntry

  const { can } = usePermissions()
  const canUpdate = can('content:update', seed?.slug ?? vm.schemaSlug)

  // A reload cuts layout work short and leaves its draft in session storage (leaving the builder on purpose
  // removes it). Pick the work up where it stopped: reopen the builder, which restores the draft. Once per
  // dialog, before paint, so the form never flashes. A draft the server layout has outgrown is dropped.
  const resumedLayoutRef = useRef(false)
  useLayoutEffect(() => {
    if (resumedLayoutRef.current || !seed || builderMode) return
    if (!capabilities.layoutBuilder || !canEditLayoutFlag) return
    resumedLayoutRef.current = true
    const { status } = loadLayoutDraft(seed as Seed)
    if (status === "ready") setBuilderMode(true)
    else if (status === "stale") clearLayoutDraft(seed.slug)
  }, [seed, builderMode, capabilities.layoutBuilder, canEditLayoutFlag, setBuilderMode])

  // Lives outside the animated content wrapper: that wrapper carries a transform while it fades in, which would
  // make it the containing block of this absolutely positioned bar and park it below the header until the end.
  const toolbar: ReactNode = (isLoading || isNotFound || isError) ? null : (
    <div className="absolute top-2 right-10 flex items-center gap-1">
      {headerSlot}
      {vm.isReadOnly && (
        <Tooltip>
          {canUpdate ? (
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => vm.setIsReadOnly?.(false)}
              >
                <Pencil className="size-4" />
                <span className="sr-only">{t("content.editor.switchToEdit")}</span>
              </Button>
            </TooltipTrigger>
          ) : (
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled
                >
                  <Pencil className="size-4" />
                  <span className="sr-only">{t("content.editor.switchToEdit")}</span>
                </Button>
              </span>
            </TooltipTrigger>
          )}
          <TooltipContent side="bottom">
            {canUpdate ? t("content.editor.switchToEdit") : t("content.editor.noUpdatePermission")}
          </TooltipContent>
        </Tooltip>
      )}

      {capabilities.layoutBuilder && canEditLayoutFlag && seed && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={builderMode}
              onClick={() => setBuilderMode(true)}
            >
              <LayoutTemplate className="size-4" />
              <span className="sr-only">{t("layoutBuilder.editLayout")}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {t("layoutBuilder.editLayout")}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  )

  let body: ReactNode
  if (isLoading) {
    body = <ShellSkeletonBody />
  } else if (isNotFound) {
    body = <ShellMessageBody message={notFoundLabel} onClose={requestClose} t={t} />
  } else if (isError) {
    body = <ShellMessageBody message={errorEntry!} onClose={requestClose} t={t} />
  } else {
    body = (
      <>
        {capabilities.layoutBuilder && builderMode && seed ? (
          <BuilderPane
            seed={seed as Seed}
            branchById={branchById}
            onClose={() => setBuilderMode(false)}
            onDraggingChange={setIsBuilderDragging}
          />
        ) : null}

        <form
          className={`flex-1 flex flex-col min-h-0 ${builderMode ? 'hidden' : ''}`}
          onSubmit={handleSubmit}
        >
          <ScrollArea className="flex-1 max-h-[calc(100vh-12rem)]">
            <div className="px-6 pt-4 pb-4 space-y-4">
            {formLeadSlot}

            {capabilities.drafts && (effectiveDraftContext || (isCreate && isDraftContext)) && (
              <div className="flex items-center gap-3 rounded-control border border-status-warning/30 bg-status-warning-soft px-4 py-3 text-sm text-status-warning-foreground">
                <span>{t("content.editor.draftModeNotice")}</span>
              </div>
            )}

            {capabilities.drafts && !effectiveDraftContext && hasPendingDraftNotice && (
              <div className="flex flex-wrap items-center gap-3 rounded-control border border-status-warning/30 bg-status-warning-soft px-4 py-3 text-sm text-status-warning-foreground">
                <span className="flex-1">{t("content.editor.pendingDraftNotice")}</span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="border-status-warning text-status-warning-foreground hover:bg-status-warning-soft"
                    onClick={() => navigate(`/content/${schemaSlug}/${entryId}`, { state: { isDraftContext: true }, replace: true })}
                  >
                    {t("content.editor.editDraft")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="border-status-warning text-status-warning-foreground hover:bg-status-warning-soft"
                    onClick={() => setShowDiscardConfirm(true)}
                    disabled={isDiscarding}
                  >
                    {t("content.editor.discardDraft.label")}
                  </Button>
                </div>
              </div>
            )}

            {layout != null && (
              <PendingValuesContext value={reportPendingValue}>
                <LayoutRenderer
                  layout={layout}
                  branchById={branchById}
                  formData={formData}
                  fieldErrors={fieldErrors}
                  onChange={handleInputChange}
                  dangerZoneSlot={capabilities.dangerZone && !isCreate ? dangerZoneSlot : undefined}
                  dangerZoneLabel={t("content.editor.tabs.dangerZone")}
                  activeTabId={activeTabId}
                  onActiveTabChange={setActiveTabId}
                  isReadOnly={vm.isReadOnly}
                  localization={localization}
                  keepTabsMounted={hasPendingValues}
                />
              </PendingValuesContext>
            )}

            {capabilities.backrefs && !isCreate && schemaSlug && entryId && (
              <ReferencedByPanel
                // The form stays mounted (hidden) while the layout builder is open; remounting on each switch
                // brings the panel back closed instead of as the user left it.
                key={builderMode ? "builder" : "form"}
                targetSlug={schemaSlug}
                targetId={entryId}
                onRestrictsChange={setHasRestrictedRefs}
              />
            )}
            </div>
          </ScrollArea>

          {activeTabId !== "__danger_zone__" && !vm.isReadOnly && (
            // Same row as the layout builder's footer: outline buttons, normal weight, capped radius.
            <div className="flex-shrink-0 flex items-center justify-end px-6 py-4">
              <ButtonGroup>
                {capabilities.delete && !isCreate && !effectiveDraftContext && (
                  <ButtonGroup>
                    {hasRestrictedRefs ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-flex">
                            <Button type="button" variant="outline" size="icon" className={FOOTER_RADIUS} disabled aria-label={t("common.action.delete", "Delete")}>
                              <Trash2 />
                            </Button>
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>
                          {t("backrefs.deleteBlocked")}
                        </TooltipContent>
                      </Tooltip>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className={`${FOOTER_RADIUS} hover:[&_svg]:text-status-danger-foreground [&_svg]:transition-colors`}
                        aria-label={t("common.action.delete", "Delete")}
                        disabled={isDeleting}
                        onClick={handleDelete}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </ButtonGroup>
                )}

                <ButtonGroup>
                  <Button type="submit" variant="outline" className={`${FOOTER_RADIUS} font-normal`} disabled={isBusy || hasPendingValues}>
                    {(isBusy || hasPendingValues) && <Loader2 className="mr-2 size-4 animate-spin" />}
                    {saveLabel}
                  </Button>
                  {capabilities.drafts && hasSaveDropdown && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button type="button" variant="outline" size="icon" className={FOOTER_RADIUS} disabled={isBusy || hasPendingValues}>
                          <ChevronDown />
                          <span className="sr-only">{t("common.openMenu")}</span>
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={handlePublishDraft} disabled={isPublishing}>
                          {isPublishing && <Loader2 className="mr-2 size-3 animate-spin" />}
                          {t("content.editor.publishDraft")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-status-danger-foreground"
                          onClick={() => setShowDiscardConfirm(true)}
                        >
                          {t("content.editor.discardDraft.label")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </ButtonGroup>
              </ButtonGroup>
            </div>
          )}
        </form>
      </>
    )
  }

  return (
    <>
      <Dialog open={open && !closing} onOpenChange={(isOpen) => { if (!isOpen) requestClose() }}>
        <DialogContent
          // The overlay fades as long as the content (its default is 100ms against the content's 200ms), so the
          // blurred backdrop does not snap away while the dialog is still half visible.
                    className="flex flex-col max-h-[calc(100vh-2rem)] p-0 data-open:zoom-in-100 data-closed:zoom-out-100 sm:max-w-2xl md:max-w-4xl"
          onOpenAutoFocus={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => { if (isBuilderDragging) e.preventDefault() }}
          onAnimationEnd={(e) => {
            // The content's own exit, not an animation of something inside it.
            if (closing && e.target === e.currentTarget) finishClose()
          }}
        >
          <DialogHeader className="px-6 pt-6 pb-2 flex-shrink-0">
            <DialogTitle>
              {isLoading ? <Skeleton className="h-6 w-48" /> : (title || t("common.error"))}
            </DialogTitle>
          </DialogHeader>
          {toolbar}
          <div
            // Keyed on loading: when the data arrives the content fades in over the skeleton instead of
            // popping in, which also hides how long the load took.
            key={isLoading ? "loading" : "ready"}
            ref={modeHeightRef}
            className="flex min-h-0 flex-col animate-in fade-in-0 duration-(--duration-enter) data-[resizing]:[&_.overflow-y-auto]:overflow-y-hidden! data-[resizing]:[&_[data-slot=scroll-area-viewport]]:overflow-hidden! data-[resizing]:[&_[data-slot=scroll-area-scrollbar]]:hidden"
          >
            {body}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={isRouteHeld || (open && closeGuard.isAsking)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("content.editor.unsaved.title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("content.editor.unsavedDesc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={closeGuard.stay}>
              {t("content.editor.stay")}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={leaveWithoutSaving}
            >
              {t("content.editor.exitWithout")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {capabilities.drafts && (
        <AlertDialog open={showDiscardConfirm} onOpenChange={setShowDiscardConfirm}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("content.editor.discardDraft.title")}</AlertDialogTitle>
              <AlertDialogDescription>{t("content.editor.discardDraftDesc")}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => setShowDiscardConfirm(false)}>
                {t("content.editor.stay")}
              </AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={handleDiscardDraft} disabled={isDiscarding}>
                {isDiscarding ? <Loader2 className="mr-1 size-4 animate-spin" /> : null}
                {t("content.editor.discardDraft.label")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  )
}
