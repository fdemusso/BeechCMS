// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import type { Editor } from "@tiptap/react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { fileInputAccept } from "@/lib/file-accept"
import { AltTextFields, EMPTY_ALT_TEXT, toAltAttributes, type AltText } from "./alt-text-fields"

interface ImageEditBlockProps {
  editor: Editor
  close: () => void
}

interface ChosenImage {
  key: string
  src: string | File
  name: string
  altText: AltText
}

/** Two steps: choose a link or files, then describe each chosen image. Nothing is inserted before the second. */
export const ImageEditBlock: React.FC<ImageEditBlockProps> = ({
  editor,
  close,
}) => {
  const { t } = useTranslation()
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const [link, setLink] = React.useState("")
  const [chosen, setChosen] = React.useState<ChosenImage[]>([])

  const handleFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    setChosen(files.map((file, index) => ({ key: `${index}-${file.name}`, src: file, name: file.name, altText: EMPTY_ALT_TEXT })))
  }

  // The dialog sits inside the entry form in the React tree: without this, a submit here would save the entry.
  const submit = (action: () => void) => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    e.stopPropagation()
    action()
  }

  const chooseLink = () => {
    if (link) setChosen([{ key: link, src: link, name: link, altText: EMPTY_ALT_TEXT }])
  }

  const insert = () => {
    editor.commands.setImages(chosen.map(({ src, altText }) => ({ src, ...toAltAttributes(altText) })))
    close()
  }

  const describe = (key: string, altText: AltText) =>
    setChosen((images) => images.map((image) => (image.key === key ? { ...image, altText } : image)))

  if (chosen.length > 0) {
    return (
      <form onSubmit={submit(insert)} className="space-y-6">
        <ul className="max-h-96 space-y-6 overflow-y-auto">
          {chosen.map(({ key, name, altText }) => (
            <li key={key} className="space-y-3">
              <p className="truncate text-sm font-medium">{name}</p>
              <AltTextFields value={altText} onChange={(next) => describe(key, next)} />
            </li>
          ))}
        </ul>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => setChosen([])}>
            {t("common.action.back")}
          </Button>
          <Button type="submit">{t("editor.insert")}</Button>
        </div>
      </form>
    )
  }

  return (
    <form onSubmit={submit(chooseLink)} className="space-y-6">
      <div className="space-y-1">
        <Label htmlFor="image-link">{t("editor.imageLink")}</Label>
        <div className="flex gap-2">
          <Input
            id="image-link"
            type="url"
            required
            placeholder="https://example.com"
            value={link}
            className="grow"
            onChange={(e) => setLink(e.target.value)}
          />
          <Button type="submit">{t("editor.continue")}</Button>
        </div>
      </div>
      <Button type="button" variant="outline" className="w-full" onClick={() => fileInputRef.current?.click()}>
        {t("editor.uploadFromComputer")}
      </Button>
      <input
        type="file"
        accept={fileInputAccept("image")}
        ref={fileInputRef}
        multiple
        className="hidden"
        aria-label={t("editor.uploadFromComputer")}
        onChange={handleFiles}
      />
    </form>
  )
}

export default ImageEditBlock
