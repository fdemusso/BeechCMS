// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import * as React from "react"
import { Separator } from "@/components/ui/separator"
import { ToolbarButton } from "../toolbar-button"
import { Copy as CopyIcon, Export as ExternalLinkIcon, LinkBroken as LinkBreak2Icon } from '@/components/icons'

interface LinkPopoverBlockProps {
  url: string
  onClear: () => void
  onEdit: (e: React.MouseEvent<HTMLButtonElement>) => void
}

export const LinkPopoverBlock: React.FC<LinkPopoverBlockProps> = ({
  url,
  onClear,
  onEdit,
}) => {
  const { t } = useTranslation()
  const [copied, setCopied] = React.useState(false)

  const handleCopy = React.useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      e.preventDefault()
      navigator.clipboard
        .writeText(url)
        .then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1000)
        })
        .catch(console.error)
    },
    [url]
  )

  const handleOpenLink = React.useCallback(() => {
    window.open(url, "_blank", "noopener,noreferrer")
  }, [url])

  return (
    <div className="bg-background flex overflow-hidden rounded p-2 shadow-lg">
      <div className="inline-flex items-center gap-1">
        <ToolbarButton tooltip={t("editor.linkEdit")} onClick={onEdit}>
          {t("editor.linkEdit")}
        </ToolbarButton>
        <Separator orientation="vertical" />
        <ToolbarButton
          tooltip={t("editor.linkOpen")}
          onClick={handleOpenLink}
        >
          <ExternalLinkIcon />
        </ToolbarButton>
        <Separator orientation="vertical" />
        <ToolbarButton tooltip={t("editor.linkClear")} onClick={onClear}>
          <LinkBreak2Icon />
        </ToolbarButton>
        <Separator orientation="vertical" />
        <ToolbarButton
          tooltip={copied ? t("common.copied") : t("editor.linkCopy")}
          onClick={handleCopy}
          tooltipOptions={{
            onPointerDownOutside: (e) => {
              if (e.target === e.currentTarget) e.preventDefault()
            },
          }}
        >
          <CopyIcon />
        </ToolbarButton>
      </div>
    </div>
  )
}
