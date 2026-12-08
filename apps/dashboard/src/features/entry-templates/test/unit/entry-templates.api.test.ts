// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ApiError } from "@/lib/http/api-error"
import {
  createEntryTemplate,
  deleteEntryTemplate,
  fetchEntryTemplate,
  fetchEntryTemplatePrefill,
  fetchEntryTemplates,
  updateEntryTemplate,
} from "../../api/entry-templates.api"

const TEMPLATE_ID = "5c1e8a40-7d2b-4f63-9a0e-3b4d5c6e7f81"

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
}

describe("entry templates api", () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

  beforeEach(() => {
    fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal("fetch", fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe("fetchEntryTemplates", () => {
    it("requests GET /api/content/posts/entry-templates and returns the summaries unchanged", async () => {
      const summaries = [{ id: TEMPLATE_ID, seedSlug: "posts", name: "Weekly digest", createdAt: 1, updatedAt: 1, updatedBy: "u" }]
      fetchMock.mockResolvedValueOnce(json(200, summaries))

      const result = await fetchEntryTemplates("posts")

      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe("/api/content/posts/entry-templates")
      expect(init?.method).toBe("GET")
      expect(result).toEqual(summaries)
    })
  })

  describe("fetchEntryTemplate", () => {
    it("requests GET /api/content/posts/entry-templates/<id> and returns the authoring shape unchanged", async () => {
      const template = {
        id: TEMPLATE_ID,
        seedSlug: "posts",
        name: "Weekly digest",
        values: { publish_on: "{{today+7}}" },
        concealed: ["tax_code"],
      }
      fetchMock.mockResolvedValueOnce(json(200, template))

      const result = await fetchEntryTemplate("posts", TEMPLATE_ID)

      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe(`/api/content/posts/entry-templates/${TEMPLATE_ID}`)
      expect(init?.method).toBe("GET")
      expect(result).toEqual(template)
    })
  })

  describe("createEntryTemplate", () => {
    it("sends POST /api/content/posts/entry-templates with { name, values } as JSON", async () => {
      const body = { name: "Weekly digest", values: { title: "Digest" } }
      fetchMock.mockResolvedValueOnce(json(201, { id: TEMPLATE_ID, seedSlug: "posts", ...body, concealed: [] }))

      await createEntryTemplate("posts", body)

      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe("/api/content/posts/entry-templates")
      expect(init?.method).toBe("POST")
      expect(JSON.parse(String(init?.body))).toEqual(body)
    })
  })

  describe("updateEntryTemplate", () => {
    it("sends PATCH /api/content/posts/entry-templates/<id> with { name, values } as JSON", async () => {
      const body = { name: "Weekly digest", values: { title: "Digest" } }
      fetchMock.mockResolvedValueOnce(json(200, { id: TEMPLATE_ID, seedSlug: "posts", ...body, concealed: [] }))

      await updateEntryTemplate("posts", TEMPLATE_ID, body)

      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe(`/api/content/posts/entry-templates/${TEMPLATE_ID}`)
      expect(init?.method).toBe("PATCH")
      expect(JSON.parse(String(init?.body))).toEqual(body)
    })
  })

  describe("deleteEntryTemplate", () => {
    it("sends DELETE /api/content/posts/entry-templates/<id>", async () => {
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))

      await deleteEntryTemplate("posts", TEMPLATE_ID)

      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe(`/api/content/posts/entry-templates/${TEMPLATE_ID}`)
      expect(init?.method).toBe("DELETE")
    })
  })

  describe("fetchEntryTemplatePrefill", () => {
    it("requests GET /api/content/posts/entry-templates/<id>/prefill and returns the prefill unchanged", async () => {
      const prefill = {
        values: { title: "Weekly digest" },
        issues: [{ field: "count", message: "Expected number" }],
        allValuesDiscarded: false,
      }
      fetchMock.mockResolvedValueOnce(json(200, prefill))

      const result = await fetchEntryTemplatePrefill("posts", TEMPLATE_ID)

      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe(`/api/content/posts/entry-templates/${TEMPLATE_ID}/prefill`)
      expect(init?.method).toBe("GET")
      expect(result).toEqual(prefill)
    })

    it("throws an ApiError with status 404 when the template no longer exists", async () => {
      fetchMock.mockResolvedValueOnce(
        json(404, { type: "https://beechcms.dev/problems/content-entry-template-not-found" })
      )

      const failure = fetchEntryTemplatePrefill("posts", TEMPLATE_ID)

      await expect(failure).rejects.toBeInstanceOf(ApiError)
      await expect(failure).rejects.toMatchObject({ status: 404 })
    })
  })
})
