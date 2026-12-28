---
title: Add a custom dashboard widget
description: Register your own Dashboard widget in a fork of BeechCMS and serve the rebuilt Dashboard.
type: how-to
---

# Add a custom dashboard widget

A custom widget needs a fork or clone of BeechCMS. Widgets are React code compiled into the Dashboard, and the Dashboard shipped in `@beechcms/api` cannot load them at runtime.

You need the repository cloned with its dependencies installed (`pnpm install`). The example used here is in `docs/examples/widget-hello-world`.

A widget is trusted code: it runs with the signed-in user's session. Its configuration is stored in the Dashboard layout, so never put a secret in it.

## Define the widget

A widget is a package that exports one definition. `configSchema` validates the stored settings, and each property falls back with `.catch()` so that an old layout still opens:

```typescript
import { z } from 'zod'

export const configSchema = z.object({
  seedSlug: z.string().catch(''),
  title: z.string().optional().catch(undefined),
  window: z.enum(['week', 'month', 'year', 'all']).catch('month'),
})

export type HelloWorldConfig = z.infer<typeof configSchema>

export const defaultConfig: HelloWorldConfig = { seedSlug: '', window: 'month' }
```

The component reads data through the SDK hooks:

```tsx
import { WidgetShell, WidgetError, useWidgetAggregate, type DashboardWidgetProps } from '@beechcms/widget-sdk'
import type { HelloWorldConfig } from './config.js'
import { SparklesIcon } from './sparkles-icon.js'

export function HelloWorldWidget({ config }: DashboardWidgetProps<HelloWorldConfig>) {
  const { data, isLoading, isError, refetch } = useWidgetAggregate(config.seedSlug, { op: 'count' }, config.window)

  return (
    <WidgetShell title={config.title ?? 'Hello World'} icon={SparklesIcon}>
      {isError ? (
        <WidgetError onRetry={() => refetch()} />
      ) : (
        <span className="text-3xl font-semibold">{isLoading ? '…' : (data?.value ?? 0)}</span>
      )}
    </WidgetShell>
  )
}
```

`defineWidget` ties them together:

```typescript
import { defineWidget } from '@beechcms/widget-sdk'
import { configSchema, defaultConfig } from './config.js'
import { HelloWorldWidget } from './hello-world-widget.js'
import { HelloWorldConfigPanel } from './config-panel.js'

export const helloWorldWidget = defineWidget({
  type: 'beech-widget-hello-world',
  labelKey: 'Hello World',
  descriptionKey: 'Shows how many entries a content type has.',
  icon: 'Sparkles',
  category: 'custom',
  configSchema,
  defaultConfig,
  component: HelloWorldWidget,
  minColumnSpan: 3,
  ConfigPanel: HelloWorldConfigPanel,
})
```

`type` must be unique. A widget whose `seedSlug` names a deleted Seed (**Content type** in the Dashboard) is removed from the layout. Hooks, filters and requirements are listed in the [Widget SDK reference](/reference/widget-sdk).

## Register it

1. Add the package to the Dashboard:

   ```bash
   pnpm --filter @beechcms/dashboard add "beech-widget-hello-world@workspace:*"
   ```

2. Register it in `apps/dashboard/src/widgets.custom.ts`:

   ```typescript
   import { registerWidget } from '@/features/dashboard'
   import { helloWorldWidget } from 'beech-widget-hello-world'

   registerWidget(helloWorldWidget)
   ```

3. Let Tailwind see the package's class names. In `apps/dashboard/src/index.css`, next to the existing `@source` line, add:

   ```css
   @source "../../../docs/examples/widget-hello-world/src";
   ```

## Build and serve

```bash
pnpm build
```

The Dashboard is written to `apps/dashboard/dist`. The repository's own Worker already serves that folder. To use it from a project created with `npx @beechcms/cms`, set `assets.directory` in its `wrangler.jsonc` to the path of your fork's `apps/dashboard/dist`, keep the other `assets` settings, and deploy. Rebuild your fork each time you upgrade BeechCMS, so the Dashboard matches the API version.

## Check the result

Open the Dashboard home, edit a tab, and add **Hello World** from the widget list. Choose a content type in its settings: the count appears.

If the settings do not match `configSchema`, the widget shows an error in its place. If the styles are missing, check the `@source` path and build again.

## Related

- [Widget SDK reference](/reference/widget-sdk)
- [Widget API](/reference/widget-api)
- [Customize the home dashboard](/features/dashboard-builder)
