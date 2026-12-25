// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ComponentType, ReactElement, ReactNode } from "react"
import { render } from "@testing-library/react"
import { FieldsProvider, type FieldsContextType } from "@/components/fields/context"
import type { MediaPickerProps } from "@/components/fields/types"
import { TooltipProvider } from "@/components/ui/tooltip"

interface FieldsRenderOptions {
  /** Lets file fields offer "Choose from library". Off by default. */
  canBrowseMedia?: boolean
  /** Stands in for the library picker. Renders nothing by default. */
  MediaPicker?: ComponentType<MediaPickerProps>
}

/** Renders field editors inside the context `App` gives them, which a file field needs at any depth. */
export function renderWithFields(
  ui: ReactElement,
  { canBrowseMedia = false, MediaPicker = () => null }: FieldsRenderOptions = {},
) {
  const fieldsConfig = {
    useCanBrowseMedia: () => canBrowseMedia,
    components: { MediaPicker },
  } as unknown as FieldsContextType
  return render(ui, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <TooltipProvider>
        <FieldsProvider value={fieldsConfig}>{children}</FieldsProvider>
      </TooltipProvider>
    ),
  })
}
