// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Copy as ClipboardCopyIcon, Edit as PencilIcon, More as DotsHorizontalIcon, Download as DownloadIcon, Link2 as Link2Icon, Size as SizeIcon } from '@/components/icons'
import { ActionWrapper } from "./action-wrapper"
import { ActionButton } from "./action-button"
import { cn } from "@/lib/utils"

export { ActionWrapper, ActionButton }

interface ImageActionsProps {
  shouldMerge?: boolean
  isLink?: boolean
  /** Absent when the editor is read-only, and so is its action. */
  onEditAlt?: () => void
  onView?: () => void
  onDownload?: () => void
  onCopy?: () => void
  onCopyLink?: () => void
}

type ActionKey = "onEditAlt" | "onView" | "onDownload" | "onCopy" | "onCopyLink"

const ActionItems: Array<{
  key: ActionKey
  icon: React.ReactNode
  labelKey: string
  isLink?: boolean
}> = [
  {
    key: "onEditAlt",
    icon: <PencilIcon />,
    labelKey: "editor.editAltText",
  },
  {
    key: "onView",
    icon: <SizeIcon />,
    labelKey: "editor.viewImage",
  },
  {
    key: "onDownload",
    icon: <DownloadIcon />,
    labelKey: "editor.downloadImage",
  },
  {
    key: "onCopy",
    icon: <ClipboardCopyIcon />,
    labelKey: "editor.copyImage",
  },
  {
    key: "onCopyLink",
    icon: <Link2Icon />,
    labelKey: "editor.copyImageLink",
    isLink: true,
  },
]

export const ImageActions: React.FC<ImageActionsProps> = ({
  shouldMerge = false,
  isLink = false,
  ...actions
}) => {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = React.useState(false)

  const handleAction = React.useCallback(
    (e: React.MouseEvent, action: (() => void) | undefined) => {
      e.preventDefault()
      e.stopPropagation()
      action?.()
    },
    []
  )

  const filteredActions = ActionItems.filter(
    (item) => actions[item.key] && (isLink || !item.isLink)
  )

  return (
    <ActionWrapper className={cn({ "opacity-100": isOpen })}>
      {shouldMerge ? (
        <DropdownMenu open={isOpen} onOpenChange={setIsOpen}>
          <DropdownMenuTrigger asChild>
            <ActionButton
              icon={<DotsHorizontalIcon />}
              tooltip={t("common.openMenu")}
              aria-label={t("common.openMenu")}
              onClick={(e) => e.preventDefault()}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56" align="end">
            {filteredActions.map(({ key, icon, labelKey }) => (
              <DropdownMenuItem
                key={key}
                onClick={(e) => handleAction(e, actions[key])}
              >
                <div className="flex flex-row items-center gap-2">
                  {icon}
                  <span>{t(labelKey)}</span>
                </div>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        filteredActions.map(({ key, icon, labelKey }) => (
          <ActionButton
            key={key}
            icon={icon}
            tooltip={t(labelKey)}
            aria-label={t(labelKey)}
            onClick={(e) => handleAction(e, actions[key])}
          />
        ))
      )}
    </ActionWrapper>
  )
}

ImageActions.displayName = "ImageActions"
