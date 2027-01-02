// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import {
  SystemClock,
  type IAutomationRunner,
  type IAutomationRepository,
  type AutomationEventPayload,
  type ContentRepository,
  type Seed,
  type IIdGenerator,
  type ISiteSettingsRepository,
  type IClock,
} from '@beechcms/core'
import { resolveAutomationContext, withVariables } from '../evaluator/context-resolver'
import type { DeliveryMediaGrantor } from '../../../shared/services/media/delivery-media-grants'
import { EMAIL_RETRY_WINDOW_MS, type EmailProviderFactory } from '../../../shared/email'
import { mayRun } from './automation-access'
import { executeAction } from '../executors/index'
import { evaluateWhen } from '../filters/when-evaluator'

export interface AutomationRunnerDeps {
  automationRepository: IAutomationRepository
  contentRepository: ContentRepository
  getSeed: (slug: string) => Seed | null
  idGenerator: IIdGenerator
  siteSettings: Pick<ISiteSettingsRepository, 'getAll'>
  clock?: IClock
  env: Record<string, string | undefined>
  grantMedia?: DeliveryMediaGrantor
  /** The email service of the project; absent when it uses a built-in one. */
  emailProvider?: EmailProviderFactory
}

export class AutomationRunner implements IAutomationRunner {
  constructor(private readonly deps: AutomationRunnerDeps) {}

  async run(payload: AutomationEventPayload): Promise<void> {
    const { seedSlug, event, entry } = payload
    const seed = this.deps.getSeed(seedSlug)
    if (!seed) return

    const automations = await this.deps.automationRepository.findActive(seedSlug, event)

    // One window for the whole run: an email that keeps failing must not use up the time of the actions after it.
    const emailRetryUntil = (this.deps.clock ?? SystemClock).now() + EMAIL_RETRY_WINDOW_MS

    for (const automation of automations) {
      if (!mayRun(automation, this.deps.getSeed)) continue
      const resolved = await resolveAutomationContext(automation, entry, [entry], {
        repository: this.deps.contentRepository,
        getSeed: this.deps.getSeed,
      })

      // Evaluate conditions with the resolved context (this, batch and seed-scoped refs).
      // Variables from set_variable actions are not yet available here; seed-scoped refs
      // need a literal selector, e.g. {{customers:byid(c_42):field}} (no nested {{...}}).
      if (!evaluateWhen(automation.trigger_conditions, resolved)) continue

      const variables: Record<string, unknown> = {}

      for (const action of automation.actions) {
        try {
          await executeAction(action, {
            entry,
            env: this.deps.env,
            repository: this.deps.contentRepository,
            getSeed: this.deps.getSeed,
            seed,
            idGenerator: this.deps.idGenerator,
            siteSettings: this.deps.siteSettings,
            clock: this.deps.clock,
            grantMedia: this.deps.grantMedia,
            emailProvider: this.deps.emailProvider,
            emailRetryUntil,
            context: withVariables(resolved, variables),
            variables,
          })
        } catch (error) {
          console.error('[automations] action failed', {
            automationId: automation.id,
            actionType: action.type,
            error,
          })
        }
      }
    }
  }
}
