// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect } from "vitest"
import { CANONICAL_SEEDS } from "@beechcms/testing"
import {
  prepareSubmissionPayload,
  validateEntryJsonFields,
  type EditorBranch,
} from "@/features/entry-editor/lib/entry-payload"

describe("entry-json-form contract", () => {
  const branches: EditorBranch[] = [
    { alias: "title", label: "Title", type: "text" },
    { alias: "settings", label: "Settings JSON", type: "json" },
    { alias: "tags", label: "Tags JSON", type: "json" },
  ]

  describe("prepareSubmissionPayload", () => {
    it("deserializes valid json string to an object", () => {
      const payload = prepareSubmissionPayload({
        branches,
        formData: {
          title: "My Entry",
          settings: '{"foo":"bar"}',
        },
        slug: "my-entry",
        status: "published",
      })

      expect(payload.settings).toEqual({ foo: "bar" })
      expect(payload.title).toBe("My Entry")
      expect(payload.slug).toBe("my-entry")
      expect(payload.status).toBe("published")
    })

    it("normalizes empty string and whitespace to empty object {}", () => {
      const payload = prepareSubmissionPayload({
        branches,
        formData: {
          title: "Blank Test",
          settings: "",
          tags: "   ",
        },
        slug: "blank-test",
        status: "published",
      })

      expect(payload.settings).toEqual({})
      expect(payload.tags).toEqual({})
    })

    it("normalizes null and undefined to empty object {}", () => {
      const payload = prepareSubmissionPayload({
        branches,
        formData: {
          title: "Null Test",
          settings: null,
          tags: undefined,
        },
        slug: "null-test",
        status: "draft",
      })

      expect(payload.settings).toEqual({})
      expect(payload.tags).toEqual({})
    })

    it("omits json branch from payload when not present in formData", () => {
      const payload = prepareSubmissionPayload({
        branches,
        formData: {
          title: "Omitted Test",
        },
        slug: "omitted-test",
        status: "draft",
      })

      expect(payload.title).toBe("Omitted Test")
      expect(payload.settings).toBeUndefined()
      expect(payload.tags).toBeUndefined()
    })

    it("passes through object value if already deserialized", () => {
      const payload = prepareSubmissionPayload({
        branches,
        formData: {
          settings: { direct: true },
        },
        slug: "object-test",
        status: "published",
      })

      expect(payload.settings).toEqual({ direct: true })
    })
  })

  describe("validateEntryJsonFields", () => {
    it("returns isValid: true for empty string, whitespace, and valid json string", () => {
      const emptyResult = validateEntryJsonFields(branches, {
        settings: "",
        tags: "   ",
      })
      expect(emptyResult).toEqual({ isValid: true })

      const validResult = validateEntryJsonFields(branches, {
        settings: '{"a": 1}',
        tags: '["one", "two"]',
      })
      expect(validResult).toEqual({ isValid: true })
    })

    it("returns isValid: true when json fields are null or undefined", () => {
      const result = validateEntryJsonFields(branches, {
        settings: null,
      })
      expect(result).toEqual({ isValid: true })
    })

    it("returns isValid: false with label when json string is malformed", () => {
      const result = validateEntryJsonFields(branches, {
        settings: ' { malformed JSON ',
      })
      expect(result).toEqual({
        isValid: false,
        errorFieldLabel: "Settings JSON",
      })
    })

    it("ignores malformed strings on non-json branches", () => {
      const result = validateEntryJsonFields(branches, {
        title: "This is definitely { not valid json",
        settings: '{"valid": true}',
      })
      expect(result).toEqual({ isValid: true })
    })
  })
})

describe("prepareSubmissionPayload with json sub-fields", () => {
  const cover = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!.branches.find((branch) => branch.alias === "cover")!
  // The canonical composites have no json sub-field.
  const fields = [...cover.fields!, { id: "br_30", alias: "meta", label: "Meta", type: "json" as const }]
  const group: EditorBranch = { ...cover, label: "Cover", fields }
  const repeater: EditorBranch = { alias: "gallery", label: "Gallery", type: "repeater", fields }

  it("parses the json text of a group sub-field", () => {
    const payload = prepareSubmissionPayload({ branches: [group], formData: { cover: { alt: "A tree", meta: '{"a":1}' } }, slug: "", status: "draft" })

    expect(payload.cover).toEqual({ alt: "A tree", meta: { a: 1 } })
  })

  it("parses the json text of a sub-field in every repeater row", () => {
    const payload = prepareSubmissionPayload({ branches: [repeater], formData: { gallery: [{ meta: "[1]" }, { meta: '{"b":2}' }] }, slug: "", status: "draft" })

    expect(payload.gallery).toEqual([{ meta: [1] }, { meta: { b: 2 } }])
  })

  it("keeps invalid json text of a group sub-field as typed", () => {
    const payload = prepareSubmissionPayload({ branches: [group], formData: { cover: { meta: '{"a":' } }, slug: "", status: "draft" })

    expect(payload.cover).toEqual({ meta: '{"a":' })
  })
})

describe("prepareSubmissionPayload with empty fields", () => {
  const branches: EditorBranch[] = [
    { alias: "author", label: "Author", type: "relation", targetSeed: "team" },
    { alias: "coauthors", label: "Co-authors", type: "relation", targetSeed: "team", multiple: true },
    { alias: "price", label: "Price", type: "number" },
    { alias: "box", label: "Box", type: "group", fields: [{ alias: "width", label: "Width", type: "number" }] },
    { alias: "rows", label: "Rows", type: "repeater", fields: [{ alias: "qty", label: "Qty", type: "number" }] },
  ]

  it('sends a cleared single relation and number as "", sub-fields of a group and a repeater included', () => {
    const payload = prepareSubmissionPayload({
      branches,
      formData: { author: null, coauthors: [], price: null, box: { width: null }, rows: [{ qty: null }] },
      slug: "",
      status: "draft",
    })

    expect(payload).toMatchObject({ author: "", coauthors: [], price: "", box: { width: "" }, rows: [{ qty: "" }] })
  })
})
