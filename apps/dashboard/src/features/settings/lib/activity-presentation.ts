// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { formatFixed } from "@/lib/locale"
import type { ActivityEntry } from "../types/settings.types"

type Translate = (key: string, options?: Record<string, unknown>) => string

type ActivityTone = "default" | "secondary" | "destructive" | "outline"

export interface ActivityView {
  /** Translated name of what happened: the badge. */
  readonly label: string
  readonly tone: ActivityTone
  /** What it happened to. Never empty. */
  readonly title: string
  /** Everything else worth a second line, or `null`. */
  readonly detail: string | null
}

/** Irreversible or security-relevant events stand out; routine ones do not. */
const TONES: Record<string, ActivityTone> = {
  create: "default", login: "default", accept: "default", authorize: "default", publish: "default", restore: "default", import: "default", export: "default",
  update: "secondary", bulk_update: "secondary",
  delete: "destructive", purge: "destructive", revoke: "destructive", login_failed: "destructive", security_alert: "destructive",
  upload: "outline", trash: "outline", discard_draft: "outline", logout: "outline",
}

type Details = Record<string, unknown>

function parseDetails(raw: string | null): Details {
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Details) : {}
  } catch {
    return {}
  }
}

/** Only real, non-empty text reaches the screen: a stored object must never become a React child. */
function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null
}

function join(parts: ReadonlyArray<string | null | undefined>): string | null {
  const kept = parts.filter((part): part is string => !!part)
  return kept.length > 0 ? kept.join(" · ") : null
}

/** The first pattern a user agent matches names it: the order matters, since Chrome also says "Safari" and Edge says "Chrome". */
const BROWSERS: ReadonlyArray<readonly [RegExp, string]> = [
  [/Edg\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/Firefox\//, "Firefox"],
  [/Chrome\//, "Chrome"],
  [/Safari\//, "Safari"],
]
const SYSTEMS: ReadonlyArray<readonly [RegExp, string]> = [
  [/Windows/, "Windows"],
  [/iPhone|iPad|iPod/, "iOS"],
  [/Android/, "Android"],
  [/Mac OS X|Macintosh/, "macOS"],
  [/Linux|X11/, "Linux"],
]

function firstMatch(candidates: ReadonlyArray<readonly [RegExp, string]>, text: string): string | null {
  for (const [pattern, name] of candidates) {
    if (pattern.test(text)) return name
  }
  return null
}

/** "Chrome · Windows" from a user agent; the raw string is never shown. */
export function describeUserAgent(userAgent: string | null): string | null {
  if (!userAgent) return null
  const browser = firstMatch(BROWSERS, userAgent)
  const system = firstMatch(SYSTEMS, userAgent)
  if (browser && system) return `${browser} · ${system}`
  return browser ?? system
}

/** "Milano, IT" / "IT" / `null`, from what the edge reported. */
function describePlace(details: Details): string | null {
  return [text(details.city), text(details.country)].filter(Boolean).join(", ") || null
}

/**
 * Turns one stored activity row into what a person reads: a badge saying what happened, the thing it happened to,
 * and one line of context. One function for every kind of row, so a new event is described in one place.
 */
export function describeActivity(entry: ActivityEntry, t: Translate): ActivityView {
  const details = parseDetails(entry.details)
  const action = entry.action as string
  const entityType = entry.entity_type as string

  const label = t(`settings.activity.actions.${action}`, { defaultValue: action })
  const tone = TONES[action] ?? "secondary"
  const entityLabel = t(`settings.activity.entities.${entityType}`, { defaultValue: entityType })

  const op = text(details.op)
  const opLabel = op ? t(`settings.activity.ops.${op}`, { defaultValue: op }) : null
  const fields = Array.isArray(details.fields) ? details.fields.filter((f): f is string => typeof f === "string") : []
  const count = typeof details.count === "number" ? details.count : null
  const scope = text(details.scope)
  const scopeLabel = scope ? (scope === "*" ? t("settings.activity.scope.all") : scope) : null

  switch (entityType) {
    case "content": {
      if (action === "export" && count !== null) {
        const inClear = Array.isArray(details.confidential) ? details.confidential.filter((f): f is string => typeof f === "string") : []
        return {
          label, tone, title: t("settings.activity.entries", { count }),
          detail: join([
            entry.entity_slug,
            text(details.format)?.toUpperCase(),
            details.filtered === true ? t("settings.activity.detail.filtered") : null,
            inClear.length ? t("settings.activity.detail.confidential", { fields: inClear.join(", ") }) : null,
          ]),
        }
      }
      if (op === "bulk" && count !== null) {
        return { label, tone, title: t("settings.activity.entries", { count }), detail: entry.entity_slug }
      }
      if (action === "bulk_update" && count !== null) {
        return {
          label, tone, title: t("settings.activity.entries", { count }),
          detail: join([entry.entity_slug, fields.length ? t("settings.activity.detail.fields", { fields: fields.join(", ") }) : null]),
        }
      }
      const note = text(details.note)
      // The badge already says "published" or "discarded"; only a saved draft needs the note.
      const noteLabel = note && action === "update" ? t(`settings.activity.ops.${note.replace(/ /g, "-")}`, { defaultValue: note }) : null
      return {
        label, tone,
        title: text(details.title) ?? entry.entity_slug ?? entry.entity_id,
        detail: join([entry.entity_slug, noteLabel ?? opLabel]),
      }
    }

    case "media": {
      if (op === "orphans" && count !== null) {
        return { label, tone, title: t("settings.activity.orphans", { count }), detail: null }
      }
      const name = text(details.name)
      if (op === "move" && count !== null) {
        return {
          label, tone, title: t("settings.activity.mediaMoved", { count }),
          detail: name ?? t("settings.activity.mediaRoot"),
        }
      }
      if (op === "bulk_delete" && count !== null) {
        const forced = typeof details.forced === "number" ? details.forced : 0
        return {
          label, tone, title: t("settings.activity.mediaDeleted", { count }),
          detail: forced > 0 ? t("settings.activity.detail.mediaForced", { count: forced }) : null,
        }
      }
      if (op === "rename") {
        const previous = text(details.previous)
        return {
          label, tone, title: name ?? entry.entity_id,
          detail: previous ? t("settings.activity.detail.renamedFrom", { name: previous }) : null,
        }
      }
      if (op?.startsWith("folder_")) {
        return { label, tone, title: name ?? entry.entity_id, detail: join([entityLabel, opLabel]) }
      }
      const size = typeof details.size === "number" ? formatBytes(details.size) : null
      const wasInUse = details.forced === true ? t("settings.activity.detail.wasInUse") : null
      return { label, tone, title: name ?? entry.entity_id, detail: join([entityLabel, size, wasInUse]) }
    }

    case "seed":
      return { label, tone, title: entry.entity_slug ?? entry.entity_id, detail: join([entityLabel, opLabel, text(details.alias)]) }

    case "auth": {
      const place = describePlace(details)
      const ip = text(details.ip)
      const reason = text(details.reason)
      const reasonLabel = reason ? t(`settings.activity.reasons.${reason}`, { defaultValue: reason }) : null
      return {
        label, tone,
        title: place ?? ip ?? entityLabel,
        detail: join([place ? ip : null, describeUserAgent(text(details.userAgent)), reasonLabel, opLabel]),
      }
    }

    case "assignment":
      return { label, tone, title: join([text(details.email), text(details.role)]) ?? entityLabel, detail: join([entityLabel, scopeLabel]) }

    case "invitation":
      return { label, tone, title: text(details.email) ?? entityLabel, detail: join([entityLabel, text(details.role), scopeLabel, opLabel]) }

    case "app":
      return { label, tone, title: text(details.client) ?? entry.entity_id, detail: entityLabel }

    case "intent": {
      const resultStatus = typeof details.resultStatus === "number" ? t("settings.activity.detail.resultStatus", { status: details.resultStatus }) : null
      return { label, tone, title: text(details.operationId) ?? entry.entity_id, detail: join([entityLabel, opLabel, resultStatus]) }
    }

    case "role":
    case "automation":
    case "view":
    case "entry_template":
      return { label, tone, title: text(details.name) ?? text(details.title) ?? entry.entity_id, detail: join([entityLabel, opLabel, entry.entity_slug]) }

    case "user":
      // Profile, password, photo and notification changes say what changed, never the values.
      return {
        label, tone,
        title: opLabel ?? entityLabel,
        detail: join([text(details.email), fields.length ? t("settings.activity.detail.fields", { fields: fields.join(", ") }) : null, details.sessionsRevoked === true ? t("settings.activity.sessionsRevoked") : null]),
      }

    case "settings":
      return { label, tone, title: opLabel ?? entityLabel, detail: fields.length ? t("settings.activity.detail.fields", { fields: fields.join(", ") }) : null }

    default: {
      // Session, dashboard layout and whatever comes next: the operation if there is one, else the kind of thing.
      const title = opLabel ?? text(details.name) ?? text(details.title) ?? entityLabel
      return { label, tone, title, detail: title === entityLabel ? null : entityLabel }
    }
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${formatFixed(bytes / 1024, 1)} KB`
  return `${formatFixed(bytes / (1024 * 1024), 1)} MB`
}
