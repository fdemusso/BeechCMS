// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import type { Editor } from "@tiptap/react"
import type { toggleVariants } from "@/components/ui/toggle"
import type { VariantProps } from "class-variance-authority"
import { ArrowDown as CaretDownIcon, Check as CheckIcon, TextSquare as TextColorIcon } from '@/components/icons'
import { ToolbarButton } from "../toolbar-button"
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"

interface ColorItem {
  cssVar: string
  labelKey: string
}

interface ColorPalette {
  label: string
  colors: ColorItem[]
  inverse: string
}

const COLORS: ColorPalette[] = [
  {
    label: "Palette 1",
    inverse: "var(--background)",
    colors: [
      { cssVar: "var(--foreground)", labelKey: "editor.color.default" },
      { cssVar: "var(--mt-accent-bold-blue)", labelKey: "editor.color.boldBlue" },
      { cssVar: "var(--mt-accent-bold-teal)", labelKey: "editor.color.boldTeal" },
      { cssVar: "var(--mt-accent-bold-green)", labelKey: "editor.color.boldGreen" },
      { cssVar: "var(--mt-accent-bold-orange)", labelKey: "editor.color.boldOrange" },
      { cssVar: "var(--mt-accent-bold-red)", labelKey: "editor.color.boldRed" },
      { cssVar: "var(--mt-accent-bold-purple)", labelKey: "editor.color.boldPurple" },
    ],
  },
  {
    label: "Palette 2",
    inverse: "hsl(var(--background))",
    colors: [
      { cssVar: "var(--mt-accent-gray)", labelKey: "editor.color.gray" },
      { cssVar: "var(--mt-accent-blue)", labelKey: "editor.color.blue" },
      { cssVar: "var(--mt-accent-teal)", labelKey: "editor.color.teal" },
      { cssVar: "var(--mt-accent-green)", labelKey: "editor.color.green" },
      { cssVar: "var(--mt-accent-orange)", labelKey: "editor.color.orange" },
      { cssVar: "var(--mt-accent-red)", labelKey: "editor.color.red" },
      { cssVar: "var(--mt-accent-purple)", labelKey: "editor.color.purple" },
    ],
  },
  {
    label: "Palette 3",
    inverse: "var(--foreground)",
    colors: [
      { cssVar: "#f5f5f5", labelKey: "editor.color.lightGray" }, // design-ok: text colour offered to the user, stored as data
      { cssVar: "var(--mt-accent-blue-subtler)", labelKey: "editor.color.subtleBlue" },
      { cssVar: "var(--mt-accent-teal-subtler)", labelKey: "editor.color.subtleTeal" },
      { cssVar: "var(--mt-accent-green-subtler)", labelKey: "editor.color.subtleGreen" },
      { cssVar: "var(--mt-accent-yellow-subtler)", labelKey: "editor.color.subtleYellow" },
      { cssVar: "var(--mt-accent-red-subtler)", labelKey: "editor.color.subtleRed" },
      { cssVar: "var(--mt-accent-purple-subtler)", labelKey: "editor.color.subtlePurple" },
    ],
  },
]

const MemoizedColorButton = React.memo<{
  color: ColorItem
  isSelected: boolean
  inverse: string
  onClick: (value: string) => void
}>(({ color, isSelected, inverse, onClick }) => {
  const { t } = useTranslation()
  const label = t(color.labelKey)

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <ToggleGroupItem
          tabIndex={0}
          className="relative size-7 rounded-md p-0"
          value={color.cssVar}
          aria-label={label}
          style={{ backgroundColor: color.cssVar }}
          onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
            e.preventDefault()
            onClick(color.cssVar)
          }}
        >
          {isSelected && (
            <CheckIcon
              className="absolute inset-0 m-auto size-6"
              style={{ color: inverse }}
            />
          )}
        </ToggleGroupItem>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <p>{label}</p>
      </TooltipContent>
    </Tooltip>
  )
})

MemoizedColorButton.displayName = "MemoizedColorButton"

const MemoizedColorPicker = React.memo<{
  palette: ColorPalette
  selectedColor: string
  inverse: string
  onColorChange: (value: string) => void
}>(({ palette, selectedColor, inverse, onColorChange }) => (
  <ToggleGroup
    type="single"
    value={selectedColor}
    onValueChange={(value: string) => {
      if (value) onColorChange(value)
    }}
    className="gap-1.5"
  >
    {palette.colors.map((color) => (
      <MemoizedColorButton
        key={color.cssVar}
        inverse={inverse}
        color={color}
        isSelected={selectedColor === color.cssVar}
        onClick={onColorChange}
      />
    ))}
  </ToggleGroup>
))

MemoizedColorPicker.displayName = "MemoizedColorPicker"

interface SectionThreeProps extends VariantProps<typeof toggleVariants> {
  editor: Editor
}

export const SectionThree: React.FC<SectionThreeProps> = ({
  editor,
  size,
  variant,
}) => {
  const { t } = useTranslation()
  const color =
    editor.getAttributes("textStyle")?.color || "var(--foreground)"
  const [selectedColor, setSelectedColor] = React.useState(color)

  const handleColorChange = React.useCallback(
    (value: string) => {
      setSelectedColor(value)
      if (editor.state.storedMarks) {
        const textStyleMarkType = editor.schema.marks.textStyle
        if (textStyleMarkType) {
          editor.view.dispatch(
            editor.state.tr.removeStoredMark(textStyleMarkType)
          )
        }
      }

      setTimeout(() => {
        editor.chain().setColor(value).run()
      }, 0)
    },
    [editor]
  )

  React.useEffect(() => {
    setSelectedColor(color)
  }, [color])

  return (
    <Popover>
      <PopoverTrigger asChild>
        <ToolbarButton
          tooltip={t("editor.textColor")}
          aria-label={t("editor.textColor")}
          className="gap-0"
          size={size}
          variant={variant}
        >
          <TextColorIcon className="size-5" style={{ color: selectedColor }} />
          <CaretDownIcon className="size-5" />
        </ToolbarButton>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-full">
        <div className="space-y-1.5">
          {COLORS.map((palette) => (
            <MemoizedColorPicker
              key={palette.label}
              palette={palette}
              inverse={palette.inverse}
              selectedColor={selectedColor}
              onColorChange={handleColorChange}
            />
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

SectionThree.displayName = "SectionThree"

export default SectionThree
