// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { useId } from 'react'
import type { HelloWorldConfig } from './config.js'

const INPUT_CLASS =
  'w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-2 text-xs shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30'
const LABEL_CLASS = 'text-xs text-muted-foreground'

/** Minimal settings form rendered by the dashboard builder's config sheet. */
export function HelloWorldConfigPanel({
  config,
  onChange,
}: {
  config: HelloWorldConfig
  onChange: (next: HelloWorldConfig) => void
}) {
  const seedSlugId = useId()
  const titleId = useId()
  const windowId = useId()

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <label className={LABEL_CLASS} htmlFor={seedSlugId}>Content type (seed slug)</label>
        <input
          id={seedSlugId}
          className={INPUT_CLASS}
          value={config.seedSlug}
          placeholder="articoli"
          onChange={(e) => onChange({ ...config, seedSlug: e.target.value })}
        />
      </div>
      <div className="space-y-1.5">
        <label className={LABEL_CLASS} htmlFor={titleId}>Title (optional)</label>
        <input
          id={titleId}
          className={INPUT_CLASS}
          value={config.title ?? ''}
          placeholder="Hello World"
          onChange={(e) => onChange({ ...config, title: e.target.value || undefined })}
        />
      </div>
      <div className="space-y-1.5">
        <label className={LABEL_CLASS} htmlFor={windowId}>Window</label>
        <select
          id={windowId}
          className={INPUT_CLASS}
          value={config.window}
          onChange={(e) => onChange({ ...config, window: e.target.value as HelloWorldConfig['window'] })}
        >
          <option value="week">Week</option>
          <option value="month">Month</option>
          <option value="year">Year</option>
          <option value="all">All time</option>
        </select>
      </div>
    </div>
  )
}
