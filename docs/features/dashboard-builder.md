---
title: Dashboard builder design
description: For contributors. How the Dashboard Composer is designed, what it shares with the entry layout builder, and which choices are deliberate.
type: explanation
---

# Dashboard builder design

This page is for contributors working on `apps/dashboard/src/features/dashboard/builder/`. Editors use the builder as described in [Home dashboard](/manage/home-dashboard). Read [Layout builder design](/features/layout-builder) first: the rules about drag and drop, drafts and visual restraint are the same and are not repeated here.

## Shape

A layout is a list of pages, each with sections, columns on a 12-unit grid and widgets. The first page is the one the Dashboard opens on.

## Shared with the entry builder

`src/components/builder/` holds the drag engine (`layout-dnd.ts`, `use-layout-dnd.ts`), the section and column frames, draft storage, structural sharing, tab pills and the flush menu. Each builder adds an adapter (`use-dashboard-dnd.ts` here). Neither feature imports the other.

The dashboard keeps its own grid, widget ghosts, per-column limit and picker. It does not animate section height.

## Widgets are drawn as ghosts

In the builder a widget is an inert, data-less placeholder (`builder/ghosts/`), chosen by family: statistic, chart, table, list and so on. Real widgets would fetch data and repaint charts while dozens of them move, so charts are plain SVG and ghosts have no blur or hover shadow.

Ghost variation is derived from the widget ID, not from `Math.random`. The drag overlay then draws exactly what was picked up, and reordering does not reshuffle it. `WidgetGhost` is memoised on what it draws because the builder clones the draft on every change.

## Invalid widgets stay visible

Built-in widgets declare their options contract in `@beechcms/core`, and the server, builder and Dashboard check against it. A widget becomes invalid without being edited when a field it names is renamed. It is then replaced by an error card rather than by default options, so nobody sees plausible numbers from the wrong field. The builder refuses to save until it is fixed or removed.

## Interaction choices

The whole card is the drag handle, with a 5 px activation distance so that a click stays a click. A single click does nothing, because it would fire before every double click, which renames. Moving a widget to another page is a menu action: dragging onto a tab would unmount the source while it is being dragged.

## Permissions

Opening the builder needs `manage_layout` or `manage_roles` at `*`. `manage_layout` edits what is inside the pages. Pages, their audience and reset are structural and need `manage_roles`, as does the first save. The server enforces the same rules; the builder only stops you before the save is refused.

A widget the author may not use arrives as a locked placeholder pinned to its column. The builder therefore refuses to remove the section or column that holds it.

## Drafts and limits

The draft is kept in `sessionStorage`, written 400 ms after the last change and discarded if the server layout has changed since. A layout has at most 8 pages and 50 widgets per column. Page and section labels are limited to 60 characters and widget titles to 80. The stored format is described in the [Dashboard Layout API](/reference/dashboard-layout).
