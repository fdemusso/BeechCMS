---
title: Widget SDK
description: Exports of @beechcms/widget-sdk, used to write Dashboard widgets in a fork of the Dashboard.
type: reference
---

# Widget SDK

`@beechcms/widget-sdk` holds the types, data hooks and card components of Dashboard widgets.

You can use it only in a fork of the Dashboard. A widget is compiled into the Dashboard build, and a project created with `npx @beechcms/cms` serves a prebuilt one. For the procedure, see [Custom widgets](/build/custom-widgets).

Peer dependencies: `react` 19 and `@tanstack/react-query` 5.

## Definitions

### `defineWidget<TConfig>(definition)`

```typescript
defineWidget<TConfig>(definition: WidgetDefinition<TConfig>): WidgetDefinition<TConfig>
```

Returns the definition after checking `type`.

| `Error` message starts with | Cause |
|---|---|
| `defineWidget: type "<type>" uses the reserved "core/" prefix` | `type` starts with `core/` |
| `defineWidget: type "<type>" is invalid` | `type` does not match `/^[a-z0-9@][a-z0-9@/_-]*$/` |

```tsx
import { z } from 'zod'
import { defineWidget, WidgetShell, type DashboardWidgetProps } from '@beechcms/widget-sdk'

const configSchema = z.object({ title: z.string().catch('Note') })
type Config = z.infer<typeof configSchema>

function Note({ config }: DashboardWidgetProps<Config>) {
  return <WidgetShell title={config.title}>Hello</WidgetShell>
}

export const noteWidget = defineWidget<Config>({
  type: '@acme/note',
  labelKey: 'Note',
  category: 'custom',
  configSchema,
  defaultConfig: { title: 'Note' },
  component: Note,
})
```

Register the definition with `registerWidget` from the Dashboard's own `@/features/dashboard`, in `apps/dashboard/src/widgets.custom.ts`. The SDK does not export it.

```typescript
import { registerWidget } from '@/features/dashboard'
import { noteWidget } from './widgets/note'

registerWidget(noteWidget)
```

`registerWidget` throws `Widget type "<type>" is already registered.` for a duplicate. It files every type outside `core/` under the `custom` category.

### `WidgetDefinition<TConfig>`

| Field | Type | Required | Description |
|---|---|---|---|
| `type` | `string` | Yes | Namespaced id |
| `labelKey` | `string` | Yes | Name in the widget picker |
| `descriptionKey` | `string` | No | Description in the picker |
| `icon` | `string` | No | A name from `WIDGET_ICON_NAMES` in `@beechcms/core`; other names show a folder |
| `category` | `'stats' \| 'charts' \| 'content' \| 'system' \| 'custom'` | Yes | Picker group |
| `configSchema` | `z.ZodType<TConfig>` | Yes | Parses the stored config. Use `.catch()` or `.optional()` so old configs still parse |
| `defaultConfig` | `TConfig` | Yes | Config of a new widget |
| `component` | `ComponentType<DashboardWidgetProps<TConfig>>` | Yes | The widget |
| `minColumnSpan` | `number` | No | Smallest sensible width out of 12 |
| `ConfigPanel` | `ComponentType<{ config, onChange }>` | No | Settings form |
| `requires` | `WidgetRequirement` | No | Hides the widget from users without the permission |

`requires` only hides the widget. The API still checks permissions on the data.

| `WidgetRequirement` | Met when the user has |
|---|---|
| `{ kind: 'global-permission', permission }` | `permission` at the global scope |
| `{ kind: 'seed-read' }` | `content:read` on `config.seedSlug`, or on any Seed if the config names none |
| `{ kind: 'any-seed-read' }` | `content:read` on any Seed |

### `DashboardWidgetProps<TConfig>`

`{ instance: DashboardWidgetInstance; config: TConfig }`. `instance` has `id`, `type`, `title?` and `config`.

## Data hooks

Each hook returns a TanStack Query result. Data stays fresh for 60 seconds. A hook does not run while `seedSlug` is empty. See the [widget API](/reference/widget-api) for the routes.

| Hook | Signature | Data |
|---|---|---|
| `useWidgetAggregate` | `(seedSlug, formula: AggregateFormula, window: WidgetWindow, filters?)` | `WidgetAggregateResponse`: `{ value, window }` |
| `useWidgetGrowth` | `(seedSlug, formula: AggregateFormula, window, filters?)` | `WidgetGrowthResponse`: `{ current, previous, percentageChange, trend }` |
| `useWidgetTimeseries` | `(seedSlug, formula: AggregateFormula, window, groupColumn, filters?)` | `WidgetTimeseriesResponse`: `{ points }` |
| `useWidgetDistribution` | `(seedSlug, column, window, limit, formula?: DistributionFormula, filters?)` | `WidgetDistributionResponse`: `{ slices, total }` |
| `useWidgetList` | `(seedSlug, params: WidgetListParams)` | `WidgetListResponse`: `{ entries, total }` |

`WidgetListParams` is `limit`, `offset`, `search?`, `orderByColumn?`, `orderDirection?` (`'ASC'` or `'DESC'`) and `filters?`. Each `WidgetListEntry` has `id`, `slug`, `status`, `createdAt`, `updatedAt` and the entry's values.

```typescript
import { useWidgetAggregate, useWidgetList, type WidgetFilter } from '@beechcms/widget-sdk'

const filters: WidgetFilter[] = [{ column: 'status', op: 'eq', compare: { kind: 'value', value: 'published' } }]

export function useArticleStats() {
  const total = useWidgetAggregate('articles', { op: 'count' }, 'month', filters)
  const latest = useWidgetList('articles', { limit: 5, offset: 0, filters })
  return { total, latest }
}
```

## Provider

The Dashboard already mounts the provider. You need it only to render a widget elsewhere, for example in a test.

### `WidgetSdkProvider`

```typescript
WidgetSdkProvider(props: WidgetSdkProviderProps): JSX.Element
```

Takes `client: WidgetSdkClient` and `children`. The client must reject non-`2xx` answers: the hooks call `json()` without checking the status.

```tsx
<WidgetSdkProvider client={client}>
  <MyWidget />
</WidgetSdkProvider>
```

### `useWidgetSdkClient()`

Returns the client. It throws `useWidgetSdkClient must be used within a <WidgetSdkProvider>.` outside the provider.

```typescript
const client = useWidgetSdkClient()
```

`WidgetSdkClient` has `aggregate`, `growth`, `timeseries`, `distribution` and `list`, each a `{ ':seed': WidgetRoute<Query, Response> }`. A `WidgetRoute` has `$get({ param: { seed }, query })`. `WidgetWindowQuery` is `{ window?, from?, to? }`.

## Components

### `WidgetShell`

| Prop (`WidgetShellProps`) | Type | Description |
|---|---|---|
| `children` | `ReactNode` | Content |
| `title` | `string` | Header text |
| `icon` | `ComponentType<{ className?: string }>` | Header icon |
| `action` | `ReactNode` | Header control |
| `className`, `contentClassName` | `string` | Extra classes |
| `bare` | `boolean` | No card around the content |

```tsx
<WidgetShell title="Orders">{children}</WidgetShell>
```

### `WidgetEmpty`

`WidgetEmptyProps`: `icon` (a component, required), `title` (required), `description?`.

```tsx
<WidgetEmpty icon={InboxIcon} title="No orders yet" />
```

### `WidgetError`

`WidgetErrorProps`: `message?` (default `Something went wrong.`), `onRetry?`, `retryLabel?` (default `Retry`). The button appears only with `onRetry`.

```tsx
<WidgetError onRetry={() => query.refetch()} />
```

The components use the Dashboard's Tailwind tokens.

## Re-exports from `@beechcms/core`

| Export | Definition |
|---|---|
| `AggregateFormula` | `count`; `sum`, `avg`, `min`, `max` with `column`; `countWhere` with `column` and `value`; `percentageOf` with `numeratorColumn` and `denominatorColumn`, each as `{ op, ... }` |
| `TimeseriesFormula` | The `count`, `sum` and `avg` members |
| `TimeWindow` | `'week' \| 'month' \| 'year' \| 'all'` |
| `DateRange` | `{ from: number; to: number }` |
| `WidgetWindow` | `TimeWindow \| DateRange` |
| `isDateRange(window)` | Type guard for `DateRange` |
| `TimeseriesPoint`, `DistributionSlice` | `{ label: string; value: number }` |
| `DashboardWidgetInstance` | A widget placed on the Dashboard |
| `WidgetRequirement` | See above |
| `WidgetFilter` | `{ column, op, compare? }` |
| `WidgetFilterOperand` | `{ kind: 'value', value }`, `{ kind: 'date', expression }` or `{ kind: 'field', column }` |
| `WidgetFilterOperator` | Operator names; see [filters](/reference/widget-api#filters) |

```typescript
import { isDateRange } from '@beechcms/widget-sdk'

isDateRange('month') // false
```
