// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react"
import type { ElementDimensions } from "../hooks/use-drag-resize"
import { useDragResize } from "../hooks/use-drag-resize"
import { ResizeHandle } from "./resize-handle"
import { cn } from "@/lib/utils"
import { ImageLightbox } from "./image-lightbox"
import { ActionButton, ActionWrapper, ImageActions } from "./image-actions"
import { useImageActions } from "../hooks/use-image-actions"
import { InfoCircle as InfoCircledIcon, Refresh as RefreshIcon, Trash as TrashIcon } from '@/components/icons'
import { AltTextDialog } from "./alt-text-dialog"
import { ImageOverlay } from "./image-overlay"
import { Spinner } from "../../../components/spinner"
import { fitImage } from "../fit-image"
import { useImageUpload } from "../hooks/use-image-upload"

interface ImageState {
  imageLoaded: boolean
  isZoomed: boolean
  /** The address that failed to load: a new one gets its own try. */
  unreadableSrc: string | null
  naturalSize: ElementDimensions
}

const MAX_HEIGHT = 600
const MIN_HEIGHT = 120
const MIN_WIDTH = 120

interface ImageStatusProps {
  isUploading: boolean
  error: "load" | "upload" | null
}

const ImageStatus: React.FC<ImageStatusProps> = ({ isUploading, error }) => {
  const { t } = useTranslation()
  return (
    <>
      {isUploading && (
        <div role="status" className="absolute inset-0 flex items-center justify-center">
          <Spinner className="size-7" />
          <span className="sr-only">{t("editor.imageUploading")}</span>
        </div>
      )}

      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-2 text-center">
          <InfoCircledIcon className="text-destructive size-8" />
          <p className="text-muted-foreground mt-2 text-sm">
            {error === "upload" ? t("editor.imageNotUploaded") : t("editor.imageLoadFailed")}
          </p>
        </div>
      )}
    </>
  )
}

interface ImageResizeHandlesProps {
  isResizing: boolean
  activeResizeHandle: "left" | "right" | null
  onResizeStart: (
    direction: "left" | "right"
  ) => (event: React.PointerEvent<HTMLDivElement>) => void
}

const ImageResizeHandles: React.FC<ImageResizeHandlesProps> = ({
  isResizing,
  activeResizeHandle,
  onResizeStart,
}) => (
  <>
    <ResizeHandle
      onPointerDown={onResizeStart("left")}
      className={cn("left-1", {
        hidden: isResizing && activeResizeHandle === "right",
      })}
      isResizing={isResizing && activeResizeHandle === "left"}
    />
    <ResizeHandle
      onPointerDown={onResizeStart("right")}
      className={cn("right-1", {
        hidden: isResizing && activeResizeHandle === "left",
      })}
      isResizing={isResizing && activeResizeHandle === "right"}
    />
  </>
)

interface ImageToolbarProps {
  error: "load" | "upload" | null
  isUploading: boolean
  isResizing: boolean
  shouldMerge: boolean
  isLink: boolean
  onEditAlt?: () => void
  onView: () => void
  onDownload: () => void
  onCopy: () => void
  onCopyLink: () => void
  onRemoveImg: () => void
  onRetry: () => void
}

const ImageToolbar: React.FC<ImageToolbarProps> = ({
  error,
  isUploading,
  isResizing,
  shouldMerge,
  isLink,
  onEditAlt,
  onView,
  onDownload,
  onCopy,
  onCopyLink,
  onRemoveImg,
  onRetry,
}) => {
  const { t } = useTranslation()
  return (
    <>
      {error && (
        <ActionWrapper className="opacity-100">
          {error === "upload" && (
            <ActionButton
              icon={<RefreshIcon />}
              tooltip={t("common.retry")}
              aria-label={t("common.retry")}
              onClick={onRetry}
            />
          )}
          <ActionButton
            icon={<TrashIcon />}
            tooltip={t("media.removeImage")}
            aria-label={t("media.removeImage")}
            onClick={onRemoveImg}
          />
        </ActionWrapper>
      )}

      {!isResizing && !error && !isUploading && (
        <ImageActions
          shouldMerge={shouldMerge}
          isLink={isLink}
          onEditAlt={onEditAlt}
          onView={onView}
          onDownload={onDownload}
          onCopy={onCopy}
          onCopyLink={onCopyLink}
        />
      )}
    </>
  )
}

const getContainerMaxWidth = (container: HTMLElement | null) =>
  container
    ? Number.parseFloat(getComputedStyle(container).getPropertyValue("--editor-width"))
    : Infinity

export const ImageViewBlock: React.FC<NodeViewProps> = ({
  editor,
  node,
  selected,
  updateAttributes,
  deleteNode,
}) => {
  const {
    src,
    width: initialWidth,
    height: initialHeight,
  } = node.attrs

  const { uploadStatus, retryUpload } = useImageUpload(editor, src)
  const isUploading = uploadStatus === "waiting" || uploadStatus === "uploading"

  const [imageState, setImageState] = React.useState<ImageState>({
    imageLoaded: false,
    isZoomed: false,
    unreadableSrc: null,
    naturalSize: { width: initialWidth, height: initialHeight },
  })

  const loadError = imageState.unreadableSrc === src ? "load" : null
  const error = uploadStatus === "failed" ? "upload" : loadError

  const [isEditingAlt, setIsEditingAlt] = React.useState(false)

  const containerRef = React.useRef<HTMLDivElement>(null)
  const [activeResizeHandle, setActiveResizeHandle] = React.useState<
    "left" | "right" | null
  >(null)

  const onDimensionsChange = React.useCallback(
    ({ width, height }: ElementDimensions) => {
      updateAttributes({ width, height })
    },
    [updateAttributes]
  )

  const aspectRatio =
    imageState.naturalSize.width / imageState.naturalSize.height
  const maxWidth = MAX_HEIGHT * aspectRatio
  const containerMaxWidth = getContainerMaxWidth(containerRef.current)

  const { isLink, onView, onDownload, onCopy, onCopyLink } =
    useImageActions({
      editor,
      node,
      src,
      onViewClick: (isZoomed) =>
        setImageState((prev) => ({ ...prev, isZoomed })),
    })

  const {
    currentWidth,
    currentHeight,
    updateDimensions,
    initiateResize,
    isResizing,
  } = useDragResize({
    initialWidth: initialWidth ?? imageState.naturalSize.width,
    initialHeight: initialHeight ?? imageState.naturalSize.height,
    contentWidth: imageState.naturalSize.width,
    contentHeight: imageState.naturalSize.height,
    gridInterval: 0.1,
    onDimensionsChange,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    maxWidth: containerMaxWidth > 0 ? containerMaxWidth : maxWidth,
  })

  const shouldMerge = React.useMemo(() => currentWidth <= 180, [currentWidth])

  const handleImageLoad = React.useCallback(
    (ev: React.SyntheticEvent<HTMLImageElement>) => {
      const img = ev.target as HTMLImageElement
      const newNaturalSize = {
        width: img.naturalWidth,
        height: img.naturalHeight,
      }
      setImageState((prev) => ({
        ...prev,
        naturalSize: newNaturalSize,
        imageLoaded: true,
      }))
      if (initialWidth) return

      // From the file, not from the page: until its first load the image is drawn at the minimum size.
      const size = fitImage(newNaturalSize, getContainerMaxWidth(containerRef.current), MAX_HEIGHT)
      updateAttributes(size)
      updateDimensions(size)
    },
    [initialWidth, updateAttributes, updateDimensions]
  )

  const handleImageError = React.useCallback(() => {
    setImageState((prev) => ({ ...prev, unreadableSrc: src, imageLoaded: true }))
  }, [src])

  const handleResizeStart = React.useCallback(
    (direction: "left" | "right") =>
      (event: React.PointerEvent<HTMLDivElement>) => {
        setActiveResizeHandle(direction)
        initiateResize(direction)(event)
      },
    [initiateResize]
  )

  if (!isResizing && activeResizeHandle !== null) {
    setActiveResizeHandle(null)
  }

  return (
    <NodeViewWrapper
      ref={containerRef}
      data-drag-handle
      className="relative text-center leading-none"
    >
      <div
        className="group/node-image relative mx-auto rounded-md object-contain"
        style={{
          maxWidth: `min(${maxWidth}px, 100%)`,
          width: currentWidth,
          maxHeight: MAX_HEIGHT,
          aspectRatio: `${imageState.naturalSize.width} / ${imageState.naturalSize.height}`,
        }}
      >
        <div
          className={cn(
            "relative flex h-full cursor-default flex-col items-center gap-2 rounded",
            {
              "outline-primary outline-2 outline-offset-1":
                selected || isResizing,
            }
          )}
        >
          <div className="h-full contain-paint">
            <div className="relative h-full">
              <ImageStatus
                isUploading={isUploading}
                error={error}
              />

                <img
                  className={cn(
                    "h-auto rounded object-contain transition-shadow",
                    {
                      "opacity-0": !imageState.imageLoaded || error,
                    }
                  )}
                  style={{
                    maxWidth: `min(100%, ${maxWidth}px)`,
                    minWidth: `${MIN_WIDTH}px`,
                    maxHeight: MAX_HEIGHT,
                  }}
                  width={currentWidth}
                  height={currentHeight}
                  src={src}
                  onError={handleImageError}
                  onLoad={handleImageLoad}
                  alt={node.attrs.alt || ""}
                  title={node.attrs.title || ""}
                  id={node.attrs.id}
                />
              <ImageLightbox
                open={imageState.isZoomed}
                onOpenChange={(open) =>
                  setImageState((prev) => ({ ...prev, isZoomed: open }))
                }
                src={src}
                alt={node.attrs.alt}
                title={node.attrs.title}
              />
            </div>

            {isUploading && <ImageOverlay />}

            {editor.isEditable &&
              imageState.imageLoaded &&
              !error &&
              !isUploading && (
                <ImageResizeHandles
                  isResizing={isResizing}
                  activeResizeHandle={activeResizeHandle}
                  onResizeStart={handleResizeStart}
                />
              )}
          </div>

          <ImageToolbar
            error={error}
            isUploading={isUploading}
            isResizing={isResizing}
            shouldMerge={shouldMerge}
            isLink={isLink}
            onEditAlt={editor.isEditable ? () => setIsEditingAlt(true) : undefined}
            onView={onView}
            onDownload={onDownload}
            onCopy={onCopy}
            onCopyLink={onCopyLink}
            onRemoveImg={deleteNode}
            onRetry={retryUpload}
          />

          {isEditingAlt && (
            <AltTextDialog
              initialValue={{ alt: node.attrs.alt ?? "", decorative: node.attrs.decorative === true }}
              onClose={() => setIsEditingAlt(false)}
              onSave={updateAttributes}
            />
          )}
        </div>
      </div>
    </NodeViewWrapper>
  )
}
