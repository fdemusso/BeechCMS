// @vitest-environment node

// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Tests for settings/api/settings.api.ts
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/upload", () => ({
  uploadFile: vi.fn(),
}))

import { settingsApi } from "./settings.api"
import { uploadFile } from "@/lib/upload"

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
}

describe("settings api", () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

  beforeEach(() => {
    vi.clearAllMocks()
    fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal("fetch", fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe("uploadAvatar", () => {
    it("uses presign/PUT/confirm flow via uploadFile, not POST /upload", async () => {
      const file = new File(["data"], "avatar.png", { type: "image/png" })
      vi.mocked(uploadFile).mockResolvedValueOnce("https://cdn.example.com/avatars/avatar.png")

      const result = await settingsApi.uploadAvatar(file)

      expect(uploadFile).toHaveBeenCalledWith(file)
      expect(fetchMock).not.toHaveBeenCalled()
      expect(result).toBe("https://cdn.example.com/avatars/avatar.png")
    })

    it("propagates errors", async () => {
      const file = new File(["data"], "avatar.png", { type: "image/png" })
      vi.mocked(uploadFile).mockRejectedValueOnce(new Error("Storage PUT failed: 500"))

      await expect(settingsApi.uploadAvatar(file)).rejects.toThrow("Storage PUT failed: 500")
    })
  })

  describe("getStorage", () => {
    it("requests the storage meter with no query", async () => {
      const storage = { totalBytes: 510, limitBytes: 10 * 1024 * 1024 * 1024, fileCount: 51, mediaExposure: { state: "unknown", reason: "no-cdn", probedKey: null, cause: null, remediation: null } }
      fetchMock.mockResolvedValueOnce(json(200, storage))

      const result = await settingsApi.getStorage()

      expect(String(fetchMock.mock.calls[0][0])).toBe("/api/settings/storage")
      expect(result).toEqual(storage)
    })
  })

  describe("revokeSession", () => {
    it("deletes the session by id under the sessions route", async () => {
      fetchMock.mockResolvedValueOnce(json(200, { success: true }))

      await settingsApi.revokeSession("sess-1")

      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe("/api/settings/sessions/sess-1")
      expect(init?.method).toBe("DELETE")
    })
  })

  describe("updateAvatar", () => {
    it("sends null to clear the avatar, so the server can tell it from an absent field", async () => {
      fetchMock.mockResolvedValueOnce(json(200, { success: true }))

      await settingsApi.updateAvatar(null)

      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe("/api/settings/avatar")
      expect(init?.method).toBe("PUT")
      expect(init?.body).toBe(JSON.stringify({ avatarUrl: null }))
    })
  })

  describe("two-factor members", () => {
    const secretAnswer = { secret: "JBSWY3DPEHPK3PXP", otpauthUri: "otpauth://totp/Beech:ada?secret=JBSWY3DPEHPK3PXP" }
    const members = [
      { name: "getMfaStatus", call: () => settingsApi.getMfaStatus(), answer: { status: "active" }, url: "/api/settings/mfa", method: "GET", body: undefined, result: "active" },
      { name: "startMfaEnrolment", call: () => settingsApi.startMfaEnrolment(), answer: secretAnswer, url: "/api/settings/mfa/enrolment", method: "POST", body: undefined, result: secretAnswer },
      { name: "confirmMfaEnrolment", call: () => settingsApi.confirmMfaEnrolment("123456"), answer: { success: true }, url: "/api/settings/mfa/enrolment/confirm", method: "POST", body: JSON.stringify({ code: "123456" }), result: undefined },
      { name: "disableMfa", call: () => settingsApi.disableMfa({ password: "pw", code: "123456" }), answer: { success: true }, url: "/api/settings/mfa/disable", method: "POST", body: JSON.stringify({ password: "pw", code: "123456" }), result: undefined },
      { name: "reauth", call: () => settingsApi.reauth({ password: "pw" }), answer: { success: true }, url: "/api/settings/reauth", method: "POST", body: JSON.stringify({ password: "pw" }), result: undefined },
    ]

    it.each(members)("$name calls its route with the documented body", async ({ call, answer, url, method, body, result }) => {
      fetchMock.mockResolvedValueOnce(json(200, answer))

      const returned = await call()

      const [calledUrl, init] = fetchMock.mock.calls[0]
      expect(String(calledUrl)).toBe(url)
      expect(init?.method).toBe(method)
      expect(init?.body).toBe(body)
      expect(returned).toEqual(result)
    })
  })

  describe("changePassword", () => {
    it("forwards the two-factor code when given", async () => {
      fetchMock.mockResolvedValueOnce(json(200, { success: true }))

      await settingsApi.changePassword({ currentPassword: "old", newPassword: "new-password-1", mfaCode: "123456" })

      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe("/api/settings/password")
      expect(init?.method).toBe("PUT")
      expect(init?.body).toBe(JSON.stringify({ currentPassword: "old", newPassword: "new-password-1", mfaCode: "123456" }))
    })
  })
})
