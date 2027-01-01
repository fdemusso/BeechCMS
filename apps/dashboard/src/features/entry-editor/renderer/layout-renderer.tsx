// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import * as React from "react"
import type { FormLayout, Branch, LocaleConfig } from "@beechcms/core"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { TabSections } from "./layout-elements"
import type { LocalizedFieldState } from "@/lib/localized-value"

/** Dictionary mapping schema branch IDs to their corresponding Branch configuration. */
export interface RendererBranchMap {
  [id: string]: Branch
}

/**
 * Content-localization context for the renderer. Present when the entry's seed has localized content, at any depth;
 * absent, every field renders exactly as before.
 */
export interface RendererLocalization {
  /** The project's content languages, for the sub-fields of composites. */
  readonly config: LocaleConfig
  /** The locale every localized field currently shows and edits. */
  readonly activeLocale: string
  /** Localized branch aliases → their state in the active locale. Aliases absent here are not localized. */
  readonly fields: Readonly<Record<string, LocalizedFieldState>>
  /** Copies the default-locale value into the active locale of `alias`. */
  readonly onCopyFromDefault: (alias: string) => void
}

/** Properties for the {@link LayoutRenderer} component. */
export interface RendererProps {
  /** The full grid/tab layout schema configured for the entry form. */
  readonly layout: FormLayout
  /** The lookup map to retrieve branch definitions by ID. */
  readonly branchById: RendererBranchMap
  /** The reactive key-value map representing the current form input state. */
  readonly formData: Record<string, unknown>
  /** Dictionary containing validation error messages indexed by branch/field alias. */
  readonly fieldErrors: Record<string, string>
  /** Callback fired when any field value changes. */
  readonly onChange: (alias: string, value: unknown) => void
  /** Optional React element to render inside a separate "Danger Zone" layout tab. */
  readonly dangerZoneSlot?: React.ReactNode
  /** Custom label for the Danger Zone tab trigger. Defaults to "Danger Zone". */
  readonly dangerZoneLabel?: string
  /** Controls active tab ID from a parent state (controlled tab). */
  readonly activeTabId?: string
  /** Callback triggered when the active tab selection changes. */
  readonly onActiveTabChange?: (tabId: string) => void
  /** Disables editing inputs when set to true. */
  readonly isReadOnly?: boolean
  /** Content-localization context; see {@link RendererLocalization}. */
  readonly localization?: RendererLocalization
  /** Keeps the fields of the other tabs alive, for work that ends with the field: an upload in progress. */
  readonly keepTabsMounted?: boolean
}

/** Static ID representing the injected Danger Zone tab structure. */
const DANGER_ZONE_TAB_ID = "__danger_zone__"

/**
 * LayoutRenderer component.
 * Core rendering component that takes a form layout, maps database entry values to fields,
 * and renders tabs, collapsible sections, and responsive grids of editor inputs.
 *
 * @param props - Component properties conforming to {@link RendererProps}.
 */
export function LayoutRenderer({
  layout,
  branchById,
  formData,
  fieldErrors,
  onChange,
  dangerZoneSlot,
  dangerZoneLabel,
  activeTabId: propActiveTabId,
  onActiveTabChange,
  isReadOnly,
  localization,
  keepTabsMounted = false,
}: RendererProps) {
  const { t } = useTranslation()
  const [internalActiveTabId, setInternalActiveTabId] = React.useState(
    () => layout.tabs[0]?.id ?? ""
  )

  const activeTabId = propActiveTabId !== undefined ? propActiveTabId : internalActiveTabId
  const setActiveTabId =
    onActiveTabChange !== undefined ? onActiveTabChange : setInternalActiveTabId

  React.useEffect(() => {
    const exists =
      layout.tabs.some((tab) => tab.id === activeTabId) ||
      (!!dangerZoneSlot && activeTabId === DANGER_ZONE_TAB_ID)
    if (!exists && layout.tabs.length > 0) {
      setActiveTabId(layout.tabs[0].id)
    }
  }, [layout, activeTabId, dangerZoneSlot, setActiveTabId])

  return (
    <Tabs
      value={activeTabId}
      onValueChange={setActiveTabId}
      className="rounded-lg border overflow-hidden flex flex-col"
    >
      <div className="px-6 bg-transparent">
        <TabsList variant="line" className="flex w-fit justify-start gap-6 p-0 h-auto">
          {layout.tabs.map((tab) => (
            <TabsTrigger key={tab.id} value={tab.id} className="px-0 py-3 font-medium">
              {tab.label}
            </TabsTrigger>
          ))}
          {dangerZoneSlot && (
            <TabsTrigger
              value={DANGER_ZONE_TAB_ID}
              className="px-0 py-3 font-medium text-status-danger-foreground data-[state=active]:text-status-danger-foreground"
            >
              {dangerZoneLabel ?? t("content.editor.tabs.dangerZone")}
            </TabsTrigger>
          )}
        </TabsList>
      </div>
      {layout.tabs.map((tab) => (
        <TabsContent
          key={tab.id}
          value={tab.id}
          forceMount={keepTabsMounted || undefined}
          className="mt-0 outline-none data-[state=inactive]:hidden"
        >
          <fieldset disabled={isReadOnly} className="contents">
            <TabSections
              tab={tab}
              branchById={branchById}
              formData={formData}
              fieldErrors={fieldErrors}
              onChange={onChange}
              isReadOnly={isReadOnly}
              localization={localization}
            />
          </fieldset>
        </TabsContent>
      ))}
      {dangerZoneSlot && (
        <TabsContent value={DANGER_ZONE_TAB_ID} className="mt-0 outline-none p-6">
          {dangerZoneSlot}
        </TabsContent>
      )}
    </Tabs>
  )
}
