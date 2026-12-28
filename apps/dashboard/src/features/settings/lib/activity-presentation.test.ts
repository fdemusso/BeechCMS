// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect } from "vitest"
import i18n from "i18next"
import enStrings from "@/locales/en.json"
import itStrings from "@/locales/it.json"
import type { ActivityEntry } from "../types/settings.types"
import { describeActivity, describeUserAgent } from "./activity-presentation"

const instance = i18n.createInstance()
void instance.init({
  lng: "en",
  resources: { en: { translation: enStrings }, it: { translation: itStrings } },
  interpolation: { escapeValue: false },
})
const t = (key: string, options?: Record<string, unknown>) => instance.t(key, options) as string
const tIt = (key: string, options?: Record<string, unknown>) => instance.getFixedT("it")(key, options) as string

/** A row as the API sends it. Actions and entity types are plain strings here so a test can also send one the dashboard has never heard of. */
function entry(
  partial: { action: string; entity_type: string; entity_id?: string; entity_slug?: string | null },
  details: unknown = null,
): ActivityEntry {
  return {
    id: "x", entity_id: "e1", entity_slug: null, created_at: 1_700_000_000,
    details: details === null ? null : JSON.stringify(details),
    ...partial,
  } as unknown as ActivityEntry
}

describe("describeActivity", () => {
  it("keeps a trashed entry apart from a purged one and from a restore", () => {
    const base = { entity_type: "content", entity_slug: "posts", entity_id: "p1" }
    const trash = describeActivity(entry({ ...base, action: "trash" }, { title: "Hello" }), t)
    const purge = describeActivity(entry({ ...base, action: "purge" }, { title: "Hello" }), t)
    const restore = describeActivity(entry({ ...base, action: "restore" }, { title: "Hello" }), t)

    expect([trash.label, purge.label, restore.label]).toEqual(["Moved to trash", "Permanently deleted", "Restored"])
    expect(purge.tone).toBe("destructive")
    expect(trash.tone).toBe("outline")
    expect(trash).toMatchObject({ title: "Hello", detail: "posts" })
  })

  it("says how many entries a bulk operation touched", () => {
    const bulk = describeActivity(entry({ action: "restore", entity_type: "content", entity_slug: "posts", entity_id: "posts" }, { op: "bulk", count: 3 }), t)
    expect(bulk).toMatchObject({ title: "3 entries", detail: "posts" })

    const edit = describeActivity(entry({ action: "bulk_update", entity_type: "content", entity_slug: "posts", entity_id: "posts" }, { count: 4, fields: ["status", "tags"] }), t)
    expect(edit).toMatchObject({ label: "Bulk edit", title: "4 entries", detail: "posts · Fields: status, tags" })
  })

  it("only a saved draft carries its note", () => {
    const saved = describeActivity(entry({ action: "update", entity_type: "content", entity_slug: "posts", entity_id: "p1" }, { title: "Hello", note: "draft saved" }), t)
    expect(saved.detail).toBe("posts · Draft saved")

    const published = describeActivity(entry({ action: "publish", entity_type: "content", entity_slug: "posts", entity_id: "p1" }, { title: "Hello", note: "draft published" }), t)
    expect(published).toMatchObject({ label: "Published", detail: "posts" })
  })

  it("names an upload by its file, not by the word media", () => {
    const upload = describeActivity(entry({ action: "upload", entity_type: "media", entity_id: "k1" }, { name: "cover.png", size: 2048 }), t)
    expect(upload).toMatchObject({ label: "Uploaded", title: "cover.png", detail: "Media · 2.0 KB" })
  })

  it("shows where a sign-in came from, with the browser, and why a failed one failed", () => {
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36"
    const login = describeActivity(entry({ action: "login", entity_type: "auth", entity_id: "u1" }, { ip: "203.0.113.7", country: "IT", city: "Milano", userAgent: ua }), t)
    expect(login).toMatchObject({ label: "Signed in", title: "Milano, IT", detail: "203.0.113.7 · Chrome · Windows" })

    const failed = describeActivity(entry({ action: "login_failed", entity_type: "auth", entity_id: "u1" }, { ip: "198.51.100.9", reason: "wrong-password" }), t)
    expect(failed).toMatchObject({ label: "Failed sign-in", tone: "destructive", title: "198.51.100.9", detail: "Wrong password" })
  })

  it("describes account changes by what changed, never a value", () => {
    const password = describeActivity(entry({ action: "update", entity_type: "user", entity_id: "u1" }, { op: "password", sessionsRevoked: true }), t)
    expect(password).toMatchObject({ title: "Password changed", detail: "other sessions signed out" })

    const profile = describeActivity(entry({ action: "update", entity_type: "user", entity_id: "u1" }, { op: "profile", fields: ["name", "email"] }), t)
    expect(profile).toMatchObject({ title: "Profile updated", detail: "Fields: name, email" })
  })

  it("names an entry template change by the template's name", () => {
    const created = describeActivity(entry({ action: "create", entity_type: "entry_template", entity_id: "t1", entity_slug: "posts" }, { name: "Weekly digest" }), t)
    expect(created).toMatchObject({ title: "Weekly digest", detail: "Entry template · posts" })
  })

  it("names who got which role, and where", () => {
    const assigned = describeActivity(entry({ action: "create", entity_type: "assignment", entity_id: "a1" }, { email: "ada@example.com", role: "Editor", scope: "*" }), t)
    expect(assigned).toMatchObject({ title: "ada@example.com · Editor", detail: "Role assignment · All content" })
  })

  it("names an agent action by its operation, says what happened to it and, once run, its result", () => {
    const requested = describeActivity(entry({ action: "create", entity_type: "intent", entity_id: "i1" }, { op: "intent", operationId: "seeds.delete", risk: "destructive", clientId: "beech-mcp-cli" }), t)
    expect(requested).toMatchObject({ title: "seeds.delete", detail: "Agent action · Requested by an agent" })

    const approved = describeActivity(entry({ action: "authorize", entity_type: "intent", entity_id: "i1" }, { op: "approve", operationId: "seeds.delete", resultStatus: 200 }), t)
    expect(approved.detail).toBe("Agent action · Approved · Result: HTTP 200")

    const rejected = describeActivity(entry({ action: "revoke", entity_type: "intent", entity_id: "i1" }, { op: "reject", operationId: "seeds.delete" }), t)
    expect(rejected.detail).toBe("Agent action · Rejected")
  })

  it("says how many entries an export held, its format and which confidential fields left unencrypted", () => {
    const view = describeActivity(entry({ action: "export", entity_type: "content", entity_slug: "people", entity_id: "people" }, { format: "csv", filtered: true, count: 3, confidential: ["email"] }), t)

    expect(view).toMatchObject({ title: "3 entries", detail: "people · CSV · Filtered · Confidential, unencrypted: email" })
  })

  it("covers every action and entity the API can write, in both languages", () => {
    const actions = ["create", "update", "delete", "upload", "bulk_update", "security_alert", "trash", "restore", "purge", "publish", "discard_draft", "import", "export", "revoke", "accept", "authorize", "login", "login_failed", "logout"]
    const entities = ["content", "media", "seed", "user", "role", "assignment", "invitation", "settings", "session", "auth", "app", "automation", "layout", "view", "entry_template", "intent"]
    for (const action of actions) {
      const key = `settings.activity.actions.${action}`
      expect(t(key), `en ${action}`).not.toBe(key)
      expect(tIt(key), `it ${action}`).not.toBe(key)
    }
    for (const entity of entities) {
      const key = `settings.activity.entities.${entity}`
      expect(t(key), `en ${entity}`).not.toBe(key)
      expect(tIt(key), `it ${entity}`).not.toBe(key)
    }
  })

  it("never lets a non-text value reach the screen", () => {
    const view = describeActivity(entry({ action: "update", entity_type: "content", entity_slug: "posts", entity_id: "p1" }, { title: { nested: true }, note: 42 }), t)
    expect(view.title).toBe("posts")
  })

  it("survives malformed details and unknown kinds", () => {
    const broken = describeActivity({ ...entry({ action: "update", entity_type: "content", entity_id: "p1" }), details: "{not json" } as ActivityEntry, t)
    expect(broken.title).toBe("p1")

    const unknown = describeActivity(entry({ action: "frobnicate", entity_type: "gizmo", entity_id: "g1" }), t)
    expect(unknown).toMatchObject({ label: "frobnicate", title: "gizmo" })
  })

  it("titles an account update by the two-factor operation it records", () => {
    const view = describeActivity(entry({ action: "update", entity_type: "user" }, { op: "mfa-enabled" }), t)

    expect(view.title).toBe("Two-factor authentication turned on")
  })

  it("shows both the reason and the operation of a refused re-authentication", () => {
    const view = describeActivity(entry({ action: "security_alert", entity_type: "auth" }, { reason: "wrong-code", op: "reauth" }), t)

    expect(view.detail).toBe("Wrong two-factor code · Password confirmed")
  })
})

describe("describeUserAgent", () => {
  it("names the browser and the system, and nothing else", () => {
    expect(describeUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15")).toBe("Safari · macOS")
    expect(describeUserAgent("Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36 Edg/130.0")).toBe("Edge · Windows")
    expect(describeUserAgent("Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0")).toBe("Firefox · Linux")
    expect(describeUserAgent(null)).toBeNull()
  })
})

describe("describeActivity — media library operations", () => {
  const media = { entity_type: "media", entity_id: "k1" }

  it("names a move by its file count and the destination folder", () => {
    const moved = describeActivity(entry({ ...media, action: "update" }, { op: "move", count: 3, name: "Press" }), t)

    expect(moved).toMatchObject({ title: "3 files moved", detail: "Press" })
  })

  it("names a move to the library root when no folder name was recorded", () => {
    const moved = describeActivity(entry({ ...media, action: "update" }, { op: "move", count: 1 }), t)

    expect(moved).toMatchObject({ title: "1 file moved", detail: "Library root" })
  })

  it("counts a bulk delete and says how many of the files were in use", () => {
    const deleted = describeActivity(entry({ ...media, action: "delete" }, { op: "bulk_delete", count: 5, forced: 2 }), t)

    expect(deleted).toMatchObject({ title: "5 files deleted", detail: "2 were in use" })
  })

  it("titles a rename with the new name and the previous one in the detail", () => {
    const renamed = describeActivity(entry({ ...media, action: "update" }, { op: "rename", name: "Holiday", previous: "photo.png" }), t)

    expect(renamed).toMatchObject({ title: "Holiday", detail: "Renamed from photo.png" })
  })

  it("titles a folder operation with the folder name and its operation", () => {
    const created = describeActivity(entry({ ...media, action: "create" }, { op: "folder_create", name: "Press" }), t)

    expect(created).toMatchObject({ title: "Press", detail: "Media · Folder created" })
  })

  it("adds was in use to a single delete that was forced", () => {
    const deleted = describeActivity(entry({ ...media, action: "delete" }, { name: "cover.png", size: 2048, forced: true }), t)

    expect(deleted).toMatchObject({ title: "cover.png", detail: "Media · 2.0 KB · was in use" })
  })
})
