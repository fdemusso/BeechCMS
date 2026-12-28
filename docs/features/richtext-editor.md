---
title: Rich text
description: Why rich text is stored as structured JSON, what the editor supports, and what rendering it involves.
type: explanation
---

# Rich text

A `richtext` field stores the document as JSON, the tree of nodes and marks that [TipTap](https://tiptap.dev/) and ProseMirror work with. It is not HTML or Markdown.

## Why JSON

Your frontend decides how a heading or a table looks, and the same content can feed a web page, a mobile app or a feed. The Worker can also check the structure on write instead of guessing what an HTML string contains.

The cost is that you must convert the tree before you can show it.

```json
{
  "type": "doc",
  "content": [
    { "type": "heading", "attrs": { "level": 2 }, "content": [{ "type": "text", "text": "Opening hours" }] },
    { "type": "paragraph", "content": [{ "type": "text", "text": "Closed on Monday." }] }
  ]
}
```

## Rendering

`renderRichText` from `@beechcms/client/richtext` converts the JSON to an HTML string:

```typescript
import { renderRichText } from '@beechcms/client/richtext'

const html = renderRichText(article.body)
```

If you render with TipTap instead, load extensions for everything the editor can produce, including tables and task lists. A renderer with only the starter kit and images fails on documents that use them.

## Images

Images you add in the editor are uploaded to storage at once, before you save. If you remove one or cancel, the editor deletes the uploads made in that session that the content no longer uses. See [Media engine](/features/media-engine).

An image node carries its description in `attrs`:

| `attrs` | Meaning | `renderRichText` |
| --- | --- | --- |
| `alt` with text | Described | `alt="…"` |
| `decorative: true` | Adds no information | `alt=""` |
| `alt` empty or `null` | Nobody described it | No `alt` attribute |

## Safety

The Worker validates and sanitizes rich text on every write and refuses dangerous markup with `422`. Links are limited to the `http`, `https`, `mailto` and `tel` protocols. The address of a link or image has to be a string. This protects what is stored; your frontend still has to escape anything it adds to the page itself.
