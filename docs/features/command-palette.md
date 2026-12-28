---
title: Command palette
description: What the Dashboard's command palette does, why it is built around the keyboard, and what it stores where.
type: explanation
---

# Command palette

The command palette is one search box for going somewhere and doing something in the Dashboard. Open it with `Cmd+K` or `Ctrl+K`. It exists because a project with many Seeds makes the sidebar slow to scan, and because most actions on an open entry should not need the mouse.

## One list, several sources

Typing filters screens, content types, settings and commands, and searches entries. A new Seed appears without any configuration, because the palette reads the same registry as the rest of the Dashboard.

A prefix narrows the search:

| Prefix | Searches |
|---|---|
| `>` | preferences and system commands |
| `=` | the calculator |
| `#` | quick notes |
| `/` | content only |

The palette also converts values as you type them, such as `16px`, `1 GB`, `#ff0000` or a Unix timestamp.

## Actions follow your permissions

While an entry is open, its actions come first: save, publish or discard the draft, delete, and copy the ID. They behave like the editor's buttons. An action you lack the permission for is shown disabled with the missing permission, so you can tell it exists.

## Pins, recent items and notes

With the box empty, the palette shows your pinned rows and the items you used last. **Pins** are saved to your account and follow you to other browsers. Recent items and quick notes stay in this browser, separately for each user, and are never sent to the server. A note is therefore lost when the browser data is cleared.

`Cmd/Ctrl+Enter` runs the first secondary action of a row, and `Shift+Enter` lists all of them, including pinning.

## Shortcuts

| Keys | Action |
|---|---|
| `Cmd/Ctrl+K` | open or close the palette |
| `Alt+N` | create content |
| `Cmd/Ctrl+B` | show or hide the sidebar |
| `Cmd/Ctrl+Shift+L` | switch between light and dark theme |
| `Alt+Shift+N` | create a content type |

The **Keyboard shortcuts** row inside the palette lists the rest.

## Limits

Content results use the Dashboard search, described in [Search](/features/search). The palette is part of the Dashboard only: it is not a component you can put on your site.
