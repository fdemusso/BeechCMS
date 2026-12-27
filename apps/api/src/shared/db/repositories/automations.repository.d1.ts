// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { SystemClock, SystemIdGenerator, UnconfiguredPrivacyService } from '@beechcms/core'
import type {
  IAutomationRepository,
  IClock,
  IIdGenerator,
  IPrivacyService,
  Automation,
  AutomationAction,
  AutomationTrigger,
  AutomationTriggerEvent,
  CreateAutomationInput,
  UpdateAutomationInput,
  WebhookHeaderValue,
  WhenNode,
} from '@beechcms/core'

interface AutomationRow {
  id: string
  seed_slug: string
  name: string
  enabled: number
  triggers: string
  trigger_conditions: string | null
  actions: string
  concealed_access: number
  created_at: number
  updated_at: number
}

/** Applies `convert` to every webhook header value of the actions. */
async function mapHeaderValues(
  actions: AutomationAction[],
  convert: (value: WebhookHeaderValue) => Promise<WebhookHeaderValue>,
): Promise<AutomationAction[]> {
  return Promise.all(actions.map(async (action) => {
    if (action.type !== 'webhook' || !action.headers) return action
    const entries = Object.entries(action.headers).map(async ([name, value]) => [name, await convert(value)] as const)
    return { ...action, headers: Object.fromEntries(await Promise.all(entries)) }
  }))
}

export class D1AutomationRepository implements IAutomationRepository {
  constructor(
    private readonly db: D1Database,
    private readonly privacyService: IPrivacyService = new UnconfiguredPrivacyService(),
    private readonly clock: IClock = SystemClock,
    private readonly idGenerator: IIdGenerator = SystemIdGenerator,
  ) {}

  private sealHeaders(actions: AutomationAction[]): Promise<AutomationAction[]> {
    return mapHeaderValues(actions, async (value) =>
      typeof value === 'string' ? { sealed: await this.privacyService.encrypt(value) } : value)
  }

  /** A value that cannot be decrypted stays sealed: its webhook fails when it runs, the other automations do not. */
  private async openHeaders(automation: Automation): Promise<Automation> {
    const actions = await mapHeaderValues(automation.actions, async (value) => {
      if (typeof value === 'string') return value
      try {
        return await this.privacyService.decrypt(value.sealed)
      } catch {
        return value
      }
    })
    return { ...automation, actions }
  }

  /** Seals the header values stored in clear text before they were encrypted at rest. Needs the privacy key. */
  async sealStoredHeaders(): Promise<void> {
    const { results } = await this.db
      .prepare(
        `SELECT DISTINCT a.id, a.actions
           FROM automations a, json_each(a.actions) action, json_each(action.value, '$.headers') header
          WHERE header.type = 'text'`,
      )
      .all<Pick<AutomationRow, 'id' | 'actions'>>()
    for (const row of results ?? []) {
      const sealed = await this.sealHeaders(JSON.parse(row.actions) as AutomationAction[])
      // Compared with what was read, so an edit made in between is not overwritten; the next run picks it up.
      await this.db
        .prepare('UPDATE automations SET actions = ? WHERE id = ? AND actions = ?')
        .bind(JSON.stringify(sealed), row.id, row.actions)
        .run()
    }
  }

  /**
   * Seals the clear values found while reading, so a project without a cron trigger protects them too.
   * A failure never blocks the read: the next one tries again.
   */
  private async sealClearHeaders(rows: AutomationRow[]): Promise<void> {
    if (this.privacyService instanceof UnconfiguredPrivacyService) return
    const hasClearValue = rows.some((row) => (JSON.parse(row.actions) as AutomationAction[]).some((action) =>
      action.type === 'webhook' && Object.values(action.headers ?? {}).some((value) => typeof value === 'string')))
    if (!hasClearValue) return
    await this.sealStoredHeaders().catch((error) => {
      console.error('[automations] sealing webhook headers failed; the next read retries', error)
    })
  }

  async findActive(seedSlug: string, event: AutomationTriggerEvent): Promise<Automation[]> {
    const result = seedSlug === '*'
      ? await this.db
          .prepare(
            `SELECT DISTINCT a.* FROM automations a, json_each(a.triggers) t
             WHERE a.enabled = 1 AND json_extract(t.value, '$.event') = ?`,
          )
          .bind(event)
          .all<AutomationRow>()
      : await this.db
          .prepare(
            `SELECT DISTINCT a.* FROM automations a, json_each(a.triggers) t
             WHERE a.seed_slug = ? AND a.enabled = 1 AND json_extract(t.value, '$.event') = ?`,
          )
          .bind(seedSlug, event)
          .all<AutomationRow>()
    await this.sealClearHeaders(result.results ?? [])
    return Promise.all((result.results ?? []).map((row) => this.openHeaders(rowToAutomation(row))))
  }

  async list(seedSlug: string): Promise<Automation[]> {
    const result = await this.db
      .prepare(`SELECT * FROM automations WHERE seed_slug = ? ORDER BY created_at DESC`)
      .bind(seedSlug)
      .all<AutomationRow>()
    await this.sealClearHeaders(result.results ?? [])
    return (result.results ?? []).map(rowToAutomation)
  }

  async findById(id: string): Promise<Automation | null> {
    const row = await this.db
      .prepare(`SELECT * FROM automations WHERE id = ?`)
      .bind(id)
      .first<AutomationRow>()
    return row ? rowToAutomation(row) : null
  }

  async create(input: CreateAutomationInput): Promise<string> {
    const id = this.idGenerator.uuid()
    const now = this.clock.nowSeconds()
    await this.db
      .prepare(
        `INSERT INTO automations
           (id, seed_slug, name, enabled, triggers, trigger_conditions, actions, concealed_access, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        input.seed_slug,
        input.name,
        Number(input.enabled ?? true),
        JSON.stringify(input.triggers),
        input.trigger_conditions ? JSON.stringify(input.trigger_conditions) : null,
        JSON.stringify(await this.sealHeaders(input.actions)),
        input.concealed_access ? 1 : 0,
        now,
        now,
      )
      .run()
    return id
  }

  async update(id: string, input: UpdateAutomationInput): Promise<void> {
    const now = this.clock.nowSeconds()
    const fields: string[] = []
    const values: unknown[] = []

    const map: Record<string, unknown> = {
      seed_slug: input.seed_slug,
      name: input.name,
      enabled: input.enabled === undefined ? undefined : Number(input.enabled),
      triggers: input.triggers !== undefined ? JSON.stringify(input.triggers) : undefined,
      trigger_conditions:
        input.trigger_conditions !== undefined
          ? input.trigger_conditions === null
            ? null
            : JSON.stringify(input.trigger_conditions)
          : undefined,
      actions: input.actions !== undefined ? JSON.stringify(await this.sealHeaders(input.actions)) : undefined,
      concealed_access: input.concealed_access === undefined ? undefined : Number(input.concealed_access),
    }

    for (const [column, value] of Object.entries(map)) {
      if (value !== undefined) {
        fields.push(`${column} = ?`)
        values.push(value)
      }
    }

    if (fields.length === 0) return

    values.push(now, id)
    await this.db
      .prepare(`UPDATE automations SET ${fields.join(', ')}, updated_at = ? WHERE id = ?`)
      .bind(...values)
      .run()
  }

  async toggle(id: string, enabled: boolean): Promise<void> {
    const now = this.clock.nowSeconds()
    await this.db
      .prepare(`UPDATE automations SET enabled = ?, updated_at = ? WHERE id = ?`)
      .bind(enabled ? 1 : 0, now, id)
      .run()
  }

  async delete(id: string): Promise<void> {
    await this.db.prepare(`DELETE FROM automations WHERE id = ?`).bind(id).run()
  }
}

function rowToAutomation(row: AutomationRow): Automation {
  return {
    id: row.id,
    seed_slug: row.seed_slug,
    name: row.name,
    enabled: row.enabled === 1,
    triggers: JSON.parse(row.triggers) as AutomationTrigger[],
    trigger_conditions: row.trigger_conditions
      ? (JSON.parse(row.trigger_conditions) as WhenNode)
      : null,
    actions: JSON.parse(row.actions) as AutomationAction[],
    concealed_access: row.concealed_access === 1,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}
