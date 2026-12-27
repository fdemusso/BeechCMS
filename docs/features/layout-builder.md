---
title: Layout builder design
description: For contributors. Why the entry layout builder and the relation field behave as they do, and what not to change without a new decision.
type: explanation
---

# Layout builder design

This page is for contributors working on `apps/dashboard/src/features/entry-editor/builder/`. It records the reasons behind choices that look like oversights in the code. Read the [invariants](#invariants) before changing them. The [dashboard builder](/features/dashboard-builder) shares the engine.

## Shape

The builder replaces the form inside the entry dialog. A layout is tabs, sections, columns and fields; the first tab is the default. Saving a layout needs `manage_seeds` at `*`, because it is schema authoring.

## Nothing moves while dragging

The first design moved items live and opened a gap under the pointer. Each move redrew the page and made dnd-kit measure every droppable again, and that was most of the builder's cost. Now the draft is untouched until the drop. The pointer picks a target, a marker that takes no room shows it, and the move happens once. The price is that you see where the field will land, not the result.

This keeps the adapter small. `useLayoutDnd` needs to know how to locate, move and reorder items, and what to say when a move is refused. Drag IDs are prefixed by kind, and a field's ID is its Branch ID alone, so it does not change with its position. Collision detection filters targets by kind, prefers a field over the column around it, then takes the nearest field of that column.

## Keeping redraws cheap

`FieldBlock`, `FieldGhost`, `ColumnCard` and `SectionCard` are memoised. They receive a stable `actions` object, and `shareStructure` gives back the previous object for every part that did not change. Moves that must validate against the draft read it from a ref. Do not pass the draft as a prop to these components.

## The dialog

The entry dialog is centred and as tall as its content. Without care, a drop or a switch between form and builder makes it jump. Sections therefore ease from their old height to the new one after a drop, and the body wrapper animates between the two modes.

Two details are easy to break. The animated wrapper must not be `flex-1`, because `flex-basis` overrides the inline height. The element that holds `DndContext` must not use `space-*` or `gap-*`, because dnd-kit appends its own nodes there and the dialog grows after mounting.

The overlay is portalled to `document.body`: the dialog uses a CSS transform, which would otherwise displace a `position: fixed` preview.

## Recover instead of ask

There is no "unsaved changes" dialog. The draft is kept in `sessionStorage`, and a reload reopens the builder with it. Leaving on purpose discards it, because leaving is a decision and a reload is an accident.

## Visual rules

State is shown in neutral greys; the accent colour is for primary actions. A column has an outline only when it is empty or a field is being dragged. Controls that do not apply are disabled, not removed, so the layout does not jump. Controls use `rounded-control`, surfaces use `rounded-lg`; change them in `index.css`, not per screen.

## Relation fields

A relation shows only its display name unless the field opts in to an avatar, taken from an image Branch of the target, then the initials, then the end of the ID. It is a setting of the content type, so the entry editor has no control for it.

Search over a Seed whose display name is a relation matches the target's display name. Where search does not apply, the toolbar icon is disabled.

## Invariants

| Area | Rule | Reason |
|---|---|---|
| Drag | The draft is not touched until the drop | Live moves redrew and re-measured everything |
| Drag preview | Portal on `document.body` | A transformed dialog offsets fixed elements |
| Footer | Disabled while dragging; **Back** only closes | No half-moved saves, no discard dialog |
| Draft | `sessionStorage`, cleared on exit, not on reload | Exit is not an interruption |
| Drop areas | Thin, solid, grey lines | Product decision |
| Ghosts | One bordered box with one skeleton, width 30-80% | Nested boxes read as two fields |
| Section menu | Toggles and column counts keep it open | Several settings in a row |
| Labels | Tab 15 and section 50 characters, `422` from the API | The server is the real limit, not `maxLength` |
