// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { Automation, AutomationAction, AutomationTrigger, AutomationTriggerEvent, WhenNode } from './automations.types.js'

export interface CreateAutomationInput {
  seed_slug: string
  name: string
  /** Default `true`. */
  enabled?: boolean
  triggers: AutomationTrigger[]
  trigger_conditions: WhenNode | null
  actions: AutomationAction[]
  concealed_access: boolean
}

export type UpdateAutomationInput = Partial<CreateAutomationInput>

export interface IAutomationRepository {
  /** Webhook header values come back as stored, sealed. */
  list(seedSlug: string): Promise<Automation[]>
  /** Webhook header values come back as stored, sealed. */
  findById(id: string): Promise<Automation | null>
  /** Seals clear-text webhook header values. Rejects with `PrivacyNotConfiguredError` when there are some and no key. */
  create(input: CreateAutomationInput): Promise<string>
  /** Seals like {@link create}; an already sealed value is stored unchanged. */
  update(id: string, input: UpdateAutomationInput): Promise<void>
  toggle(id: string, enabled: boolean): Promise<void>
  delete(id: string): Promise<void>
  /** The automations to run, with their webhook header values in clear text. */
  findActive(seedSlug: string, event: AutomationTriggerEvent): Promise<Automation[]>
}
